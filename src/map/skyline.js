/**
 * de_dust2 — out-of-bounds skyline: clustered sandstone townhouses, a teal-
 * domed minaret, a crenellated watchtower, a radio/satellite mast, rooftop
 * water tanks, dishes, palms and a second, hazier row of buildings.
 *
 * Nothing here is reachable: the collider boundary already encloses the whole
 * walkable union. All skyline geometry uses non-shadow-casting batches
 * (`sky:` prefix) so the sun's shadow map stays focused on the playable map.
 */
import * as THREE from 'three';
import {
  addBox,
  addBoxBase,
  addCylinder,
  addCylinderC,
  addCone,
  addSphere,
  addPlane,
} from './geo.js';
import { addPalmTree } from './props.js';

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const WALL_MATS = ['plasterLight', 'plasterWarm', 'plasterDeep', 'mudBrick', 'plasterWarm', 'plasterLight', 'plasterDeep'];
const SHUTTERS = ['shutterWood', 'shutterWood', 'shutterTeal'];

/* ------------------------------------------------------------------------- */
/* Face helpers for skyline volumes                                           */
/* ------------------------------------------------------------------------- */

/**
 * Box on a building face. face = [fx, fz] unit axis pointing toward the map.
 * (plane, u) is the face plane coordinate and the along-face coordinate;
 * d0..d1 is depth from the face plane (positive = outward toward the map).
 */
function faceBoxSky(b, key, face, plane, u, y0, y1, alongW, d0, d1) {
  const depth = d1 - d0;
  const mid = (d0 + d1) / 2;
  if (face[1] !== 0) {
    addBox(b, key, u, (y0 + y1) / 2, plane + face[1] * mid, alongW, y1 - y0, depth);
  } else {
    addBox(b, key, plane + face[0] * mid, (y0 + y1) / 2, u, depth, y1 - y0, alongW);
  }
}

/* ------------------------------------------------------------------------- */
/* Generic townhouse                                                          */
/* ------------------------------------------------------------------------- */

function addWindowsOnFace(b, { face, plane, u0, u1, h, rng, shutterKey }) {
  const span = u1 - u0;
  if (span < 1.5) return;
  const cols = Math.max(1, Math.floor(span / 2.35));
  const step = span / cols;
  let y = 3.6;
  while (y + 1.45 < h - 1.1) {
    for (let c = 0; c < cols; c++) {
      if (rng() < 0.14) continue; // a few blank bays
      const u = u0 + step * (c + 0.5);
      const w = 0.82;
      const wy0 = y;
      const wy1 = y + 1.2;
      // dark paned glass
      faceBoxSky(b, 'sky:windowDark', face, plane, u, wy0, wy1, w, 0.0, 0.07);
      // stone lintel + sill
      faceBoxSky(b, 'sky:stoneTrim', face, plane, u, wy1, wy1 + 0.16, w + 0.3, 0.0, 0.13);
      faceBoxSky(b, 'sky:stoneTrim', face, plane, u, wy0 - 0.14, wy0, w + 0.34, 0.0, 0.17);
      // shutters
      if (rng() < 0.62) {
        faceBoxSky(b, `sky:${shutterKey}`, face, plane, u - 0.61, wy0 - 0.04, wy1 + 0.04, 0.36, 0.0, 0.1);
        faceBoxSky(b, `sky:${shutterKey}`, face, plane, u + 0.61, wy0 - 0.04, wy1 + 0.04, 0.36, 0.0, 0.1);
      }
    }
    y += 2.7;
  }
}

function addWaterTank(b, x, baseY, z, r = 0.85, h = 1.55) {
  // legs
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBox(b, 'sky:metal', x + sx * r * 0.62, baseY + 0.28, z + sz * r * 0.62, 0.09, 0.56, 0.09);
    }
  }
  // tank body (wooden staves / metal drum look)
  addCylinder(b, 'sky:woodDark', x, baseY + 0.55, z, r, r, h, { radialSeg: 12 });
  // metal bands
  for (const t of [0.28, 0.7]) {
    addCylinder(b, 'sky:metal', x, baseY + 0.55 + h * t - 0.05, z, r + 0.025, r + 0.025, 0.1, { radialSeg: 12 });
  }
  // conical cap
  addCone(b, 'sky:metal', x, baseY + 0.55 + h, z, r * 1.05, 0.4, { radialSeg: 12 });
}

function addRooftopDish(b, x, baseY, z, yaw = 0.6) {
  addBox(b, 'sky:metal', x, baseY + 0.5, z, 0.08, 1.0, 0.08);
  const dx = Math.cos(yaw);
  const dz = Math.sin(yaw);
  // shallow dish (open cone tilted skyward/outward)
  const g = new THREE.ConeGeometry(0.62, 0.34, 12, 1, true);
  g.rotateX(Math.PI * 0.42);
  g.rotateY(-yaw);
  g.translate(x + dx * 0.22, baseY + 1.1, z + dz * 0.22);
  b.add('sky:dishCream', g);
  addCylinderC(b, 'sky:metal', x + dx * 0.36, baseY + 1.14, z + dz * 0.36, 0.035, 0.035, 0.3, { radialSeg: 6, rotX: Math.PI / 2, rotY: -yaw });
}

