#!/usr/bin/env node
/**
 * Layout verification for the de_dust2 map module (pure data, no THREE/DOM).
 * Run with: node src/map/_verify.mjs
 *
 * Checks:
 *  1. floorRects match the spec; floorSet == exact union (no extras/missing)
 *  2. floor union is a single 4-connected component
 *  3. spawns/buy zones/bombsites/callouts are valid & covered
 *  4. collider records are well-formed, allowed kinds, sane bounds
 *  5. walls enclose every walkable/solid boundary edge and never intrude into walkable cells
 *  6. door openings are free of colliders; passable bands (raw >= 3.5 m, nav >= 3 cells)
 *  7. nav grid (blocksNav inflated 0.4): all spawns, bombsite centers, doors, callouts reachable
 *  8. props never overlap each other, walls, spawns, bombsite plant zones or door clear rects
 *  9. arch portals / tunnel roofs / tunnel ribs cover the tunnel network; portal openings are open
 * 10. no collider overlaps the inside of a door opening or a bombsite plant zone
 */
import {
  FLOOR_RECTS,
  BUY_ZONES,
  SPAWNS,
  BOMBSITES,
  CALLOUTS,
  DOOR_OPENINGS,
  PORTALS,
  TUNNEL_FOOTPRINTS,
  TUNNEL_ROOFS,
  TUNNEL_RIBS,
  TUNNEL_LAMPS,
  buildFloorSet,
  buildLayout,
  chunkBox,
  cellKey,
  inRect,
} from './plan.js';

let failures = 0;
let checks = 0;
const log = (...a) => console.log(...a);
function check(cond, msg, detail = '') {
  checks++;
  if (!cond) {
    failures++;
    console.error(`  FAIL: ${msg}${detail ? ' — ' + detail : ''}`);
  }
}
function section(name) {
  log(`\n== ${name} ==`);
}
const EPS = 1e-6;

/* ------------------------------------------------------------------ */
section('1. Floor plan vs spec');
/* ------------------------------------------------------------------ */
const SPEC_RECTS = [
  [-8, 8, 28, 36],
  [-8, 8, -36, -28],
  [-5, 5, -28, 28],
  [5, 16, -12, -6],
  [12, 34, -28, -8],
  [26, 34, -8, 28],
  [8, 34, 28, 36],
  [8, 20, -35, -28],
  [-34, -8, -35, -28],
  [-36, -14, -28, -8],
  [-24, -8, 28, 36],
  [-24, -16, 16, 28],
  [-36, -16, 10, 16],
  [-36, -28, -8, 10],
  [-22, -5, 2, 8],
  [-22, -16, -8, 2],
];
check(FLOOR_RECTS.length === SPEC_RECTS.length, `floorRects count ${FLOOR_RECTS.length} == ${SPEC_RECTS.length}`);
SPEC_RECTS.forEach(([minX, maxX, minZ, maxZ], i) => {
  const r = FLOOR_RECTS[i];
  check(
    r && r.minX === minX && r.maxX === maxX && r.minZ === minZ && r.maxZ === maxZ,
    `floorRect[${i}] matches spec`,
    JSON.stringify(r)
  );
});
const expectedSet = new Set();
for (const [minX, maxX, minZ, maxZ] of SPEC_RECTS)
  for (let x = minX; x <= maxX; x++) for (let z = minZ; z <= maxZ; z++) expectedSet.add(`${x},${z}`);

const layout = buildLayout();
const { floorSet, wallChunks, partitions, props, colliders } = layout;
const missing = [...expectedSet].filter((k) => !floorSet.has(k));
const extras = [...floorSet].filter((k) => !expectedSet.has(k));
check(missing.length === 0, 'floorSet has no missing cells', missing.slice(0, 8).join(' '));
check(extras.length === 0, 'floorSet has no extra cells', extras.slice(0, 8).join(' '));
check(floorSet.size === expectedSet.size, `floorSet size ${floorSet.size} == ${expectedSet.size}`);
log(`   floor cells: ${floorSet.size}, rects: ${FLOOR_RECTS.length}, wall chunks: ${wallChunks.length}, colliders: ${colliders.length}`);

