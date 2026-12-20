import * as THREE from 'three';
import { CONFIG } from './config.js';
import { clamp, rayAABB, segmentIntersectsAABB2D, choose } from './utils.js';

class MinHeap {
  constructor() {
    this.items = [];
  }
  get size() {
    return this.items.length;
  }
  push(node) {
    const a = this.items;
    a.push(node);
    let i = a.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if (a[p].f <= a[i].f) break;
      [a[p], a[i]] = [a[i], a[p]];
      i = p;
    }
  }
  pop() {
    const a = this.items;
    if (a.length === 0) return undefined;
    const top = a[0];
    const last = a.pop();
    if (a.length > 0) {
      a[0] = last;
      let i = 0;
      const n = a.length;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < n && a[l].f < a[m].f) m = l;
        if (r < n && a[r].f < a[m].f) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i], a[m]];
        i = m;
      }
    }
    return top;
  }
}

/**
 * Collision, raycasting and navigation for the loaded map.
 * The map data contract is documented in INTERFACES.md.
 */
export class World {
  constructor(scene, map) {
    this.scene = scene;
    this.map = map;
    this.floorSet = map.floorSet;
    this.floorRects = map.floorRects || [];
    this.colliders = map.colliders || [];
    this.spawns = map.spawns;
    this.buyZones = map.buyZones;
    this.bombsites = map.bombsites;
    this.callouts = map.callouts || [];
    this.name = map.name || 'de_dust2';

    this.bulletColliders = this.colliders.filter((c) => c.blocksBullets !== false && c.maxY > 0.02);
    this.moveColliders = this.colliders.filter((c) => c.blocksMove !== false && c.maxY > 0.02);
    this.navColliders = this.colliders.filter(
      (c) => c.blocksNav !== false && c.maxY > 0.28 && c.minY < 1.7,
    );

    // ---- Navigation grid bounds ----
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const key of this.floorSet) {
      const comma = key.indexOf(',');
      const x = Number(key.slice(0, comma));
      const z = Number(key.slice(comma + 1));
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (z < minZ) minZ = z;
      if (z > maxZ) maxZ = z;
    }
    this.minX = minX;
    this.maxX = maxX;
    this.minZ = minZ;
    this.maxZ = maxZ;
    this.width = maxX - minX + 1;
    this.height = maxZ - minZ + 1;
    this.nodeCount = this.width * this.height;
    this.walkable = new Uint8Array(this.nodeCount); // floor cells
    this.nodes = new Uint8Array(this.nodeCount); // navigable floor cells
    this.neighbors = new Array(this.nodeCount);

    for (const key of this.floorSet) {
      const ix = parseInt(key, 10);
      const iz = parseInt(key.slice(key.indexOf(',') + 1), 10);
      if (!Number.isFinite(ix) || !Number.isFinite(iz)) continue;
      const idx = this.cellIndex(ix, iz);
      if (idx >= 0) {
        this.walkable[idx] = 1;
        this.nodes[idx] = 1;
      }
    }

    // Mark nodes covered by blocking colliders.
    for (const c of this.navColliders) {
      const ix0 = Math.ceil(c.minX - 1e-6);
      const ix1 = Math.floor(c.maxX + 1e-6);
      const iz0 = Math.ceil(c.minZ - 1e-6);
      const iz1 = Math.floor(c.maxZ + 1e-6);
      for (let iz = iz0; iz <= iz1; iz++) {
        for (let ix = ix0; ix <= ix1; ix++) {
          const idx = this.cellIndex(ix, iz);
          if (idx >= 0) this.nodes[idx] = 0;
        }
      }
    }

    // Spatial hash of colliders that can block a navigation edge.
    this.navHash = new Map();
    this.navHashCell = 4;
    for (const c of this.navColliders) {
      const gx0 = Math.floor(c.minX / this.navHashCell);
      const gx1 = Math.floor(c.maxX / this.navHashCell);
      const gz0 = Math.floor(c.minZ / this.navHashCell);
      const gz1 = Math.floor(c.maxZ / this.navHashCell);
      for (let gz = gz0; gz <= gz1; gz++) {
        for (let gx = gx0; gx <= gx1; gx++) {
          const key = gx + ',' + gz;
          let arr = this.navHash.get(key);
          if (!arr) {
            arr = [];
            this.navHash.set(key, arr);
          }
          arr.push(c);
        }
      }
    }