function addHipRoof(b, x, baseY, z, w, d, roofH) {
  // eave slab
  addBoxBase(b, 'sky:stoneTrim', x, baseY, z, w + 0.55, 0.16, d + 0.55);
  const g = new THREE.ConeGeometry(1, 1, 4, 1);
  g.rotateY(Math.PI / 4);
  g.scale(w / Math.SQRT2, roofH, d / Math.SQRT2);
  g.translate(x, baseY + 0.16 + roofH / 2, z);
  b.add('sky:roofTile', g);
}

function addDome(b, x, baseY, z, w, d, mat, rng) {
  // square base block, drum, hemisphere, finial
  addBoxBase(b, 'sky:stoneTrim', x, baseY, z, Math.min(w, d) * 0.74, 0.7, Math.min(w, d) * 0.74);
  const r = Math.min(w, d) * 0.27 + 0.3;
  addCylinder(b, 'sky:stoneTrim', x, baseY + 0.7, z, r, r, 1.0, { radialSeg: 16 });
  addCylinder(b, `sky:${mat}`, x, baseY + 1.62, z, r + 0.06, r + 0.06, 0.18, { radialSeg: 16 });
  addSphere(b, `sky:${mat}`, x, baseY + 1.78, z, r, { wSeg: 16, hSeg: 9, thetaLength: Math.PI / 2, scaleY: 1.05 });
  addCone(b, 'sky:metal', x, baseY + 1.78 + r, z, 0.16, 0.9, { radialSeg: 8 });
  addSphere(b, 'sky:metal', x, baseY + 1.78 + r + 0.92, z, 0.17, { wSeg: 8, hSeg: 6 });
  void rng;
}

/**
 * Add one townhouse. `face` = unit vector pointing toward the map; windows and
 * roof composition follow it. Returns the descriptor.
 */
function addBuilding(b, desc) {
  const { x, z, w, d, h, mat, face, rng, roof = 'auto', simple = false } = desc;
  // body + base course
  addBoxBase(b, `sky:${mat}`, x, 0, z, w, h, d);
  addBoxBase(b, 'sky:stoneTrim', x, 0, z, w + 0.2, 0.95, d + 0.2);
  if (!simple && h > 8.8 && rng() > 0.5) {
    // string course
    addBoxBase(b, 'sky:stoneTrim', x, 4.15, z, w + 0.16, 0.22, d + 0.16);
  }
  // windows on map-facing face
  if (!simple) {
    const shutterKey = SHUTTERS[Math.floor(rng() * SHUTTERS.length)];
    if (face[1] !== 0) {
      const plane = z + face[1] * (d / 2);
      const u0 = x - w / 2 + 0.95;
      const u1 = x + w / 2 - 0.95;
      addWindowsOnFace(b, { face, plane, u0, u1, h, rng, shutterKey });
    } else {
      const plane = x + face[0] * (w / 2);
      const u0 = z - d / 2 + 0.95;
      const u1 = z + d / 2 - 0.95;
      addWindowsOnFace(b, { face, plane, u0, u1, h, rng, shutterKey });
    }
  }

  // ---- roof ----
  let style = roof;
  if (style === 'auto') {
    const r = rng();
    if (r < 0.16 && Math.min(w, d) > 5.2) style = 'dome';
    else if (r < 0.44) style = 'hip';
    else style = 'flat';
  }
  let topY = h;
  if (style === 'hip') {
    // small parapet strip below the hip
    addBoxBase(b, 'sky:stoneTrim', x, h, z, w + 0.3, 0.34, d + 0.3);
    addHipRoof(b, x, h + 0.34, z, w, d, 1.7 + rng() * 1.1);
    topY = h + 0.34;
    return { ...desc, topY };
  }
  if (style === 'dome') {
    addBoxBase(b, 'sky:stoneTrim', x, h, z, w + 0.28, 0.42, d + 0.28);
    const domeMat = rng() < 0.65 ? 'domeTeal' : 'domeSand';
    addDome(b, x, h + 0.42, z, w, d, domeMat, rng);
    topY = h + 2.4;
    return { ...desc, topY };
  }
  // flat roof: deck + parapet rim + merlons
  addBoxBase(b, 'sky:mudBrick', x, h, z, w - 0.44, 0.1, d - 0.44);
  const rimH = 0.55 + rng() * 0.25;
  const rimMat = rng() < 0.4 ? `sky:${mat}` : 'sky:stoneTrim';
  // front/back rims (perpendicular to face)
  if (face[1] !== 0) {
    addBoxBase(b, rimMat, x, h, z - d / 2 + 0.19, w + 0.24, rimH, 0.38);
    addBoxBase(b, rimMat, x, h, z + d / 2 - 0.19, w + 0.24, rimH, 0.38);
    addBoxBase(b, rimMat, x - w / 2 + 0.16, h, z, 0.36, rimH, d + 0.24);
    addBoxBase(b, rimMat, x + w / 2 - 0.16, h, z, 0.36, rimH, d + 0.24);
  } else {
    addBoxBase(b, rimMat, x - w / 2 + 0.19, h, z, 0.38, rimH, d + 0.24);
    addBoxBase(b, rimMat, x + w / 2 - 0.19, h, z, 0.38, rimH, d + 0.24);
    addBoxBase(b, rimMat, x, h, z - d / 2 + 0.16, w + 0.24, rimH, 0.36);
    addBoxBase(b, rimMat, x, h, z + d / 2 - 0.16, w + 0.24, rimH, 0.36);
  }
  topY = h + rimH;
  // merlons on the map-facing rim
  if (rng() < 0.55) {
    const alongW = face[1] !== 0 ? w : d;
    const n = Math.max(2, Math.floor(alongW / 1.7));
    for (let i = 0; i < n; i++) {
      if (rng() < 0.2) continue;
      const u = (i - (n - 1) / 2) * (alongW / n);
      if (face[1] !== 0) addBoxBase(b, rimMat, x + u, h + rimH, z + face[1] * (d / 2 - 0.19), 0.62, 0.34, 0.34);
      else addBoxBase(b, rimMat, x + face[0] * (w / 2 - 0.19), h + rimH, z + u, 0.34, 0.34, 0.62);
    }
  }
  // rooftop clutter on flat roofs
  if (rng() < 0.62) {
    const tx = x + (rng() - 0.5) * (w - 3.2);
    const tz = z + (rng() - 0.5) * (d - 3.0);
    addWaterTank(b, tx, h + 0.1, tz, 0.68 + rng() * 0.3, 1.35 + rng() * 0.5);
  }
  if (rng() < 0.45) {
    const sx = x + (rng() - 0.5) * (w - 2.6);
    const sz = z + (rng() - 0.5) * (d - 2.6);
    addBoxBase(b, `sky:${mat}`, sx, h + 0.1, sz, 1.9, 2.0, 1.9);
    addBoxBase(b, 'sky:stoneTrim', sx, h + 2.1, sz, 2.15, 0.16, 2.15);
    // dark doorway on the hut
    addBoxBase(b, 'sky:woodDark', sx, h + 0.1, sz + 0.97, 0.7, 1.5, 0.08);
  }
  if (rng() < 0.3) {
    addRooftopDish(b, x + (rng() - 0.5) * (w - 2.2), h + 0.1, z + (rng() - 0.5) * (d - 2.2), rng() * 6.28);
  }
  return { ...desc, topY };
}