/* ------------------------------------------------------------------ */
section('2. Floor union connectivity');
/* ------------------------------------------------------------------ */
function bfs(cells, startKey) {
  const seen = new Set([startKey]);
  const q = [startKey];
  while (q.length) {
    const k = q.pop();
    const [x, z] = k.split(',').map(Number);
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nk = `${x + dx},${z + dz}`;
      if (cells.has(nk) && !seen.has(nk)) {
        seen.add(nk);
        q.push(nk);
      }
    }
  }
  return seen;
}
const firstKey = [...expectedSet][0];
const comp = bfs(expectedSet, firstKey);
check(comp.size === expectedSet.size, `floor union is one 4-connected component (${comp.size}/${expectedSet.size})`);

/* helpers for continuous geometry */
function isWalkablePoint(x, z) {
  const cx = Math.round(x);
  const cz = Math.round(z);
  return Math.abs(x - cx) <= 0.5 + 1e-9 && Math.abs(z - cz) <= 0.5 + 1e-9 && floorSet.has(cellKey(cx, cz));
}
function colliderRect(c) {
  return { minX: c.minX, maxX: c.maxX, minZ: c.minZ, maxZ: c.maxZ };
}
function rectOverlap(a, b, eps = 0) {
  return a.minX < b.maxX - eps && a.maxX > b.minX + eps && a.minZ < b.maxZ - eps && a.maxZ > b.minZ + eps;
}
function pointInRect(x, z, r, eps = 0) {
  return x > r.minX - eps && x < r.maxX + eps && z > r.minZ - eps && z < r.maxZ + eps;
}
function distPointAABB(x, z, r) {
  const dx = Math.max(r.minX - x, 0, x - r.maxX);
  const dz = Math.max(r.minZ - z, 0, z - r.maxZ);
  return Math.hypot(dx, dz);
}
/* ------------------------------------------------------------------ */
section('3. Spawns / buy zones / bombsites / callouts');
/* ------------------------------------------------------------------ */
for (const team of ['T', 'CT']) {
  const list = SPAWNS[team];
  const zone = BUY_ZONES[team];
  check(Array.isArray(list) && list.length >= 8, `${team} spawns count >= 8 (${list.length})`);
  check(zone && zone.minX < zone.maxX && zone.minZ < zone.maxZ, `${team} buy zone sane`);
  const ids = new Set();
  for (const s of list) {
    check(Number.isFinite(s.x) && Number.isFinite(s.z) && Number.isFinite(s.yaw), `${team} spawn fields finite`);
    const k = cellKey(s.x, s.z);
    check(floorSet.has(k), `${team} spawn (${s.x},${s.z}) on floor`);
    check(Number.isInteger(s.x) && Number.isInteger(s.z), `${team} spawn (${s.x},${s.z}) integer cell`);
    check(inRect(s.x, s.z, zone), `${team} spawn (${s.x},${s.z}) inside buy zone`);
    check(!ids.has(k), `${team} spawn (${s.x},${s.z}) unique`);
    ids.add(k);
    const clearance = Math.min(...colliders.map((c) => distPointAABB(s.x, s.z, colliderRect(c))));
    check(clearance >= 0.8, `${team} spawn (${s.x},${s.z}) clear of colliders (${clearance.toFixed(2)} m)`);
    if (team === 'T') check(Math.abs(s.yaw) < 1e-6, `T spawn (${s.x},${s.z}) yaw ~0`);
    else check(Math.abs(Math.abs(s.yaw) - Math.PI) < 1e-6, `CT spawn (${s.x},${s.z}) yaw ~PI`);
  }
}
for (const key of ['A', 'B']) {
  const b = BOMBSITES[key];
  check(b && b.label === key, `bombsite ${key} label`);
  check(b.center && Number.isFinite(b.center.x) && Number.isFinite(b.center.z), `bombsite ${key} center finite`);
  check(inRect(b.center.x, b.center.z, b), `bombsite ${key} center inside rect`);
  check(floorSet.has(cellKey(b.center.x, b.center.z)), `bombsite ${key} center on floor`);
  let cells = 0;
  for (let x = b.minX; x <= b.maxX; x++) for (let z = b.minZ; z <= b.maxZ; z++) if (floorSet.has(cellKey(x, z))) cells++;
  const total = (b.maxX - b.minX + 1) * (b.maxZ - b.minZ + 1);
  check(cells === total, `bombsite ${key} rect fully walkable (${cells}/${total})`);
  const clearCenter = Math.min(...colliders.map((c) => distPointAABB(b.center.x, b.center.z, colliderRect(c))));
  check(clearCenter >= 1.5, `bombsite ${key} center clear of colliders (${clearCenter.toFixed(2)} m)`);
  for (const c of colliders) {
    if (!c.blocksNav) continue;
    check(!rectOverlap(colliderRect(c), b, 0.01), `bombsite ${key} plant zone free of nav collider ${JSON.stringify(colliderRect(c))}`);
  }
  // callout at bombsite center
  const co = CALLOUTS.find((cl) => inRect(b.center.x, b.center.z, cl));
  check(co && co.label === `${key} Site`, `bombsite ${key} center callout is '${key} Site'`, co?.label);
}
for (const team of ['T', 'CT']) {
  for (const s of SPAWNS[team]) {
    const co = CALLOUTS.find((cl) => inRect(s.x, s.z, cl));
    check(co && co.label === (team === 'T' ? 'T Spawn' : 'CT Spawn'), `${team} spawn callout`, co?.label);
  }
}
// callout coverage of every walkable cell + non-empty labels
let covMissing = [];
for (const k of floorSet) {
  const [x, z] = k.split(',').map(Number);
  if (!CALLOUTS.some((cl) => inRect(x, z, cl))) covMissing.push(k);
}
check(covMissing.length === 0, 'every walkable cell covered by a callout', covMissing.slice(0, 8).join(' '));
const labels = new Set();
for (const cl of CALLOUTS) {
  check(cl.label && typeof cl.label === 'string', 'callout label non-empty');
  labels.add(cl.label);
  check(cl.minX <= cl.maxX && cl.minZ <= cl.maxZ, `callout ${cl.label} rect sane`);
}
log(`   callout labels: ${[...labels].join(', ')}`);