    this._buildNeighbors();
    this._dropDisconnectedNodes();

    // Reusable temporaries.
    this._p = new THREE.Vector3();
    this._d = new THREE.Vector3();
  }

  cellIndex(ix, iz) {
    if (ix < this.minX || ix > this.maxX || iz < this.minZ || iz > this.maxZ) return -1;
    return (iz - this.minZ) * this.width + (ix - this.minX);
  }

  indexToCell(idx) {
    return {
      ix: this.minX + (idx % this.width),
      iz: this.minZ + Math.floor(idx / this.width),
    };
  }

  hasFloor(ix, iz) {
    const idx = this.cellIndex(ix, iz);
    return idx >= 0 && this.walkable[idx] === 1;
  }

  isFloor(x, z) {
    return this.hasFloor(Math.round(x), Math.round(z));
  }

  isNodeWalkable(ix, iz) {
    const idx = this.cellIndex(ix, iz);
    return idx >= 0 && this.nodes[idx] === 1;
  }

  isWalkable(x, z) {
    return this.isNodeWalkable(Math.round(x), Math.round(z));
  }

  _navSegmentBlocked(x1, z1, x2, z2) {
    const cs = this.navHashCell;
    const gx0 = Math.floor((Math.min(x1, x2) - 0.02) / cs);
    const gx1 = Math.floor((Math.max(x1, x2) + 0.02) / cs);
    const gz0 = Math.floor((Math.min(z1, z2) - 0.02) / cs);
    const gz1 = Math.floor((Math.max(z1, z2) + 0.02) / cs);
    for (let gz = gz0; gz <= gz1; gz++) {
      for (let gx = gx0; gx <= gx1; gx++) {
        const arr = this.navHash.get(gx + ',' + gz);
        if (!arr) continue;
        for (let i = 0; i < arr.length; i++) {
          if (segmentIntersectsAABB2D(x1, z1, x2, z2, arr[i], 0)) return true;
        }
      }
    }
    return false;
  }

  _buildNeighbors() {
    // Directions: orthogonal first, then diagonals.
    const dirs = [
      [1, 0, 1],
      [-1, 0, 1],
      [0, 1, 1],
      [0, -1, 1],
      [1, 1, Math.SQRT2],
      [1, -1, Math.SQRT2],
      [-1, 1, Math.SQRT2],
      [-1, -1, Math.SQRT2],
    ];
    for (let iz = this.minZ; iz <= this.maxZ; iz++) {
      for (let ix = this.minX; ix <= this.maxX; ix++) {
        const idx = this.cellIndex(ix, iz);
        if (this.nodes[idx] !== 1) continue;
        const list = [];
        for (const [dx, dz, cost] of dirs) {
          const nx = ix + dx;
          const nz = iz + dz;
          const nidx = this.cellIndex(nx, nz);
          if (nidx < 0 || this.nodes[nidx] !== 1) continue;
          if (dx !== 0 && dz !== 0) {
            // Prevent cutting corners diagonally.
            if (this.nodes[this.cellIndex(ix + dx, iz)] !== 1) continue;
            if (this.nodes[this.cellIndex(ix, iz + dz)] !== 1) continue;
          }
          if (this._navSegmentBlocked(ix, iz, nx, nz)) continue;
          list.push({ idx: nidx, cost });
        }
        this.neighbors[idx] = list;
      }
    }
  }

  /**
   * Remove nav nodes that cannot be reached from the spawn area. This guarantees
   * A* goals and bot lookups never target an isolated one-cell pocket.
   */
  _dropDisconnectedNodes() {
    let start = -1;
    const spawn = this.spawns && this.spawns.T && this.spawns.T[0];
    if (spawn) start = this.nearestNode(spawn.x, spawn.z);
    if (start < 0) {
      for (let i = 0; i < this.nodes.length; i++) {
        if (this.nodes[i] === 1) {
          start = i;
          break;
        }
      }
    }
    if (start < 0) return;
    const seen = new Uint8Array(this.nodes.length);
    const stack = [start];
    seen[start] = 1;
    while (stack.length > 0) {
      const cur = stack.pop();
      const list = this.neighbors[cur] || [];
      for (let i = 0; i < list.length; i++) {
        const nb = list[i].idx;
        if (!seen[nb]) {
          seen[nb] = 1;
          stack.push(nb);
        }
      }
    }
    for (let i = 0; i < this.nodes.length; i++) {
      if (this.nodes[i] === 1 && !seen[i]) {
        this.nodes[i] = 0;
        this.neighbors[i] = [];
      }
    }
    for (let i = 0; i < this.nodes.length; i++) {
      if (this.nodes[i] !== 1) continue;
      const list = this.neighbors[i];
      if (!list) continue;
      this.neighbors[i] = list.filter((nb) => this.nodes[nb.idx] === 1);
    }
  }

  nearestNode(x, z) {
    const cx = Math.round(x);
    const cz = Math.round(z);
    // Fast path.
    const direct = this.cellIndex(cx, cz);
    if (direct >= 0 && this.nodes[direct] === 1) return direct;
    let best = -1;
    let bestD = Infinity;
    const maxR = 12;
    for (let r = 1; r <= maxR; r++) {
      for (let dz = -r; dz <= r; dz++) {
        for (let dx = -r; dx <= r; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const ix = cx + dx;
          const iz = cz + dz;
          const idx = this.cellIndex(ix, iz);
          if (idx < 0 || this.nodes[idx] !== 1) continue;
          const d = dx * dx + dz * dz;
          if (d < bestD) {
            bestD = d;
            best = idx;
          }
        }
      }
      // Once we found something at radius r, check one more ring to make sure it's the closest.
      if (best >= 0 && r * r > bestD) break;
    }
    return best;
  }

  /**
   * A* over the navigation grid. Returns an array of THREE.Vector3 cell centers
   * from the start node to the goal node, or [] when unreachable.
   */
  findPath(start, goal) {
    const s = this.nearestNode(start.x, start.z);
    const g = this.nearestNode(goal.x, goal.z);
    if (s < 0 || g < 0) return [];
    if (s === g) return [this.nodeToVec(s, new THREE.Vector3())];

    const n = this.nodeCount;
    const gScore = new Float32Array(n).fill(Infinity);
    const fScore = new Float32Array(n).fill(Infinity);
    const came = new Int32Array(n).fill(-1);
    const closed = new Uint8Array(n);
    const gx = g % this.width;
    const gz = Math.floor(g / this.width);
    const heur = (idx) => {
      const dx = Math.abs((idx % this.width) - gx);
      const dz = Math.abs(Math.floor(idx / this.width) - gz);
      const diag = Math.min(dx, dz);
      return dx + dz - diag + diag * Math.SQRT2;
    };
    gScore[s] = 0;
    fScore[s] = heur(s);
    const open = new MinHeap();
    open.push({ idx: s, f: fScore[s] });

    while (open.size > 0) {
      const cur = open.pop().idx;
      if (closed[cur]) continue;
      closed[cur] = 1;
      if (cur === g) break;
      const ns = this.neighbors[cur];
      if (!ns) continue;
      for (let i = 0; i < ns.length; i++) {
        const nb = ns[i];
        if (closed[nb.idx]) continue;
        const tentative = gScore[cur] + nb.cost;
        if (tentative < gScore[nb.idx]) {
          came[nb.idx] = cur;
          gScore[nb.idx] = tentative;
          fScore[nb.idx] = tentative + heur(nb.idx);
          open.push({ idx: nb.idx, f: fScore[nb.idx] });
        }
      }
    }

    if (came[g] === -1) return [];
    const path = [];
    let cur = g;
    let guard = 0;
    while (cur !== -1 && guard++ < 5000) {
      path.push(this.nodeToVec(cur, new THREE.Vector3()));
      if (cur === s) break;
      cur = came[cur];
    }
    path.reverse();
    return path;
  }

  nodeToVec(idx, out = new THREE.Vector3()) {
    const { ix, iz } = this.indexToCell(idx);
    return out.set(ix, 0, iz);
  }

  /** True if a point is on walkable floor and clear of blocking geometry for a body of `radius`. */
  canStandAt(x, z, radius = 0.28) {
    const ix = Math.round(x);
    const iz = Math.round(z);
    const idx = this.cellIndex(ix, iz);
    if (idx < 0 || this.walkable[idx] !== 1) return false;
    for (const c of this.moveColliders) {
      if (c.maxY < 0.2) continue;
      const nx = clamp(x, c.minX, c.maxX);
      const nz = clamp(z, c.minZ, c.maxZ);
      const dx = x - nx;
      const dz = z - nz;
      if (dx * dx + dz * dz < radius * radius) return false;
    }
    return true;
  }

  /** A point usable by bots: navigable cell and not inside a blocker. */
  isNavPointFree(x, z, radius = 0.26) {
    const idx = this.cellIndex(Math.round(x), Math.round(z));
    if (idx < 0 || this.nodes[idx] !== 1) return false;
    for (const c of this.navColliders) {
      const nx = clamp(x, c.minX, c.maxX);
      const nz = clamp(z, c.minZ, c.maxZ);
      const dx = x - nx;
      const dz = z - nz;
      if (dx * dx + dz * dz < radius * radius) return false;
    }
    return true;
  }

  /** Find a free point near (x,z), preferring the original if it is already free. */
  nearestFreePoint(x, z, maxRadius = 4) {
    if (this.isNavPointFree(x, z, 0.3)) return { x, z };
    for (let r = 0.5; r <= maxRadius; r += 0.5) {
      const tries = Math.max(8, Math.ceil(r * 8));
      const offset = Math.random() * Math.PI * 2;
      for (let i = 0; i < tries; i++) {
        const a = offset + (i / tries) * Math.PI * 2;
        const px = x + Math.cos(a) * r;
        const pz = z + Math.sin(a) * r;
        if (this.isNavPointFree(px, pz, 0.3)) return { x: px, z: pz };
      }
    }
    return null;
  }

  randomFreePointInRect(rect, margin = 0.8) {
    const minX = Math.max(rect.minX, this.minX) + margin;
    const maxX = Math.min(rect.maxX, this.maxX) - margin;
    const minZ = Math.max(rect.minZ, this.minZ) + margin;
    const maxZ = Math.min(rect.maxZ, this.maxZ) - margin;
    if (maxX <= minX || maxZ <= minZ) return null;
    for (let i = 0; i < 40; i++) {
      const x = minX + Math.random() * (maxX - minX);
      const z = minZ + Math.random() * (maxZ - minZ);
      if (this.isNavPointFree(x, z, 0.35)) return { x, z };
    }
    return null;
  }

  /**
   * Cast a ray against world colliders.
   * Returns null or { t, point, normal, collider }.
   */
  castRay(origin, dir, maxDist = 120, opts = {}) {
    let bestT = maxDist;
    let bestBox = null;
    let bestNormal = null;
    const skip = opts.skipCollider || null;
    const list = this.bulletColliders;
    for (let i = 0; i < list.length; i++) {
      const box = list[i];
      if (box === skip) continue;
      if (opts.ignoreDoors && box.kind === 'door') continue;
      const hit = rayAABB(origin, dir, box, bestT);
      if (hit && hit.t < bestT) {
        bestT = hit.t;
        bestBox = box;
        bestNormal = hit.normal;
      }
    }
    if (!bestBox) return null;
    return {
      t: bestT,
      point: new THREE.Vector3().copy(origin).addScaledVector(dir, bestT),
      normal: bestNormal,
      collider: bestBox,
    };
  }

  /** True when nothing solid (world geometry) lies between a and b. */
  segmentClear(a, b) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-5) return true;
    const dir = this._d.set(dx / len, dy / len, dz / len);
    const limit = len - 0.05;
    for (const box of this.bulletColliders) {
      const hit = rayAABB(a, dir, box, limit);
      if (hit && hit.t < limit) return false;
    }
    return true;
  }

  bombsiteAt(pos) {
    const x = pos.x;
    const z = pos.z;
    for (const key of ['A', 'B']) {
      const s = this.bombsites[key];
      if (s && x >= s.minX && x <= s.maxX && z >= s.minZ && z <= s.maxZ) return key;
    }
    return null;
  }

  inBuyZone(team, pos) {
    const z = this.buyZones[team];
    if (!z) return false;
    return pos.x >= z.minX && pos.x <= z.maxX && pos.z >= z.minZ && pos.z <= z.maxZ;
  }

  calloutAt(x, z) {
    for (const c of this.callouts) {
      if (x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) return c.label;
    }
    return '';
  }

  getSpawn(team, index, entityCount = 8) {
    const list = this.spawns[team];
    if (!list || list.length === 0) return { x: 0, z: 0, yaw: 0 };
    return list[index % list.length];
  }

  pickCallout() {
    return choose(this.callouts || []);
  }
}