/* ------------------------------------------------------------------------- */
/* Bands                                                                      */
/* ------------------------------------------------------------------------- */

function scatterBand(b, cfg) {
  const { axis, from, to, front, depthDir, rng, minH, maxH, reserved = [], simple = false, gapMin = 0.25, gapMax = 0.9 } = cfg;
  const face = axis === 'x' ? [0, -depthDir] : [-depthDir, 0];
  const out = [];
  let cursor = from;
  let guard = 0;
  while (cursor < to - 4.2 && guard++ < 80) {
    const wAlong = 5.0 + rng() * 4.2;
    // skip reserved intervals
    let hit = reserved.find((r) => cursor + wAlong > r.a && cursor < r.b);
    if (hit) {
      cursor = hit.b + 0.55;
      continue;
    }
    if (cursor + wAlong > to) break;
    const depth = 5.2 + rng() * 3.2;
    const h = minH + rng() * (maxH - minH);
    const mat = WALL_MATS[Math.floor(rng() * WALL_MATS.length)];
    let desc;
    if (axis === 'x') {
      const x = cursor + wAlong / 2;
      const z = front + depthDir * (depth / 2);
      desc = { x, z, w: wAlong, d: depth, h, mat, face, rng, simple };
    } else {
      const z = cursor + wAlong / 2;
      const x = front + depthDir * (depth / 2);
      desc = { x, z, w: depth, d: wAlong, h, mat, face, rng, simple };
    }
    out.push(addBuilding(b, desc));
    cursor += wAlong + gapMin + rng() * (gapMax - gapMin);
  }
  return out;
}

/* ------------------------------------------------------------------------- */
/* Landmarks                                                                  */
/* ------------------------------------------------------------------------- */