/* ------------------------------------------------------------------ */
section('4. Collider well-formedness');
/* ------------------------------------------------------------------ */
const KINDS = new Set(['wall', 'door', 'crate', 'car', 'barrel', 'prop', 'window', 'platform']);
const seenColliders = new Set();
for (const [i, c] of colliders.entries()) {
  check(KINDS.has(c.kind), `collider[${i}] kind valid (${c.kind})`);
  for (const f of ['minX', 'maxX', 'minY', 'maxY', 'minZ', 'maxZ']) {
    check(Number.isFinite(c[f]), `collider[${i}] ${f} finite`, String(c[f]));
  }
  check(c.minX < c.maxX, `collider[${i}] minX < maxX`, `${c.minX} ${c.maxX}`);
  check(c.minY < c.maxY, `collider[${i}] minY < maxY`);
  check(c.minZ < c.maxZ, `collider[${i}] minZ < maxZ`, `${c.minZ} ${c.maxZ}`);
  check(c.minY >= -0.001, `collider[${i}] minY >= 0`);
  for (const f of ['blocksMove', 'blocksBullets', 'blocksNav']) {
    check(typeof c[f] === 'boolean', `collider[${i}] ${f} boolean`);
  }
  const sig = [c.minX, c.maxX, c.minY, c.maxY, c.minZ, c.maxZ].join('|');
  check(!seenColliders.has(sig), `collider[${i}] not duplicated`, sig);
  seenColliders.add(sig);
}
const wallCols = colliders.filter((c) => c.kind === 'wall');
const doorCols = colliders.filter((c) => c.kind === 'door');
const propCols = colliders.filter((c) => !['wall', 'door'].includes(c.kind));
log(`   colliders: ${colliders.length} (wall ${wallCols.length}, door ${doorCols.length}, props ${propCols.length})`);

