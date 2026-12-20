/**
 * de_dust2 — architectural builders: boundary walls (with plinths, cornices,
 * pilasters, shuttered windows, false doors, timber beam ends, wall lanterns),
 * the four door partitions with open wooden leaves, arched gateways, and the
 * tunnel roofs / ribs / beams / lamps.
 */
import * as THREE from 'three';
import {
  addBox,
  addBoxBase,
  addCylinder,
  addCylinderC,
  addArchPanel,
  addArchRing,
} from './geo.js';
import {
  hash2,
  chunkBox,
  ZONE_STYLE,
  PORTALS,
  TUNNEL_ROOFS,
  TUNNEL_RIBS,
  TUNNEL_LAMPS,
  TUNNEL_ROOF_Y,
  TUNNEL_ROOF_TOP,
} from './plan.js';

const h2 = (seed, salt) => hash2(seed | 0, salt | 0, 300);

/* ------------------------------------------------------------------------- */
/* Face-aligned helpers                                                       */
/* ------------------------------------------------------------------------- */

/**
 * Box aligned to a wall chunk's face.
 *  - u0..u1 : span along the wall
 *  - y0..y1 : vertical extent
 *  - d0..d1 : depth range measured from the boundary plane into the walkable
 *             side (negative = embedded into the wall, positive = protruding)
 */
function distBox(b, key, ch, u0, u1, y0, y1, d0, d1, opts = {}) {
  const depth = d1 - d0;
  const mid = (d0 + d1) / 2;
  if (ch.ori === 'h') {
    addBox(b, key, (u0 + u1) / 2, (y0 + y1) / 2, ch.line + ch.s * mid, u1 - u0, y1 - y0, depth, opts);
  } else {
    addBox(b, key, ch.line + ch.s * mid, (y0 + y1) / 2, (u0 + u1) / 2, depth, y1 - y0, u1 - u0, opts);
  }
}

/** Box anchored in the wall face and protruding into the walkable side. */
function faceBox(b, key, ch, u0, u1, y0, y1, protrude, { embed = 0.1 } = {}) {
  distBox(b, key, ch, u0, u1, y0, y1, -embed, protrude);
}

/** World point on a chunk's face at coordinate u, protruding `depth` into walkable space. */
function chunkFacePoint(ch, u, depth = 0) {
  if (ch.ori === 'h') return { x: u, z: ch.line + ch.s * depth };
  return { x: ch.line + ch.s * depth, z: u };
}

/** True when a world point (x,z) is within `pad` of any arch portal panel/opening. */
export function nearPortal(x, z, pad = 0.8) {
  for (const p of PORTALS) {
    const lo = Math.min(p.line, p.line + p.dir * p.thickness);
    const hi = Math.max(p.line, p.line + p.dir * p.thickness);
    const a = p.center - p.halfWidth;
    const b = p.center + p.halfWidth;
    if (p.axis === 'z') {
      if (x > a - pad && x < b + pad && z > lo - pad && z < hi + pad) return true;
    } else if (z > a - pad && z < b + pad && x > lo - pad && x < hi + pad) return true;
  }
  return false;
}

function inKeepout(ch, u, keepouts) {
  if (!keepouts) return false;
  const axis = ch.ori === 'h' ? 'z' : 'x';
  for (const k of keepouts) {
    if (k.axis !== axis) continue;
    if (Math.abs(k.line - ch.line) > 0.06) continue;
    if (u >= k.a && u <= k.b) return true;
  }
  return false;
}

/* ------------------------------------------------------------------------- */
/* Wall dressing pieces                                                       */
/* ------------------------------------------------------------------------- */