function addMinaret(b, x, z) {
  const key = 'sky:plasterLight';
  // base
  addBoxBase(b, key, x, 0, z, 4.5, 13.4, 4.5);
  addBoxBase(b, 'sky:stoneTrim', x, 0, z, 5.0, 1.2, 5.0);
  // corner pilaster strips
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBoxBase(b, 'sky:stoneTrim', x + sx * 2.12, 1.2, z + sz * 2.12, 0.42, 12.2, 0.42);
    }
  }
  // decorative stone bands
  for (const by of [4.6, 8.3, 11.9]) {
    addBoxBase(b, 'sky:stoneTrim', x, by, z, 4.85, 0.34, 4.85);
  }
  // slit windows on all four sides
  for (const [dx, dz, fx, fz] of [
    [0, 2.26, 0, 1],
    [0, -2.26, 0, -1],
    [2.26, 0, 1, 0],
    [-2.26, 0, -1, 0],
  ]) {
    for (const wy of [5.6, 8.8, 11.2]) {
      if (Math.abs(dx) > 1) addBox(b, 'sky:windowDark', x + dx, wy, z + dz, 0.08, 1.5, 0.56);
      else addBox(b, 'sky:windowDark', x + dx, wy, z + dz, 0.56, 1.5, 0.08);
      // small stone arch frame
      if (Math.abs(dx) > 1) addBox(b, 'sky:stoneTrim', x + dx * 1.02, wy, z + dz, 0.12, 0.2, 0.8);
      else addBox(b, 'sky:stoneTrim', x + dx, wy, z + dz * 1.02, 0.8, 0.2, 0.12);
      void fx;
      void fz;
    }
  }
  // first balcony (muezzin balcony)
  addBoxBase(b, 'sky:stoneTrim', x, 13.4, z, 5.9, 0.45, 5.9);
  addBoxBase(b, 'sky:stoneTrim', x, 13.85, z, 5.5, 0.85, 5.5);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) addBoxBase(b, 'sky:stoneTrim', x + sx * 2.8, 13.85, z + sz * 2.8, 0.32, 1.25, 0.32);
  }
  // upper shaft
  addBoxBase(b, key, x, 14.3, z, 3.0, 6.3, 3.0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) addBoxBase(b, 'sky:stoneTrim', x + sx * 1.4, 14.3, z + sz * 1.4, 0.32, 6.3, 0.32);
  }
  for (const wy of [16.2, 18.6]) {
    addBox(b, 'sky:windowDark', x, wy, z + 1.51, 0.5, 1.2, 0.08);
    addBox(b, 'sky:windowDark', x, wy, z - 1.51, 0.5, 1.2, 0.08);
    addBox(b, 'sky:windowDark', x + 1.51, wy, z, 0.08, 1.2, 0.5);
    addBox(b, 'sky:windowDark', x - 1.51, wy, z, 0.08, 1.2, 0.5);
  }
  // second balcony
  addBoxBase(b, 'sky:stoneTrim', x, 20.1, z, 4.2, 0.32, 4.2);
  addBoxBase(b, 'sky:stoneTrim', x, 20.42, z, 3.9, 0.72, 3.9);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) addBoxBase(b, 'sky:stoneTrim', x + sx * 1.95, 20.42, z + sz * 1.95, 0.26, 1.0, 0.26);
  }
  // lantern room with arched openings
  addBoxBase(b, key, x, 20.6, z, 2.35, 2.7, 2.35);
  for (const [dx, dz] of [
    [0, 1.2],
    [0, -1.2],
    [1.2, 0],
    [-1.2, 0],
  ]) {
    if (dx === 0) {
      addBox(b, 'sky:windowDark', x + dx, 21.9, z + dz, 0.9, 1.7, 0.1);
      addBoxBase(b, 'sky:stoneTrim', x + dx, 22.78, z + dz, 1.25, 0.16, 0.22);
    } else {
      addBox(b, 'sky:windowDark', x + dx, 21.9, z + dz, 0.1, 1.7, 0.9);
      addBoxBase(b, 'sky:stoneTrim', x + dx, 22.78, z + dz, 0.22, 0.16, 1.25);
    }
  }
  addBoxBase(b, 'sky:stoneTrim', x, 23.3, z, 2.9, 0.3, 2.9);
  // teal conical cap + finial
  const g = new THREE.ConeGeometry(2.05, 2.9, 10, 1);
  g.translate(x, 23.6 + 1.45, z);
  b.add('sky:domeTeal', g);
  addCylinder(b, 'sky:metal', x, 26.45, z, 0.07, 0.07, 1.1, { radialSeg: 6 });
  addSphere(b, 'sky:metal', x, 27.1, z, 0.22, { wSeg: 10, hSeg: 7 });
  addCone(b, 'sky:metal', x, 27.25, z, 0.13, 1.0, { radialSeg: 8 });
}