/* ------------------------------------------------------------------ */
section('5. Wall enclosure of floor boundary');
/* ------------------------------------------------------------------ */
{
  const isWalk = (x, z) => floorSet.has(cellKey(x, z));
  const samples = [];
  const N4 = [
    [0, -1],
    [0, 1],
    [-1, 0],
    [1, 0],
  ];
  for (const k of floorSet) {
    const [x, z] = k.split(',').map(Number);
    for (const [dx, dz] of N4) {
      if (isWalk(x + dx, z + dz)) continue;
      // boundary edge segment between cell and solid neighbor
      let p0, p1;
      if (dx === 0) {
        const zl = z + dz * 0.5;
        p0 = [x - 0.5, zl];
        p1 = [x + 0.5, zl];
      } else {
        const xl = x + dx * 0.5;
        p0 = [xl, z - 0.5];
        p1 = [xl, z + 0.5];
      }
      for (const t of [0.1, 0.5, 0.9]) samples.push([p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t]);
    }
  }
  // Partition stubs are interior walls built across walkable cells to form the
  // four door chokepoints; boundary enclosure is checked against boundary walls only.
  const stubRects = partitions.flatMap((p) => p.stubs);
  const isStub = (c) => stubRects.some((s) => Math.abs(s.minX - c.minX) < 1e-6 && Math.abs(s.maxX - c.maxX) < 1e-6 && Math.abs(s.minZ - c.minZ) < 1e-6 && Math.abs(s.maxZ - c.maxZ) < 1e-6);
  const boundaryWalls = wallCols.filter((c) => !isStub(c));
  check(boundaryWalls.length > 60, `boundary wall colliders present (${boundaryWalls.length})`);
  let uncovered = 0;
  let badY = 0;
  for (const [sx, sz] of samples) {
    let ok = false;
    for (const c of boundaryWalls) {
      if (!c.blocksMove || !c.blocksBullets || !c.blocksNav) continue;
      if (sx >= c.minX - 0.005 && sx <= c.maxX + 0.005 && sz >= c.minZ - 0.005 && sz <= c.maxZ + 0.005) {
        if (c.minY <= 0.01 && c.maxY >= 3.5) ok = true;
        else badY++;
      }
    }
    if (!ok) uncovered++;
  }
  check(uncovered === 0, `all ${samples.length} boundary-edge samples covered by full-height wall colliders`, `${uncovered} uncovered`);
  check(badY === 0, 'wall colliders covering boundaries are full-height', `${badY}`);
  // boundary wall colliders must not cover walkable cell centres
  let wallIntrude = [];
  for (const c of boundaryWalls) {
    for (const k of floorSet) {
      const [x, z] = k.split(',').map(Number);
      if (x > c.minX + 1e-6 && x < c.maxX - 1e-6 && z > c.minZ + 1e-6 && z < c.maxZ - 1e-6) wallIntrude.push([k, c]);
    }
  }
  check(wallIntrude.length === 0, 'no wall collider covers a walkable cell centre', `${wallIntrude.length} cases`);
  // boundary wall collider centres should sit in the solid side (or on a boundary)
  let wallCentersWalkable = 0;
  for (const c of boundaryWalls) {
    const cx = (c.minX + c.maxX) / 2;
    const cz = (c.minZ + c.maxZ) / 2;
    if (isWalkablePoint(cx, cz)) wallCentersWalkable++;
  }
  check(wallCentersWalkable === 0, 'boundary wall collider centres lie outside the walkable union', `${wallCentersWalkable}`);
  // every wall collider must touch a walkable cell (no orphan walls deep in solid)
  let orphanWalls = 0;
  for (const c of wallCols) {
    // expand slightly and test if any walkable cell center is within 1.3m of the rectangle
    let near = false;
    for (let x = Math.floor(c.minX) - 1; x <= Math.ceil(c.maxX) + 1 && !near; x++) {
      for (let z = Math.floor(c.minZ) - 1; z <= Math.ceil(c.maxZ) + 1 && !near; z++) {
        if (floorSet.has(cellKey(x, z)) && distPointAABB(x, z, colliderRect(c)) < 1.2) near = true;
      }
    }
    if (!near) orphanWalls++;
  }
  check(orphanWalls === 0, 'no orphan wall colliders', `${orphanWalls}`);
}