function addWindow(b, ch, u, shutterKey) {
  const y0 = 1.98;
  const y1 = 3.3;
  // dark paned glass
  faceBox(b, 'windowDark', ch, u - 0.52, u + 0.52, y0, y1, 0.045, { embed: 0.07 });
  // timber lintel + stone sill
  faceBox(b, 'woodDark', ch, u - 0.74, u + 0.74, y1, y1 + 0.17, 0.115, { embed: 0.1 });
  faceBox(b, 'stoneTrim', ch, u - 0.78, u + 0.78, 1.8, 1.96, 0.15, { embed: 0.1 });
  // jamb strips
  faceBox(b, 'woodDark', ch, u - 0.63, u - 0.53, 1.96, y1, 0.085, { embed: 0.07 });
  faceBox(b, 'woodDark', ch, u + 0.53, u + 0.63, 1.96, y1, 0.085, { embed: 0.07 });
  // painted shutters flanking the opening
  faceBox(b, shutterKey, ch, u - 1.07, u - 0.63, 1.9, 3.3, 0.08, { embed: 0.06 });
  faceBox(b, shutterKey, ch, u + 0.63, u + 1.07, 1.9, 3.3, 0.08, { embed: 0.06 });
  // iron hinge straps
  for (const sx of [-1, 1]) {
    const hx = u + sx * 0.98;
    faceBox(b, 'metal', ch, hx - 0.055, hx + 0.055, 2.24, 2.34, 0.1, { embed: 0.02 });
    faceBox(b, 'metal', ch, hx - 0.055, hx + 0.055, 2.88, 2.98, 0.1, { embed: 0.02 });
  }
}

function addFalseDoor(b, ch, u) {
  // closed wooden door set in a stone surround with a step
  faceBox(b, 'doorWood', ch, u - 0.56, u + 0.56, 0.14, 2.36, 0.06, { embed: 0.1 });
  faceBox(b, 'stoneTrim', ch, u - 0.76, u - 0.56, 0.14, 2.36, 0.12, { embed: 0.1 });
  faceBox(b, 'stoneTrim', ch, u + 0.56, u + 0.76, 0.14, 2.36, 0.12, { embed: 0.1 });
  faceBox(b, 'stoneTrim', ch, u - 0.84, u + 0.84, 2.36, 2.62, 0.14, { embed: 0.1 });
  faceBox(b, 'stoneTrim', ch, u - 0.18, u + 0.18, 2.62, 2.8, 0.17, { embed: 0.1 });
  faceBox(b, 'stoneTrim', ch, u - 0.86, u + 0.86, 0, 0.14, 0.22, { embed: 0.08 });
  // iron ring pull
  faceBox(b, 'metal', ch, u + 0.28, u + 0.46, 1.08, 1.24, 0.095, { embed: 0.02 });
  // small stone plaque above the lintel
  faceBox(b, 'stoneTrim', ch, u - 0.34, u + 0.34, 2.82, 3.02, 0.09, { embed: 0.04 });
}

function addVigas(b, ch, coreA, coreB, keepouts) {
  const y = ch.height - 0.95;
  const start = coreA + 0.92;
  const end = coreB - 0.72;
  for (let u = start; u <= end + 0.01; u += 0.86) {
    const fp = chunkFacePoint(ch, u, 0.4);
    if (nearPortal(fp.x, fp.z, 0.3)) continue;
    if (inKeepout(ch, u, keepouts)) continue;
    if (ch.ori === 'h') {
      addCylinderC(b, 'woodDark', u, y, ch.line + ch.s * 0.14, 0.075, 0.075, 0.62, { radialSeg: 8, rotX: Math.PI / 2 });
    } else {
      addCylinderC(b, 'woodDark', ch.line + ch.s * 0.14, y, u, 0.075, 0.075, 0.62, { radialSeg: 8, rotZ: Math.PI / 2 });
    }
  }
}