function addWatchtower(b, x, z) {
  const key = 'sky:plasterDeep';
  addBoxBase(b, key, x, 0, z, 5.4, 12.0, 5.4);
  addBoxBase(b, 'sky:stoneTrim', x, 0, z, 6.0, 1.3, 6.0);
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) addBoxBase(b, 'sky:stoneTrim', x + sx * 2.55, 1.3, z + sz * 2.55, 0.48, 10.7, 0.48);
  }
  for (const by of [4.4, 8.2]) addBoxBase(b, 'sky:stoneTrim', x, by, z, 5.85, 0.32, 5.85);
  // gallery (corbelled upper room)
  addBoxBase(b, 'sky:stoneTrim', x, 12.0, z, 6.6, 0.55, 6.6);
  addBoxBase(b, key, x, 12.55, z, 5.8, 3.3, 5.8);
  // crenellations
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j < 4; j++) {
      const ux = x - 2.55 + (i * 5.1) / 3;
      const uz = z - 2.55 + (j * 5.1) / 3;
      if (i === 0 || i === 3 || j === 0 || j === 3) {
        addBoxBase(b, 'sky:stoneTrim', ux, 15.85, uz, 0.74, 0.78, 0.74);
      }
    }
  }
  addBoxBase(b, 'sky:stoneTrim', x, 15.85, z, 5.9, 0.22, 5.9);
  // arched windows facing the map (+z)
  for (const wx of [-1.5, 0, 1.5]) {
    addBox(b, 'sky:windowDark', x + wx, 14.15, z + 2.92, 0.9, 1.75, 0.08);
    addBoxBase(b, 'sky:stoneTrim', x + wx, 15.03, z + 2.94, 1.2, 0.16, 0.18);
    addBoxBase(b, 'sky:stoneTrim', x + wx, 13.18, z + 2.94, 1.16, 0.14, 0.2);
  }
  // side slit windows
  for (const s of [-1, 1]) {
    addBox(b, 'sky:windowDark', x + s * 2.92, 14.1, z - 1.2, 0.08, 1.4, 0.55);
    addBox(b, 'sky:windowDark', x + s * 2.92, 14.1, z + 1.2, 0.08, 1.4, 0.55);
  }
  // flag pole + pennant
  addCylinder(b, 'sky:metal', x + 1.7, 15.85, z - 1.7, 0.055, 0.075, 3.9, { radialSeg: 8 });
  addPlane(b, 'sky:awningRed', x + 2.35, 18.55, z - 1.7, 1.3, 0.85, { rotY: 0 });
  // small side turret
  addCylinder(b, key, x - 2.2, 10.6, z - 2.2, 1.0, 1.15, 4.6, { radialSeg: 12 });
  addCone(b, 'sky:roofTile', x - 2.2, 15.2, z - 2.2, 1.35, 1.7, { radialSeg: 12 });
}

function addMast(b, x, z) {
  // equipment shed at the base
  addBoxBase(b, 'sky:plasterDeep', x, 0, z, 4.2, 3.4, 4.2);
  addBoxBase(b, 'sky:stoneTrim', x, 0, z, 4.6, 0.8, 4.6);
  addBoxBase(b, 'sky:stoneTrim', x, 3.4, z, 4.7, 0.28, 4.7);
  addBoxBase(b, 'sky:metal', x + 0.9, 0.8, z + 2.14, 1.0, 2.0, 0.1);
  // main tapered pole
  addCylinder(b, 'sky:metal', x, 3.6, z, 0.12, 0.36, 28.8, { radialSeg: 10 });
  // cross bars + lattice hints
  const levels = [
    [8.5, 3.4],
    [12.5, 2.9],
    [16.5, 2.4],
    [20.5, 1.9],
    [24.5, 1.5],
    [28.0, 1.1],
    [30.5, 0.8],
  ];
  for (const [ly, lw] of levels) {
    addBox(b, 'sky:metal', x, ly, z, lw * 2, 0.11, 0.11);
    addBox(b, 'sky:metal', x, ly + 0.35, z, 0.11, 0.11, lw * 2);
    // X braces to next level
    const nextIdx = levels.findIndex((l) => l[0] === ly) + 1;
    if (nextIdx < levels.length) {
      const [ny, nw] = levels[nextIdx];
      const dy = ny - ly - 0.45;
      const dx = lw - nw;
      const len = Math.hypot(dx, dy);
      for (const s of [-1, 1]) {
        addBox(b, 'sky:metal', x + s * (lw + nw) * 0.25, (ly + ny) * 0.5 + 0.2, z, 0.07, len, 0.07, { rotZ: s * Math.atan2(dx, dy) });
      }
    }
  }
  // dishes
  const dish = (dy, yaw, tilt, r = 0.9) => {
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    const g = new THREE.ConeGeometry(r, r * 0.55, 14, 1, true);
    g.rotateX(Math.PI * 0.5 - tilt);
    g.rotateY(-yaw);
    g.translate(x + dx * 0.9, dy, z + dz * 0.9);
    b.add('sky:dishCream', g);
    addCylinderC(b, 'sky:metal', x + dx * 1.15, dy, z + dz * 1.15, 0.05, 0.05, 0.6, { radialSeg: 6, rotX: Math.PI / 2, rotY: -yaw });
  };
  dish(17.2, 2.6, 0.15, 0.95);
  dish(21.4, -0.7, 0.05, 0.8);
  dish(25.6, 3.6, 0.2, 0.7);
  // top antenna cluster + red aviation light
  addCylinder(b, 'sky:metal', x, 32.4, z, 0.05, 0.05, 2.4, { radialSeg: 6 });
  addBox(b, 'sky:metal', x, 33.6, z, 1.8, 0.07, 0.07);
  addBox(b, 'sky:metal', x, 34.2, z, 0.07, 0.07, 1.8);
  addSphere(b, 'sky:aviationRed', x, 35.0, z, 0.2, { wSeg: 8, hSeg: 6 });
  addSphere(b, 'sky:aviationRed', x, 30.55, z, 0.11, { wSeg: 6, hSeg: 5 });
}