/* ------------------------------------------------------------------ */
section('6. Door chokepoints');
/* ------------------------------------------------------------------ */
for (const d of DOOR_OPENINGS) {
  const line = d.line;
  // no collider overlaps the clear rectangle (raw footprint), and no nav collider either
  for (const c of colliders) {
    const r = colliderRect(c);
    if (rectOverlap(r, d.clear, 0.005)) {
      check(false, `door ${d.id}: collider ${JSON.stringify(r)} (${c.kind}) overlaps clear rect`);
    }
  }
  // raw horizontal clearance across the opening at the door line: cast an X ray at z=line
  const zs = [line - 0.6, line - 0.2, line, line + 0.2, line + 0.6];
  let minGap = Infinity;
  for (const z of zs) {
    // gather blocking intervals from all colliders whose z-range contains z and y range is player height
    const ints = [];
    for (const c of colliders) {
      if (z > c.minZ && z < c.maxZ && c.minY < 1.8 && c.maxY > 0.2) ints.push([c.minX, c.maxX]);
    }
    ints.sort((a, b) => a[0] - b[0]);
    // find open interval inside opening range
    let cur = d.opening.min;
    let best = 0;
    for (const [a, b] of ints) {
      if (b <= cur) continue;
      if (a > cur) best = Math.max(best, Math.min(a, d.opening.max) - cur);
      cur = Math.max(cur, b);
      if (cur >= d.opening.max) break;
    }
    if (cur < d.opening.max) best = Math.max(best, d.opening.max - cur);
    minGap = Math.min(minGap, best);
  }
  check(minGap >= 3.5, `door ${d.id}: raw gap at door line >= 3.5 m (${minGap.toFixed(2)} m)`);
  log(`   door ${d.id}: raw gap ${minGap.toFixed(2)} m, opening x [${d.opening.min}, ${d.opening.max}]`);
  // partition stubs exist on both sides
  const stubs = partitions.find((p) => p.id === d.id).stubs;
  check(stubs.length >= 1, `door ${d.id}: has wall stubs`);
  const leaves = partitions.find((p) => p.id === d.id).leaves;
  check(leaves.length === 2, `door ${d.id}: two door leaves`);
  for (const lf of leaves) {
    check(lf.aabb.minX < lf.aabb.maxX && lf.aabb.minZ < lf.aabb.maxZ, `door ${d.id} leaf AABB sane`);
  }
}

/* ------------------------------------------------------------------ */
section('7. Nav grid (inflated blocksNav colliders, 0.4 m)');
/* ------------------------------------------------------------------ */
const INFLATE = 0.4;
function navBlocked(x, z, extraNav = true) {
  for (const c of colliders) {
    if (!c.blocksNav) continue;
    if (extraNav && !c.blocksNav) continue;
    if (x > c.minX - INFLATE && x < c.maxX + INFLATE && z > c.minZ - INFLATE && z < c.maxZ + INFLATE) return true;
  }
  return false;
}
const freeCells = new Set();
for (const k of floorSet) {
  const [x, z] = k.split(',').map(Number);
  if (!navBlocked(x, z)) freeCells.add(k);
}
const reach = bfs(freeCells, cellKey(-6, 31));
check(reach.size === freeCells.size - 0 || reach.size / freeCells.size > 0.985, `nav reachability ${reach.size}/${freeCells.size}`, `${(100 * reach.size / freeCells.size).toFixed(1)}%`);
const unreachable = [...freeCells].filter((k) => !reach.has(k));
log(`   free nav cells: ${freeCells.size}/${floorSet.size}; reachable from T spawn: ${reach.size}; unreachable: ${unreachable.length} ${unreachable.slice(0, 12).join(' ')}`);
check(unreachable.length === 0, 'all free nav cells reachable from T spawn', unreachable.slice(0, 12).join(' '));
for (const team of ['T', 'CT']) {
  for (const s of SPAWNS[team]) {
    const k = cellKey(s.x, s.z);
    check(freeCells.has(k), `${team} spawn (${s.x},${s.z}) free in nav grid`);
    check(reach.has(k), `${team} spawn (${s.x},${s.z}) nav-reachable`);
  }
}
for (const key of ['A', 'B']) {
  const b = BOMBSITES[key];
  const k = cellKey(b.center.x, b.center.z);
  check(freeCells.has(k), `bombsite ${key} centre free in nav grid`);
  check(reach.has(k), `bombsite ${key} centre nav-reachable`);
  // plant zone mostly free in nav grid (>= 80%)
  let freeIn = 0;
  let totalIn = 0;
  for (let x = b.minX; x <= b.maxX; x++)
    for (let z = b.minZ; z <= b.maxZ; z++) {
      totalIn++;
      if (freeCells.has(cellKey(x, z))) freeIn++;
    }
  check(freeIn / totalIn >= 0.85, `bombsite ${key} plant zone nav-free >= 85% (${freeIn}/${totalIn})`);
}
// door traversal bands
for (const d of DOOR_OPENINGS) {
  // rows at floor(line-0.5) and ceil(line+0.5) bracket the door wall
  const rowList = [Math.floor(d.line - 0.5), Math.ceil(d.line + 0.5)];
  let worst = Infinity;
  let detail = '';
  for (const z of rowList) {
    // consecutive open cells within the opening range
    let bestRun = 0;
    let run = 0;
    for (let x = d.opening.min; x <= d.opening.max; x++) {
      const k = cellKey(x, z);
      if (freeCells.has(k) && reach.has(k)) {
        run++;
        bestRun = Math.max(bestRun, run);
      } else run = 0;
    }
    if (bestRun < worst) {
      worst = bestRun;
      detail = `row z=${z}: ${bestRun} open cells`;
    }
  }
  check(worst >= 3, `door ${d.id}: nav passage >= 3 cells (${worst})`, detail);
  log(`   door ${d.id}: nav band ${detail}`);
}