function addWallLantern(b, ch, u) {
  // iron bracket with a hanging warm lantern (emissive only; sun lights the map)
  distBox(b, 'metal', ch, u - 0.035, u + 0.035, 3.585, 3.655, 0, 0.46);
  distBox(b, 'metal', ch, u - 0.09, u + 0.09, 3.5, 3.74, -0.04, 0.05);
  // scroll brace
  distBox(b, 'metal', ch, u - 0.028, u + 0.028, 3.34, 3.42, 0.03, 0.12);
  distBox(b, 'metal', ch, u - 0.028, u + 0.028, 3.36, 3.44, 0.28, 0.38);
  // hanger + cap + base
  distBox(b, 'metal', ch, u - 0.018, u + 0.018, 3.3, 3.59, 0.42, 0.46);
  distBox(b, 'metal', ch, u - 0.15, u + 0.15, 3.3, 3.35, 0.31, 0.57);
  distBox(b, 'metal', ch, u - 0.13, u + 0.13, 3.02, 3.07, 0.33, 0.55);
  distBox(b, 'lanternGlow', ch, u - 0.105, u + 0.105, 3.07, 3.3, 0.355, 0.525);
  // corner posts
  for (const su of [-1, 1]) {
    for (const sd of [0.36, 0.52]) {
      distBox(b, 'metal', ch, u + su * 0.105 - 0.014, u + su * 0.105 + 0.014, 3.07, 3.3, sd - 0.014, sd + 0.014);
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Boundary walls                                                             */
/* ------------------------------------------------------------------------- */

export function buildBoundaryWalls(b, layout, keepouts = [], pilasterSkips = []) {
  for (const ch of layout.wallChunks) {
    const box = chunkBox(ch);
    const { a, b: bEnd, coreA, coreB, line, s, thickness: t, height: h, ori, zone } = ch;
    const len = bEnd - a;
    const coreLen = coreB - coreA;
    const isTunnel = zone === 'tunnel';
    const style = ZONE_STYLE[zone] || ZONE_STYLE.town;

    // ---- wall body ----
    if (ori === 'h') {
      addBoxBase(b, ch.material, (a + bEnd) / 2, 0, (box.minZ + box.maxZ) / 2, len, h, t);
    } else {
      addBoxBase(b, ch.material, (box.minX + box.maxX) / 2, 0, (a + bEnd) / 2, t, h, len);
    }

    // joint lines: darker recessed-looking seam where two chunks meet (same run)
    // (tiny vertical shadow strip, adds rhythm without z-fighting)

    // ---- plinth / skirting ----
    if (isTunnel) {
      distBox(b, 'tunnelStone', ch, a, bEnd, 0, 0.68, 0, 0.075, {});
      distBox(b, 'tunnelStone', ch, coreA + 0.5, coreB - 0.5, 0.68, 0.8, 0, 0.055, {});
    } else {
      distBox(b, 'stoneTrim', ch, a, bEnd, 0, 0.62, -0.12, 0.085);
      distBox(b, 'stoneTrim', ch, a, bEnd, 0.62, 0.74, -0.1, 0.045);
    }

    // ---- cornice + parapet cap ----
    if (!isTunnel) {
      const tile = zone === 'siteB' ? 'tileWest' : zone === 'siteA' || zone === 'longA' ? 'tileEast' : null;
      if (tile) {
        const horizontal = ori === 'h';
        const band = new THREE.BoxGeometry(horizontal ? len : 0.25, 0.5, horizontal ? 0.25 : len);
        const { uv, normal } = band.attributes;
        for (let i = 0; i < uv.count; i++) {
          if (horizontal ? normal.getZ(i) : normal.getX(i)) uv.setX(i, uv.getX(i) * Math.round(len * 2));
        }
        const center = chunkFacePoint(ch, (a + bEnd) / 2, 0.025);
        band.translate(center.x, h - 0.25, center.z);
        b.add(tile, band);
      } else {
        distBox(b, 'stoneTrim', ch, a, bEnd, h - 0.5, h, -0.1, 0.15);
      }
      distBox(b, 'stoneTrim', ch, a, bEnd, h - 0.62, h - 0.5, -0.08, 0.07);
      distBox(b, 'stoneTrim', ch, a, bEnd, h, h + 0.16, -0.12, 0.2);
      // a few merlon blocks for silhouette variety on tall chunks
      if (h >= 5.6 && h2(ch.seed, 17) > 0.45) {
        const n = coreLen > 5.2 ? 3 : 2;
        for (let i = 0; i < n; i++) {
          const u = coreA + 0.55 + ((coreLen - 1.1) * i) / (n - 1 || 1);
          distBox(b, 'stoneTrim', ch, u - 0.32, u + 0.32, h + 0.16, h + 0.52, -0.12, 0.16);
        }
      }
      // string course on some chunks
      if (h2(ch.seed, 19) > 0.5) {
        distBox(b, 'stoneTrim', ch, coreA, coreB, 2.62, 2.8, -0.08, 0.065);
      }
    }

    // ---- pilasters ----
    if (isTunnel) {
      const fpA = chunkFacePoint(ch, coreA + 0.28, 0.4);
      if (!nearPortal(fpA.x, fpA.z, 0.55)) {
        faceBox(b, 'tunnelStone', ch, coreA, coreA + 0.46, 0.68, 4.25, 0.095, { embed: 0.1 });
        faceBox(b, 'tunnelStone', ch, coreA - 0.03, coreA + 0.49, 4.02, 4.25, 0.13, { embed: 0.1 });
      }
      if (coreLen >= 5.2) {
        const mid = coreA + coreLen / 2;
        const fpM = chunkFacePoint(ch, mid, 0.4);
        if (!nearPortal(fpM.x, fpM.z, 0.55)) {
          faceBox(b, 'tunnelStone', ch, mid - 0.22, mid + 0.22, 0.68, 4.25, 0.095, { embed: 0.1 });
          faceBox(b, 'tunnelStone', ch, mid - 0.26, mid + 0.26, 4.02, 4.25, 0.13, { embed: 0.1 });
        }
      }
      continue; // no windows / doors / lanterns / beams in tunnels
    }

    // pilaster at chunk start (skipped near portals or where wall decor sits)
    {
      const fp = chunkFacePoint(ch, coreA + 0.28, 0.4);
      if (coreLen >= 2.6 && !nearPortal(fp.x, fp.z, 0.65) && !inKeepout(ch, coreA + 0.28, pilasterSkips)) {
        faceBox(b, 'stoneTrim', ch, coreA, coreA + 0.5, 0.74, h - 0.56, 0.1, { embed: 0.12 });
        faceBox(b, 'stoneTrim', ch, coreA - 0.035, coreA + 0.535, h - 0.78, h - 0.56, 0.14, { embed: 0.12 });
        faceBox(b, 'stoneTrim', ch, coreA - 0.035, coreA + 0.535, 0.74, 0.94, 0.13, { embed: 0.12 });
      }
    }

    // ---- features decided deterministically from the chunk seed ----
    const rWin = h2(ch.seed, 3);
    const rDoor = h2(ch.seed, 5);
    const rBeam = h2(ch.seed, 7);
    const rLantern = h2(ch.seed, 9);

    let hasWindow = false;
    // windows
    if (coreLen >= 3.6 && rWin < style.windowChance) {
      const centers = coreLen >= 7.4 ? [coreA + coreLen * 0.28, coreA + coreLen * 0.72] : [coreA + coreLen * 0.5];
      let placed = 0;
      for (const c of centers) {
        if (inKeepout(ch, c, keepouts)) continue;
        const fp = chunkFacePoint(ch, c, 0.45);
        if (nearPortal(fp.x, fp.z, 1.05)) continue;
        const shutterKey = h2(ch.seed, 31 + placed) < 0.44 ? 'shutterTeal' : 'shutterWood';
        addWindow(b, ch, c, shutterKey);
        placed++;
      }
      hasWindow = placed > 0;
    }

    // decorative closed door
    let hasDoor = false;
    if (!hasWindow && coreLen >= 4.3 && rDoor < 0.24) {
      const c = coreA + coreLen * 0.5;
      const fp = chunkFacePoint(ch, c, 0.5);
      if (!inKeepout(ch, c, keepouts) && !nearPortal(fp.x, fp.z, 1.35)) {
        addFalseDoor(b, ch, c);
        hasDoor = true;
      }
    }

    // timber beam ends (vigas)
    if (coreLen >= 3.2 && rBeam < 0.4) addVigas(b, ch, coreA, coreB, keepouts);

    // wall lantern near chunk start
    if (coreLen >= 3.2 && rLantern < 0.26) {
      const u = coreA + 0.92;
      const fp = chunkFacePoint(ch, u, 0.5);
      if (!inKeepout(ch, u, keepouts) && !nearPortal(fp.x, fp.z, 1.1)) {
        if (!(hasDoor && coreLen < 5)) addWallLantern(b, ch, u);
      }
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Door partitions & leaves                                                   */
/* ------------------------------------------------------------------------- */

export function buildPartitions(b, layout) {
  for (const p of layout.partitions) {
    const h = p.height;
    const t = p.thickness;
    const line = p.line;
    const wallKey = p.wallMaterial;
    const { wallSpan, opening, stubs, leaves } = p;

    // stub bodies + plinth + cornice
    for (const stub of stubs) {
      const cx = (stub.minX + stub.maxX) / 2;
      const len = stub.maxX - stub.minX;
      addBoxBase(b, wallKey, cx, 0, line, len, h, t);
      addBoxBase(b, 'stoneTrim', cx, 0, line, len, 0.62, t + 0.18);
      addBoxBase(b, 'stoneTrim', cx, 0.62, line, len, 0.12, t + 0.06);
    }
    // wall above the opening
    const openMid = (opening.min + opening.max) / 2;
    const openW = opening.max - opening.min;
    addBoxBase(b, wallKey, openMid, p.lintelY1, line, openW, h - p.lintelY1, t);
    // full-width cornice + cap
    const spanMid = (wallSpan.min + wallSpan.max) / 2;
    const spanW = wallSpan.max - wallSpan.min;
    addBoxBase(b, 'stoneTrim', spanMid, h - 0.5, line, spanW, 0.5, t + 0.28);
    addBoxBase(b, 'stoneTrim', spanMid, h - 0.62, line, spanW, 0.12, t + 0.12);
    addBoxBase(b, 'stoneTrim', spanMid, h, line, spanW, 0.16, t + 0.36);

    // heavy timber lintel + stone corbels
    addBoxBase(b, 'wood', openMid, p.lintelY0, line, openW + 0.74, p.lintelY1 - p.lintelY0, t + 0.24);
    addBoxBase(b, 'stoneTrim', openMid, p.lintelY1, line, openW + 0.1, 0.12, t + 0.14);
    for (const [a0, a1] of [
      [opening.min - 0.38, opening.min + 0.04],
      [opening.max - 0.04, opening.max + 0.38],
    ]) {
      addBoxBase(b, 'stoneTrim', (a0 + a1) / 2, p.lintelY0 - 0.26, line, a1 - a0, 0.26, t + 0.22);
    }

    // stone jamb pilasters framing the opening (kept outside the opening span)
    for (const side of [-1, 1]) {
      const j0 = side < 0 ? opening.min - 0.46 : opening.max;
      const jc = j0 + 0.23;
      addBoxBase(b, 'stoneTrim', jc, 0, line, 0.46, p.lintelY0, t + 0.22);
      addBoxBase(b, 'stoneTrim', jc, 0, line, 0.5, 0.62, t + 0.32);
      addBoxBase(b, 'stoneTrim', jc, p.lintelY0 - 0.2, line, 0.52, 0.2, t + 0.28);
      addBoxBase(b, 'stoneTrim', jc + side * 0.01, 0.62, line, 0.5, 0.12, t + 0.3);
    }

    // small vented windows above the lintel on the stubs
    if (h >= 5.05) {
      for (const stub of stubs) {
        const slen = stub.maxX - stub.minX;
        if (slen < 1.1) continue;
        const cx = (stub.minX + stub.maxX) / 2;
        const wy0 = 3.8;
        const wy1 = 4.46;
        addBox(b, 'windowDark', cx, (wy0 + wy1) / 2, line, 0.82, wy1 - wy0, t + 0.1);
        addBoxBase(b, 'woodDark', cx, wy1, line, 0.98, 0.14, t + 0.18);
        addBoxBase(b, 'stoneTrim', cx, wy0 - 0.12, line, 1.04, 0.12, t + 0.22);
        // shutters flanking the little window
        addBox(b, 'shutterWood', cx - 0.66, (wy0 + wy1) / 2, line, 0.36, wy1 - wy0 + 0.04, t + 0.12);
        addBox(b, 'shutterWood', cx + 0.66, (wy0 + wy1) / 2, line, 0.36, wy1 - wy0 + 0.04, t + 0.12);
      }
    }

    // stone threshold strip
    addBoxBase(b, 'stoneTrim', openMid, 0, line, openW, 0.035, t + 0.06);

    // open wooden door leaves
    for (const leaf of leaves) {
      const { hinge, dir, width, height, thick, center, yaw } = leaf;
      addBox(b, 'doorWood', center.x, height / 2, center.z, width, height, thick, { rotY: yaw });
      // iron strap hinges near the hinge edge
      for (const hy of [0.72, 2.24]) {
        const hx = hinge.x + dir.x * 0.11;
        const hz = hinge.z + dir.z * 0.11;
        addBox(b, 'metal', hx, hy, hz, 0.24, 0.2, thick + 0.075, { rotY: yaw });
      }
      // small brass kick plate on the free edge
      const kx = hinge.x + dir.x * (width - 0.22);
      const kz = hinge.z + dir.z * (width - 0.22);
      addBox(b, 'metal', kx, 0.32, kz, 0.34, 0.46, thick + 0.06, { rotY: yaw });
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Arched gateways (portals)                                                  */
/* ------------------------------------------------------------------------- */

export function buildPortals(b, layout) {
  for (const p of layout.portals) {
    addArchPanel(b, p.material, p);
    addArchRing(b, p.ringMaterial, p, { ringThickness: 0.38, protrude: 0.07, segs: 15 });
    const panelCenter = p.line + (p.dir * p.thickness) / 2;
    // impost blocks at the arch spring points
    for (const side of [-1, 1]) {
      const u = p.center + side * (p.halfWidth + 0.29);
      if (p.axis === 'z') {
        addBoxBase(b, p.ringMaterial, u, p.springY - 0.24, panelCenter, 0.58, 0.44, p.thickness + 0.2);
      } else {
        addBoxBase(b, p.ringMaterial, panelCenter, p.springY - 0.24, u, p.thickness + 0.2, 0.44, 0.58);
      }
    }
    // coping along the top
    if (p.axis === 'z') {
      addBoxBase(b, p.ringMaterial, p.center, p.topY, panelCenter, p.halfWidth * 2 + 0.4, 0.2, p.thickness + 0.26);
    } else {
      addBoxBase(b, p.ringMaterial, panelCenter, p.topY, p.center, p.thickness + 0.26, 0.2, p.halfWidth * 2 + 0.4);
    }
    // stone springer band below the impost (flush pilaster on both faces only on big gates)
    if (p.halfWidth >= 4.4 && !p.isRib) {
      for (const side of [-1, 1]) {
        const u = p.center + side * (p.halfWidth + 0.29);
        if (p.axis === 'z') {
          addBoxBase(b, p.ringMaterial, u, 0.2, panelCenter, 0.58, p.springY - 0.44, p.thickness + 0.12);
        } else {
          addBoxBase(b, p.ringMaterial, panelCenter, 0.2, u, p.thickness + 0.12, p.springY - 0.44, 0.58);
        }
      }
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Tunnels: roofs, ribs, beams, lamps                                         */
/* ------------------------------------------------------------------------- */

const TUNNEL_BEAM_SPANS = [
  { axis: 'x', a: -24.5, b: -8.7, c0: 27.5, c1: 36.5, ribs: [-18, -12], portals: [-8.5] },
  { axis: 'z', a: 15.5, b: 27.5, c0: -24.5, c1: -15.5, ribs: [22], portals: [15.5] },
  { axis: 'x', a: -36.5, b: -15.5, c0: 9.5, c1: 16.5, ribs: [-30, -22], portals: [] },
  { axis: 'z', a: -7.5, b: 9.5, c0: -36.5, c1: -27.5, ribs: [4.5, -2], portals: [-7.5] },
  { axis: 'x', a: -22.5, b: -5.8, c0: 1.5, c1: 8.5, ribs: [-17.5, -11], portals: [-5.5] },
  { axis: 'z', a: -7.5, b: 1.5, c0: -22.5, c1: -15.5, ribs: [-1.5], portals: [-7.5] },
];

const TUNNEL_WALL_LANTERNS = [
  { x: -20.5, y: 3.02, z: 36.5, nx: 0, nz: -1 },
  { x: -14.0, y: 3.02, z: 27.5, nx: 0, nz: 1 },
  { x: -24.5, y: 3.02, z: 20.0, nx: 1, nz: 0 },
  { x: -36.5, y: 3.02, z: 13.2, nx: 1, nz: 0 },
  { x: -15.5, y: 3.02, z: 12.4, nx: -1, nz: 0 },
  { x: -36.5, y: 3.02, z: 6.8, nx: 1, nz: 0 },
  { x: -27.5, y: 3.02, z: 0.6, nx: -1, nz: 0 },
  { x: -11.0, y: 3.02, z: 1.5, nx: 0, nz: 1 },
  { x: -18.0, y: 3.02, z: 8.5, nx: 0, nz: -1 },
  { x: -15.5, y: 3.02, z: -4.2, nx: -1, nz: 0 },
  { x: -22.5, y: 3.02, z: -0.4, nx: 1, nz: 0 },
  { x: -32.0, y: 3.02, z: -7.5, nx: 0, nz: -1 },
];

function addTunnelWallLantern(b, l) {
  const nx = l.nx;
  const nz = l.nz;
  const out = 0.34;
  // arm + wall plate
  if (nx !== 0) {
    addBox(b, 'metal', l.x + nx * 0.2, l.y + 0.62, l.z, 0.42, 0.05, 0.05);
    addBox(b, 'metal', l.x + nx * 0.02, l.y + 0.62, l.z, 0.06, 0.2, 0.16);
    addBox(b, 'metal', l.x + nx * 0.4, l.y + 0.4, l.z, 0.025, 0.46, 0.025);
    addBox(b, 'metal', l.x + nx * out, l.y + 0.24, l.z, 0.26, 0.05, 0.26);
    addBox(b, 'metal', l.x + nx * out, l.y - 0.04, l.z, 0.22, 0.04, 0.22);
    addBox(b, 'lanternGlow', l.x + nx * out, l.y + 0.1, l.z, 0.16, 0.24, 0.16);
  } else {
    addBox(b, 'metal', l.x, l.y + 0.62, l.z + nz * 0.2, 0.05, 0.05, 0.42);
    addBox(b, 'metal', l.x, l.y + 0.62, l.z + nz * 0.02, 0.16, 0.2, 0.06);
    addBox(b, 'metal', l.x, l.y + 0.4, l.z + nz * 0.4, 0.025, 0.46, 0.025);
    addBox(b, 'metal', l.x, l.y + 0.24, l.z + nz * out, 0.26, 0.05, 0.26);
    addBox(b, 'metal', l.x, l.y - 0.04, l.z + nz * out, 0.22, 0.04, 0.22);
    addBox(b, 'lanternGlow', l.x, l.y + 0.1, l.z + nz * out, 0.16, 0.24, 0.16);
  }
}

export function buildTunnels(b) {
  const lights = [];

  // roof slabs
  for (const r of TUNNEL_ROOFS) {
    addBoxBase(
      b,
      'tunnelBrick',
      (r.minX + r.maxX) / 2,
      TUNNEL_ROOF_Y,
      (r.minZ + r.maxZ) / 2,
      r.maxX - r.minX,
      TUNNEL_ROOF_TOP - TUNNEL_ROOF_Y,
      r.maxZ - r.minZ
    );
  }

  // transverse vault ribs
  for (const rib of TUNNEL_RIBS) {
    addArchPanel(b, rib.material, rib);
    addArchRing(b, rib.ringMaterial, rib, { ringThickness: 0.3, protrude: 0.04, segs: 11 });
  }

  // dark timber ceiling beams
  for (const t of TUNNEL_BEAM_SPANS) {
    const len = t.b - t.a;
    const n = Math.max(1, Math.floor(len / 2.3));
    for (let i = 1; i <= n; i++) {
      const pos = t.a + (len * i) / (n + 1);
      if (t.ribs.some((r) => Math.abs(r - pos) < 0.85)) continue;
      if (t.portals.some((p) => Math.abs(p - pos) < 0.9)) continue;
      const midC = (t.c0 + t.c1) / 2;
      const span = t.c1 - t.c0;
      if (t.axis === 'x') addBox(b, 'woodDark', pos, TUNNEL_ROOF_Y - 0.11, midC, 0.2, 0.22, span);
      else addBox(b, 'woodDark', midC, TUNNEL_ROOF_Y - 0.11, pos, span, 0.22, 0.2);
    }
  }

  // hanging ceiling lamps
  for (const lamp of TUNNEL_LAMPS) {
    addCylinder(b, 'metal', lamp.x, 3.66, lamp.z, 0.025, 0.025, TUNNEL_ROOF_Y - 3.66, { radialSeg: 6 });
    addBox(b, 'metal', lamp.x, 3.64, lamp.z, 0.32, 0.06, 0.32);
    addBox(b, 'metal', lamp.x, 3.31, lamp.z, 0.26, 0.05, 0.26);
    addBox(b, 'lanternGlow', lamp.x, 3.46, lamp.z, 0.2, 0.24, 0.2);
    for (const sx of [-1, 1]) {
      for (const sz of [-1, 1]) addBox(b, 'metal', lamp.x + sx * 0.1, 3.46, lamp.z + sz * 0.1, 0.026, 0.26, 0.026);
    }
    if (lamp.light) {
      const light = new THREE.PointLight(0xffc98a, 20, 17, 2);
      light.position.set(lamp.x, 3.15, lamp.z);
      light.castShadow = false;
      light.name = 'dust2_tunnelLamp';
      lights.push(light);
    }
  }

  // small wall lanterns along the tunnels (emissive only)
  for (const l of TUNNEL_WALL_LANTERNS) addTunnelWallLantern(b, l);

  return lights;
}