/* ------------------------------------------------------------------------- */
/* Interior roofscape                                                         */
/* ------------------------------------------------------------------------- */

/**
 * Solid blocks fully enclosed by the walkable union (between mid / long / A /
 * B / tunnels) are invisible from ground level, but an elevated camera (e.g. a
 * menu fly-by or debug view) would otherwise see bare paving inside the walls.
 * Fill them with flat mud roofs and a dense cluster of rooftop buildings,
 * tanks, palms and domes so the map reads as a packed medina from any angle.
 * Everything sits at y >= 4.9, below / behind the 4.75-6.9 m walls, and has no
 * colliders (unreachable).
 */
function interiorComponents(floorSet) {
  const isW = (x, z) => floorSet.has(`${x},${z}`);
  const BX0 = -36;
  const BX1 = 34;
  const BZ0 = -36;
  const BZ1 = 36;
  const seen = new Set();
  const comps = [];
  for (let x = BX0; x <= BX1; x++) {
    for (let z = BZ0; z <= BZ1; z++) {
      if (isW(x, z)) continue;
      const k = `${x},${z}`;
      if (seen.has(k)) continue;
      const q = [[x, z]];
      seen.add(k);
      const cells = [];
      let touches = false;
      while (q.length) {
        const [cx, cz] = q.pop();
        cells.push([cx, cz]);
        if (cx === BX0 || cx === BX1 || cz === BZ0 || cz === BZ1) touches = true;
        for (const [dx, dz] of [
          [1, 0],
          [-1, 0],
          [0, 1],
          [0, -1],
        ]) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (nx < BX0 || nx > BX1 || nz < BZ0 || nz > BZ1) continue;
          if (isW(nx, nz)) continue;
          const nk = `${nx},${nz}`;
          if (seen.has(nk)) continue;
          seen.add(nk);
          q.push([nx, nz]);
        }
      }
      if (!touches) comps.push({ cells, set: new Set(cells.map(([a, b]) => `${a},${b}`)) });
    }
  }
  comps.sort((a, b) => b.cells.length - a.cells.length);
  return comps;
}

function addRoofSlab(b, comp) {
  const Y0 = 4.5;
  const Y1 = 4.9;
  const byZ = new Map();
  for (const [x, z] of comp.cells) {
    if (!byZ.has(z)) byZ.set(z, []);
    byZ.get(z).push(x);
  }
  for (const [z, xs] of byZ) {
    xs.sort((a, bb) => a - bb);
    let s = xs[0];
    let p = xs[0];
    for (let i = 1; i <= xs.length; i++) {
      const cur = xs[i];
      if (cur === p + 1) {
        p = cur;
        continue;
      }
      addBoxBase(b, 'sky:mudBrick', (s + p) / 2, Y0, z, p - s + 1, Y1 - Y0, 1);
      s = cur;
      p = cur;
    }
  }
}

function pickRoofSpots(comp, count, rng, minR = 2.2, minSpacing = 4.5) {
  const xs = comp.cells.map((c) => c[0]);
  const zs = comp.cells.map((c) => c[1]);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minZ = Math.min(...zs);
  const maxZ = Math.max(...zs);
  const r = Math.ceil(minR);
  const clear = (x, z) => {
    for (let dx = -r; dx <= r; dx++) for (let dz = -r; dz <= r; dz++) if (!comp.set.has(`${x + dx},${z + dz}`)) return false;
    return true;
  };
  const cand = [];
  for (let x = minX + 1; x <= maxX - 1; x++) {
    for (let z = minZ + 1; z <= maxZ - 1; z++) if (clear(x, z)) cand.push([x, z]);
  }
  if (!cand.length) return [];
  const chosen = [cand[Math.floor(rng() * cand.length)]];
  while (chosen.length < count) {
    let best = null;
    let bestD = -1;
    for (const c of cand) {
      let d = Infinity;
      for (const ch of chosen) d = Math.min(d, Math.hypot(c[0] - ch[0], c[1] - ch[1]));
      if (d > bestD) {
        bestD = d;
        best = c;
      }
    }
    if (!best || bestD < minSpacing) break;
    chosen.push(best);
  }
  return chosen;
}