/* ------------------------------------------------------------------ */
section('8. Props: placement & overlap sanity');
/* ------------------------------------------------------------------ */
{
  // map prop colliders by nearest prop descriptor
  let idx = 0;
  const propRects = props.map((p, i) => {
    const c = propCols[i];
    return { p, c, r: colliderRect(c) };
  });
  idx = propRects.length;
  void idx;
  // props must be at least partly over the walkable union
  let offFloor = [];
  for (const { p, r } of propRects) {
    // sample centre and corners; at least the centre cell must be walkable
    const k = cellKey(Math.round(p.x), Math.round(p.z));
    if (!floorSet.has(k)) offFloor.push(p.id);
  }
  check(offFloor.length === 0, 'every prop centre is on the walkable floor', offFloor.join(' '));
  // no prop overlaps a wall collider (small tolerance)
  let propWall = [];
  for (const { p, r } of propRects) {
    for (const w of wallCols) {
      if (rectOverlap(r, colliderRect(w), 0.01)) propWall.push(`${p.id} vs wall ${JSON.stringify(colliderRect(w))}`);
    }
  }
  check(propWall.length === 0, 'no prop footprint overlaps a wall collider', propWall.slice(0, 5).join(' | '));
  // no prop overlaps another prop
  let propProp = [];
  for (let i = 0; i < propRects.length; i++)
    for (let j = i + 1; j < propRects.length; j++) {
      if (rectOverlap(propRects[i].r, propRects[j].r, 0.005))
        propProp.push(`${propRects[i].p.id} vs ${propRects[j].p.id}`);
    }
  check(propProp.length === 0, 'no prop footprints overlap each other', propProp.slice(0, 8).join(' | '));
  // prop kinds
  for (const { p, c } of propRects) {
    const allowed = { crate: ['crate'], crateStack: ['crate'], barrel: ['barrel'], car: ['car'], container: ['prop'], planter: ['prop'], stall: ['prop'] };
    check(allowed[p.type]?.includes(c.kind), `prop ${p.id} collider kind ${c.kind} matches type ${p.type}`);
    check(c.blocksMove && c.blocksBullets && c.blocksNav, `prop ${p.id} blocks move/bullets/nav`);
  }
  // props in door clear rects
  let propsInDoors = [];
  for (const { p, r } of propRects)
    for (const d of DOOR_OPENINGS) if (rectOverlap(r, d.clear, 0.005)) propsInDoors.push(`${p.id}@${d.id}`);
  check(propsInDoors.length === 0, 'no prop overlaps a door clear rect', propsInDoors.join(' '));
  // props in bombsite rects (nav-blocking)
  let propsInSite = [];
  for (const { p, r } of propRects)
    for (const key of ['A', 'B']) if (rectOverlap(r, BOMBSITES[key], 0.005)) propsInSite.push(`${p.id}@${key}`);
  check(propsInSite.length === 0, 'no prop overlaps a bombsite plant zone', propsInSite.join(' '));
  // spawn clearance for prop colliders specifically
  for (const team of ['T', 'CT']) {
    for (const s of SPAWNS[team]) {
      for (const { p, r } of propRects) {
        const dist = distPointAABB(s.x, s.z, r);
        if (dist < 0.79) check(false, `${team} spawn (${s.x},${s.z}) too close to prop ${p.id} (${dist.toFixed(2)} m)`);
      }
    }
  }
  log(`   props: ${props.length} (${[...new Set(props.map((p) => p.type))].join(', ')})`);
}

/* ------------------------------------------------------------------ */
section('9. Arch portals, tunnel roofs/ribs, tunnel coverage');
/* ------------------------------------------------------------------ */
{
  // portal openings must be walkable and clear of wall colliders
  for (const p of PORTALS) {
    const cA = p.center - p.halfWidth;
    const cB = p.center + p.halfWidth;
    const samples = [];
    for (let k = 1; k <= 9; k++) {
      const s = cA + ((cB - cA) * k) / 10;
      const side = p.dir === 1 ? -0.6 : 0.6; // walkable point on both sides of the plane
      if (p.axis === 'z') {
        samples.push([s, p.line + side], [s, p.line - side]);
        samples.push([s, p.line]);
      } else {
        samples.push([p.line + side, s], [p.line - side, s]);
        samples.push([p.line, s]);
      }
    }
    for (const [sx, sz] of samples) check(isWalkablePoint(sx, sz), `portal ${p.id}: opening point (${sx.toFixed(2)},${sz.toFixed(2)}) walkable`);
    // no wall collider inside the opening plane (y below spring)
    for (const w of wallCols) {
      const r = colliderRect(w);
      let hit = false;
      if (p.axis === 'z') {
        if (p.line > r.minZ + 1e-4 && p.line < r.maxZ - 1e-4) {
          hit = Math.max(r.minX, cA) < Math.min(r.maxX, cB) - 0.01;
        }
      } else if (p.line > r.minX + 1e-4 && p.line < r.maxX - 1e-4) {
        hit = Math.max(r.minZ, cA) < Math.min(r.maxZ, cB) - 0.01;
      }
      check(!hit, `portal ${p.id}: no wall collider blocks opening (${JSON.stringify(r)})`);
    }
    // geometry sanity
    check(p.halfWidth > 1 && p.rise > 0.3 && p.topY > p.springY + p.rise * 0.9, `portal ${p.id}: arch geometry sane`);
    if (!p.isRib) {
      const roofUnder = p.axis === 'x' ? TUNNEL_ROOFS : null;
      void roofUnder;
    }
  }
  // tunnel cells covered by roofs or portal panels
  const panels = PORTALS.map((p) => {
    const lo = p.dir === 1 ? p.line : p.line - p.thickness;
    const hi = p.dir === 1 ? p.line + p.thickness : p.line;
    const a = p.center - p.halfWidth;
    const b = p.center + p.halfWidth;
    return p.axis === 'z'
      ? { minX: a, maxX: b, minZ: lo, maxZ: hi }
      : { minX: lo, maxX: hi, minZ: a, maxZ: b };
  });
  let uncoveredTunnel = [];
  for (const k of floorSet) {
    const [x, z] = k.split(',').map(Number);
    // cells whose centre is at least 0.55 m inside a tunnel footprint are covered tunnel cells
    // (the half-cell at each portal mouth belongs to the open-air side of the portal)
    if (!TUNNEL_FOOTPRINTS.some((r) => x > r.minX + 0.55 && x < r.maxX - 0.55 && z > r.minZ + 0.55 && z < r.maxZ - 0.55)) continue;
    // cell centre must be under a roof, a portal panel, or a rib (within tolerance)
    const under =
      TUNNEL_ROOFS.some((r) => x >= r.minX - 0.01 && x <= r.maxX + 0.01 && z >= r.minZ - 0.01 && z <= r.maxZ + 0.01) ||
      panels.some((r) => x >= r.minX - 0.01 && x <= r.maxX + 0.01 && z >= r.minZ - 0.01 && z <= r.maxZ + 0.01);
    if (!under) uncoveredTunnel.push(k);
  }
  check(uncoveredTunnel.length === 0, 'all covered tunnel cells lie under a roof or portal panel', uncoveredTunnel.slice(0, 10).join(' '));
  // tunnel ribs sit inside tunnel footprints and span the tunnel width
  for (const rib of TUNNEL_RIBS) {
    check(rib.topY <= 4.3 && rib.springY >= 2.6, `rib ${rib.id}: dimensions`);
    check(rib.halfWidth >= 3.4 && rib.halfWidth <= 4.6, `rib ${rib.id}: width`);
    const lo = rib.line - rib.thickness / 2;
    const hi = rib.line + rib.thickness / 2;
    const a = rib.center - rib.halfWidth;
    const b = rib.center + rib.halfWidth;
    const inside = TUNNEL_FOOTPRINTS.some((r) => {
      if (rib.axis === 'x') return lo >= r.minX && hi <= r.maxX && a >= r.minZ - 0.01 && b <= r.maxZ + 0.01;
      return lo >= r.minZ && hi <= r.maxZ && a >= r.minX - 0.01 && b <= r.maxX + 0.01;
    });
    check(inside, `rib ${rib.id}: inside a tunnel footprint`);
  }
  for (const lamp of TUNNEL_LAMPS) {
    check(TUNNEL_FOOTPRINTS.some((r) => inRect(lamp.x, lamp.z, r)), `lamp (${lamp.x},${lamp.z}) inside tunnel`);
  }
  log(`   portals: ${PORTALS.length}, tunnel roofs: ${TUNNEL_ROOFS.length}, ribs: ${TUNNEL_RIBS.length}, lamps: ${TUNNEL_LAMPS.length} (${TUNNEL_LAMPS.filter((l) => l.light).length} lights)`);
  // wall chunks: corridors clear enough on main routes (min free width across a nav line)
  // check narrowest raw corridor at key cross-sections is >= 2.5 m
  const crossSections = [
    { name: 'mid corridor', axis: 'x', line: 0, range: [-5.5, 5.5] },
    { name: 'catwalk', axis: 'z', line: 8.5, range: [-12.5, -5.5] },
    { name: 'long A (door)', axis: 'x', line: 20, range: [25.5, 34.5] },
    { name: 'outside long', axis: 'z', line: 20, range: [27.5, 36.5] },
    { name: 'CT->A corridor', axis: 'z', line: 12, range: [-35.5, -27.5] },
    { name: 'CT->B corridor', axis: 'x', line: -20, range: [-35.5, -27.5] },
  ];
  for (const cs of crossSections) {
    let ints = [];
    for (const c of colliders) {
      if (!c.blocksMove || c.minY > 1.8 || c.maxY < 0.2) continue;
      if (cs.axis === 'x') {
        // cross-section at constant z = line; blocked intervals along x
        if (cs.line > c.minZ && cs.line < c.maxZ) ints.push([c.minX, c.maxX]);
      } else {
        if (cs.line > c.minX && cs.line < c.maxX) ints.push([c.minZ, c.maxZ]);
      }
    }
    ints.sort((a, b) => a[0] - b[0]);
    let cur = cs.range[0];
    let best = 0;
    for (const [a, b] of ints) {
      if (b <= cur) continue;
      if (a > cur) best = Math.max(best, Math.min(a, cs.range[1]) - cur);
      cur = Math.max(cur, b);
      if (cur >= cs.range[1]) break;
    }
    if (cur < cs.range[1]) best = Math.max(best, cs.range[1] - cur);
    check(best >= 2.5, `${cs.name}: raw clearance >= 2.5 m (${best.toFixed(2)} m)`);
    log(`   ${cs.name}: raw clearance ${best.toFixed(2)} m`);
  }
}