function addRoofHouse(b, x, z, rng) {
  const w = 3.5 + rng() * 1.7;
  const d = 2.7 + rng() * 1.1;
  const hw = 2.1 + rng() * 0.7;
  const mat = WALL_MATS[Math.floor(rng() * 4)];
  addBoxBase(b, `sky:${mat}`, x, 4.9, z, w, hw, d);
  addBoxBase(b, 'sky:stoneTrim', x, 4.9, z, w + 0.16, 0.45, d + 0.16);
  for (const s of [-1, 1]) {
    for (const ux of [-w * 0.25, w * 0.25]) {
      addBox(b, 'sky:windowDark', x + ux, 4.9 + hw * 0.58, z + s * (d / 2 + 0.02), 0.64, 0.92, 0.08);
      addBox(b, 'sky:stoneTrim', x + ux, 4.9 + hw * 0.58 + 0.54, z + s * (d / 2 + 0.04), 0.84, 0.13, 0.12);
      addBox(b, 'sky:stoneTrim', x + ux, 4.9 + hw * 0.58 - 0.56, z + s * (d / 2 + 0.04), 0.88, 0.12, 0.15);
    }
  }
  addHipRoof(b, x, 4.9 + hw, z, w, d, 1.35 + rng() * 0.5);
}

function addRoofHut(b, x, z, rng) {
  const mat = rng() < 0.5 ? 'plasterWarm' : 'plasterDeep';
  addBoxBase(b, `sky:${mat}`, x, 4.9, z, 2.2, 2.15, 2.2);
  addBoxBase(b, 'sky:stoneTrim', x, 7.05, z, 2.45, 0.16, 2.45);
  addBoxBase(b, 'sky:woodDark', x, 4.9, z + 1.08, 0.75, 1.55, 0.08);
  addBox(b, 'sky:lanternGlow', x + 0.82, 6.4, z + 1.12, 0.16, 0.2, 0.1);
}

/** Build the enclosed interior roofscape. Returns stats. */
export function buildInteriorRoofs(b, layout) {
  const rng = mulberry32(77001);
  const comps = interiorComponents(layout.floorSet);
  const plans = [
    ['house', 'tank', 'dome', 'palm', 'hut', 'tank', 'house', 'palm', 'tank', 'dish', 'hut', 'palm', 'tank', 'palm', 'hut'],
    ['tank', 'house', 'palm', 'hut', 'tank', 'dish'],
    ['house', 'tank', 'palm', 'hut', 'tank'],
    ['tank', 'palm'],
  ];
  let items = 0;
  comps.forEach((comp, ci) => {
    addRoofSlab(b, comp);
    const plan = plans[Math.min(ci, plans.length - 1)];
    const spots = pickRoofSpots(comp, plan.length, rng, 2.2, ci === 0 ? 3.9 : 4.4);
    spots.forEach(([x, z], i) => {
      const type = plan[i % plan.length];
      items++;
      switch (type) {
        case 'house':
          addRoofHouse(b, x, z, rng);
          break;
        case 'tank':
          addWaterTank(b, x, 4.9, z, 0.7 + rng() * 0.28, 1.35 + rng() * 0.45);
          break;
        case 'hut':
          addRoofHut(b, x, z, rng);
          break;
        case 'palm':
          addPalmTree(b, x, z, { baseY: 4.9, trunkH: 3.4 + rng() * 1.5, scale: 1.7 + rng() * 0.3, rng, lean: (rng() - 0.5) * 0.12 });
          break;
        case 'dome':
          addDome(b, x, 4.9, z, 3.3, 3.3, rng() < 0.6 ? 'domeTeal' : 'domeSand', rng);
          break;
        case 'dish':
          addRooftopDish(b, x, 4.9, z, rng() * 6.28);
          break;
        default:
          break;
      }
    });
  });
  return { components: comps.length, items };
}

/* ------------------------------------------------------------------------- */
/* Public                                                                     */
/* ------------------------------------------------------------------------- */