/* ------------------------------------------------------------------ */
section('10. Wall chunk sanity');
/* ------------------------------------------------------------------ */
{
  let bad = 0;
  for (const ch of wallChunks) {
    const b = chunkBox(ch);
    if (!(b.minX < b.maxX && b.minZ < b.maxZ)) bad++;
    if (!(ch.height >= 4.0 && ch.height <= 7.2)) bad++;
    if (!(ch.a < ch.b)) bad++;
    // core span inside extended span
    if (ch.coreA < ch.a - 1e-6 || ch.coreB > ch.b + 1e-6) bad++;
  }
  check(bad === 0, `all ${wallChunks.length} wall chunks sane (span/height/box)`);
  const heights = wallChunks.filter((c) => c.zone !== 'tunnel').map((c) => c.height);
  const minH = Math.min(...heights);
  const maxH = Math.max(...heights);
  check(minH >= 4.6 && maxH <= 7.0, `town wall heights varied within 4.6..7.0 (${minH.toFixed(2)}..${maxH.toFixed(2)})`);
  const mats = new Set(wallChunks.map((c) => c.material));
  log(`   wall heights ${minH.toFixed(2)}..${maxH.toFixed(2)} m; materials: ${[...mats].join(', ')}`);
}

/* ------------------------------------------------------------------ */
log(`\n${failures === 0 ? '✅' : '❌'} ${checks - failures}/${checks} checks passed${failures ? `, ${failures} FAILED` : ''}`);
if (failures > 0) process.exit(1);