export function buildSkyline(b) {
  const rng = mulberry32(20240117);
  const all = [];

  // ---- first row: directly behind the perimeter walls ----
  const north = scatterBand(b, {
    axis: 'x',
    from: -34,
    to: 35,
    front: -38.2,
    depthDir: -1,
    rng,
    minH: 8.2,
    maxH: 13.8,
    reserved: [{ a: -17.8, b: -9.2 }],
  });
  const south = scatterBand(b, {
    axis: 'x',
    from: -34,
    to: 35,
    front: 38.2,
    depthDir: 1,
    rng,
    minH: 7.6,
    maxH: 12.6,
  });
  const west = scatterBand(b, {
    axis: 'z',
    from: -34,
    to: 34,
    front: -38.2,
    depthDir: -1,
    rng,
    minH: 8.0,
    maxH: 14.2,
  });
  const east = scatterBand(b, {
    axis: 'z',
    from: -34,
    to: 34,
    front: 36.2,
    depthDir: 1,
    rng,
    minH: 7.8,
    maxH: 13.6,
    reserved: [
      { a: -21.5, b: -13.5 },
      { a: 21.8, b: 28.2 },
    ],
  });
  all.push(...north, ...south, ...west, ...east);

  // ---- corner blocks ----
  addBuilding(b, { x: -42.6, z: -42.6, w: 9.2, d: 9.2, h: 13.0, mat: 'plasterWarm', face: [1, 1], rng, roof: 'hip' });
  addBuilding(b, { x: 41.4, z: -42.6, w: 8.4, d: 9.0, h: 12.0, mat: 'plasterDeep', face: [-1, 1], rng, roof: 'flat' });
  addBuilding(b, { x: -42.6, z: 42.6, w: 9.0, d: 9.0, h: 11.0, mat: 'mudBrick', face: [1, -1], rng, roof: 'flat' });
  addBuilding(b, { x: 41.4, z: 42.4, w: 8.6, d: 8.8, h: 13.2, mat: 'plasterLight', face: [-1, -1], rng, roof: 'hip' });

  // ---- second, hazier row ----
  scatterBand(b, { axis: 'x', from: -34, to: 36, front: -49.6, depthDir: -1, rng, minH: 10.0, maxH: 16.5, simple: true });
  scatterBand(b, { axis: 'x', from: -34, to: 36, front: 49.6, depthDir: 1, rng, minH: 9.5, maxH: 15.0, simple: true });
  scatterBand(b, { axis: 'z', from: -32, to: 32, front: -49.2, depthDir: -1, rng, minH: 10.0, maxH: 16.0, simple: true });
  scatterBand(b, { axis: 'z', from: -32, to: 32, front: 47.4, depthDir: 1, rng, minH: 9.5, maxH: 15.5, simple: true });

  // ---- landmarks ----
  addMinaret(b, 41.6, -17.5);
  addWatchtower(b, -13.5, -43.4);
  addMast(b, 40.2, 25.0);

  // ---- skylines signs: "HÔTEL" on a north building, "SOUK" on an east building ----
  {
    // pick a tall north-band building near x ~ 3
    let best = null;
    for (const bd of north) {
      if (Math.abs(bd.x - 3) < 6 && bd.h >= 10) {
        if (!best || Math.abs(bd.x - 3) < Math.abs(best.x - 3)) best = bd;
      }
    }
    if (best) {
      const py = Math.min(best.h - 2.4, 9.4);
      const pz = best.z + best.d / 2 + 0.1;
      addBox(b, 'sky:wood', best.x, py, pz - 0.06, 4.3, 2.25, 0.14);
      addPlane(b, 'flat:sign_hotel', best.x, py, pz + 0.03, 4.0, 2.0, { rotY: 0 });
    }
    let bestE = null;
    for (const bd of east) {
      if (Math.abs(bd.z - 31.5) < 6 && bd.h >= 9) {
        if (!bestE || Math.abs(bd.z - 31.5) < Math.abs(bestE.z - 31.5)) bestE = bd;
      }
    }
    if (bestE) {
      const py = Math.min(bestE.h - 2.2, 8.8);
      const px = bestE.x - bestE.w / 2 - 0.1;
      addBox(b, 'sky:wood', px + 0.06, py, bestE.z, 0.14, 2.15, 4.1);
      addPlane(b, 'flat:sign_souk', px - 0.03, py, bestE.z, 3.8, 1.9, { rotY: -Math.PI / 2 });
    }
  }

  // ---- palms poking above the rooftops / behind walls ----
  const palmSpots = [
    { x: -39.6, z: 11.0, baseY: 0.0, trunkH: 7.4, scale: 2.1 },
    { x: -17.0, z: 40.6, baseY: 0.0, trunkH: 7.8, scale: 2.2 },
    { x: 39.4, z: 34.8, baseY: 0.0, trunkH: 8.4, scale: 2.3 },
    { x: 22.0, z: -40.6, baseY: 0.0, trunkH: 8.0, scale: 2.2 },
    { x: 37.6, z: 4.5, baseY: 0.0, trunkH: 7.0, scale: 2.0 },
    { x: -7.5, z: -45.2, baseY: 0.0, trunkH: 9.2, scale: 2.3 },
  ];
  for (const s of palmSpots) {
    addPalmTree(b, s.x, s.z, { baseY: s.baseY, trunkH: s.trunkH, scale: s.scale, rng, lean: (rng() - 0.5) * 0.08 });
  }

  // ---- a few low hazy roofs / sheds behind the corners for depth ----
  for (const [cx, cz, ch] of [
    [-52, -20, 9],
    [-52, 16, 10],
    [50, -30, 10],
    [50, 34, 9],
    [-24, -56, 12],
    [16, -56, 13],
    [-22, 56, 11],
    [18, 56, 12],
  ]) {
    addBuilding(b, {
      x: cx,
      z: cz,
      w: 8.5,
      d: 7.5,
      h: ch,
      mat: 'plasterWarm',
      face: cz < 0 ? [0, 1] : [0, -1],
      rng,
      simple: true,
      roof: rng() > 0.5 ? 'flat' : 'hip',
    });
  }
  return all;
}
