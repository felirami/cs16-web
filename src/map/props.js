/**
 * de_dust2 — floors, bombsite markers and all street-level props:
 * wooden crates (plain / stencilled A / B), oil drums, three dusty cars,
 * the blue long container (with corner posts, doors and lock rods), potted
 * palms and the T-spawn market stall.
 */
import * as THREE from 'three';
import {
  addBox,
  addBoxBase,
  addCylinder,
  addCylinderC,
  addSphere,
  addPlane,
} from './geo.js';
import { BOMBSITES } from './plan.js';


function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ------------------------------------------------------------------------- */
/* Floors, bombsite paving & painted decals                                   */
/* ------------------------------------------------------------------------- */

const TUNNEL_FLOOR_RECTS = [
  { minX: -24.5, maxX: -8.5, minZ: 27.5, maxZ: 36.5 },
  { minX: -24.5, maxX: -15.5, minZ: 15.5, maxZ: 27.5 },
  { minX: -36.5, maxX: -24.5, minZ: 9.5, maxZ: 16.5 },
  { minX: -24.5, maxX: -15.5, minZ: 9.5, maxZ: 15.5 },
  { minX: -36.5, maxX: -27.5, minZ: -7.5, maxZ: 9.5 },
  { minX: -22.5, maxX: -5.5, minZ: 1.5, maxZ: 8.5 },
  { minX: -22.5, maxX: -15.5, minZ: -7.5, maxZ: 1.5 },
];

export function buildFloors(b, layout) {
  // huge sand-paved ground plane (covers walkable union, wall bases and skyline)
  addPlane(b, 'flat:paving', -1, 0, 0, 200, 200, { rotX: -Math.PI / 2 });

  // bombsite paving overlays + painted spray decals
  for (const key of ['A', 'B']) {
    const site = BOMBSITES[key];
    // footprint of the rect (cells are 1 m centred on integers)
    const x0 = site.minX - 0.5;
    const x1 = site.maxX + 0.5;
    const z0 = site.minZ - 0.5;
    const z1 = site.maxZ + 0.5;
    const cx = (x0 + x1) / 2;
    const cz = (z0 + z1) / 2;
    const w = x1 - x0;
    const d = z1 - z0;
    addPlane(b, 'flat:sitePaving', cx, 0.02, cz, w, d, { rotX: -Math.PI / 2 });
    addPlane(b, `flat:decal${key}`, cx, 0.035, cz, w, d, { rotX: -Math.PI / 2 });
  }

  // dark worn stone floors inside the tunnels
  for (const r of TUNNEL_FLOOR_RECTS) {
    addPlane(
      b,
      'flat:tunnelFloor',
      (r.minX + r.maxX) / 2,
      0.022,
      (r.minZ + r.maxZ) / 2,
      r.maxX - r.minX,
      r.maxZ - r.minZ,
      { rotX: -Math.PI / 2 }
    );
  }
}

/* ------------------------------------------------------------------------- */
/* Crates & barrels                                                           */
/* ------------------------------------------------------------------------- */

const CRATE_MAT = { plain: 'cratePlain', A: 'crateA', B: 'crateB' };

function addCrate(b, x, z, size, variant = 'plain', baseY = 0) {
  addBoxBase(b, CRATE_MAT[variant] || 'cratePlain', x, baseY, z, size, size, size);
  // thin rope / plank detail: metal corner brackets at the base corners
  const h = size;
  const half = size / 2;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBoxBase(b, 'metal', x + sx * (half - 0.05), baseY + 0.02, z + sz * (half - 0.05), 0.13, 0.16, 0.13);
    }
  }
  void h;
}

function addCrateStack(b, p) {
  const { x, z, size, top, baseVariant, topVariant, topOffset } = p;
  addCrate(b, x, z, size, baseVariant, 0);
  const [dx, dz] = topOffset || [0.06, -0.04];
  addCrate(b, x + dx, z + dz, top, topVariant, size);
}

function addBarrel(b, p) {
  const mat = p.variant === 'olive' ? 'drumOlive' : p.variant === 'blue' ? 'drumBlue' : 'drumRust';
  const r = 0.36;
  // open-ended side so the lid can be a separate metal cap
  addCylinder(b, mat, p.x, 0, p.z, r, r, 0.95, { radialSeg: 16, open: true });
  // top rim / lid
  addCylinder(b, 'metal', p.x, 0.935, p.z, r + 0.012, r + 0.012, 0.045, { radialSeg: 16 });
  addCylinder(b, mat, p.x, 0.955, p.z, r - 0.035, r - 0.035, 0.035, { radialSeg: 16 });
  // bung caps
  addCylinder(b, 'metal', p.x + 0.17, 0.985, p.z - 0.1, 0.05, 0.05, 0.03, { radialSeg: 8 });
  addCylinder(b, 'metal', p.x - 0.15, 0.985, p.z + 0.14, 0.032, 0.032, 0.025, { radialSeg: 8 });
  // bottom foot ring
  addCylinder(b, 'metal', p.x, 0, p.z, r + 0.012, r + 0.012, 0.06, { radialSeg: 16 });
}

/* ------------------------------------------------------------------------- */
/* Cars                                                                       */
/* ------------------------------------------------------------------------- */

const CAR_COLORS = { cream: 'carCream', teal: 'carTeal', rust: 'carRust' };

function addCar(b, p) {
  const { x, z, along, color = 'cream', roofCrate = false } = p;
  const body = CAR_COLORS[color] || 'carCream';
  const alongZ = along === 'z';
  // local (l = along length, w = across width) → world
  const P = (l, w) => (alongZ ? { x: x + w, z: z + l } : { x: x + l, z: z + w });
  const part = (key, l, baseY, len, h, wid, wOff = 0, opts = {}) => {
    const c = P(l, wOff);
    if (alongZ) addBoxBase(b, key, c.x, baseY, c.z, wid, h, len, opts);
    else addBoxBase(b, key, c.x, baseY, c.z, len, h, wid, opts);
  };

  // chassis / lower body
  part(body, 0, 0.36, 4.04, 0.58, 1.76);
  // hood & trunk
  part(body, -1.42, 0.94, 1.15, 0.13, 1.66);
  part(body, 1.52, 0.94, 0.95, 0.13, 1.66);
  // cabin + roof
  part(body, 0.16, 0.94, 2.02, 0.56, 1.56);
  part(body, 0.16, 1.5, 1.74, 0.07, 1.44);
  // side glass band (slightly proud of cabin) + pillars
  part('carGlass', 0.16, 1.06, 1.64, 0.38, 1.585);
  part(body, 0.16, 1.06, 0.11, 0.39, 1.6);
  part(body, -0.52, 1.06, 0.13, 0.39, 1.6);
  part(body, 0.9, 1.06, 0.13, 0.39, 1.6);
  // windshield + rear glass
  part('carGlass', -0.86, 1.08, 0.07, 0.36, 1.4);
  part('carGlass', 1.19, 1.08, 0.07, 0.36, 1.4);
  // bumpers, grille
  part('metal', -2.04, 0.42, 0.18, 0.22, 1.84);
  part('metal', 2.04, 0.42, 0.18, 0.22, 1.84);
  part('metal', -2.035, 0.68, 0.07, 0.16, 0.74);
  part('metal', 2.035, 0.68, 0.07, 0.14, 0.72);
  // headlights / taillights
  for (const s of [-1, 1]) {
    part('headlight', -2.025, 0.78, 0.07, 0.17, 0.34, s * 0.58);
    part('taillight', 2.025, 0.78, 0.07, 0.15, 0.32, s * 0.58);
  }
  // wheels + hubcaps
  for (const sl of [-1.3, 1.32]) {
    for (const sw of [-0.83, 0.83]) {
      const c = P(sl, sw);
      if (alongZ) {
        addCylinderC(b, 'tire', c.x, 0.34, c.z, 0.34, 0.34, 0.25, { radialSeg: 16, rotZ: Math.PI / 2 });
        addCylinderC(b, 'metal', c.x, 0.34, c.z, 0.17, 0.17, 0.27, { radialSeg: 10, rotZ: Math.PI / 2 });
      } else {
        addCylinderC(b, 'tire', c.x, 0.34, c.z, 0.34, 0.34, 0.25, { radialSeg: 16, rotX: Math.PI / 2 });
        addCylinderC(b, 'metal', c.x, 0.34, c.z, 0.17, 0.17, 0.27, { radialSeg: 10, rotX: Math.PI / 2 });
      }
    }
  }
  // side mirrors
  for (const s of [-1, 1]) {
    const c = P(-0.72, s * 0.92);
    addBox(b, 'metal', c.x, 1.12, c.z, alongZ ? 0.14 : 0.07, 0.1, alongZ ? 0.07 : 0.14);
  }
  // roof rack with a crate (outside long pickup)
  if (roofCrate) {
    // rack rails
    for (const s of [-0.62, 0.62]) {
      part('metal', 0.16, 1.57, 1.7, 0.05, 0.06, s);
    }
    const c = P(0.16, 0);
    if (alongZ) addBoxBase(b, 'cratePlain', c.x, 1.62, c.z, 0.86, 0.74, 0.9);
    else addBoxBase(b, 'cratePlain', c.x, 1.62, c.z, 0.9, 0.74, 0.86);
    // tie-down straps
    for (const s of [-0.24, 0.24]) {
      const sc = P(0.16 + s, 0);
      if (alongZ) addBoxBase(b, 'metal', sc.x, 1.62, sc.z, 0.92, 0.78, 0.06);
      else addBoxBase(b, 'metal', sc.x, 1.62, sc.z, 0.06, 0.78, 0.92);
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Blue shipping container                                                    */
/* ------------------------------------------------------------------------- */

function addContainer(b, p) {
  const { x, z, w, d, h } = p;
  const baseY = 0.1;
  // main corrugated body
  addBoxBase(b, 'containerBlue', x, baseY, z, w, h - baseY - 0.06, d);
  // corner posts
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBoxBase(b, 'metal', x + sx * (w / 2 - 0.07), 0, z + sz * (d / 2 - 0.07), 0.16, h, 0.16);
    }
  }
  // top & bottom side rails
  for (const sx of [-1, 1]) {
    addBoxBase(b, 'metal', x + sx * (w / 2 - 0.065), 0, z, 0.13, 0.14, d + 0.02);
    addBoxBase(b, 'metal', x + sx * (w / 2 - 0.065), h - 0.14, z, 0.13, 0.14, d + 0.02);
  }
  for (const sz of [-1, 1]) {
    addBoxBase(b, 'metal', x, 0, z + sz * (d / 2 - 0.065), w + 0.02, 0.14, 0.13);
    addBoxBase(b, 'metal', x, h - 0.14, z + sz * (d / 2 - 0.065), w + 0.02, 0.14, 0.13);
  }
  // doors on the south end (+Z)
  const dz = z + d / 2 + 0.025;
  for (const sx of [-1, 1]) {
    addBoxBase(b, 'containerBlue', x + sx * (w / 4 - 0.015), 0.18, dz, w / 2 - 0.06, h - 0.38, 0.06);
    // door frame
    addBoxBase(b, 'metal', x + sx * (w / 2 - 0.05), 0.14, dz + 0.01, 0.1, h - 0.3, 0.08);
    addBoxBase(b, 'metal', x + sx * 0.045, 0.14, dz + 0.01, 0.09, h - 0.3, 0.08);
    // lock rods
    for (const k of [0.34, 0.78]) {
      addCylinder(b, 'metal', x + sx * (w / 4 - 0.02) + sx * (k - 0.5) * (w / 2), 0.2, dz + 0.07, 0.024, 0.024, h - 0.42, { radialSeg: 6 });
      addBox(b, 'metal', x + sx * (w / 4 - 0.02) + sx * (k - 0.5) * (w / 2), 1.25, dz + 0.07, 0.09, 0.07, 0.07);
    }
    // hinges
    for (const hy of [0.55, 1.4, 2.25]) {
      addBox(b, 'metal', x + sx * (w / 2 - 0.075), hy, dz + 0.045, 0.1, 0.16, 0.07);
    }
  }
  // top corner castings
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      addBoxBase(b, 'metal', x + sx * (w / 2 - 0.08), h - 0.04, z + sz * (d / 2 - 0.08), 0.2, 0.1, 0.2);
    }
  }
  // painted "A" site marker on the door end (visible when entering long)
  addPlane(b, 'flat:paint_a', x, 1.68, dz + 0.115, 1.55, 1.55, { rotY: 0 });
  // little stone/wood blocks under the corners on the -Z end
  for (const sx of [-1, 1]) {
    addBoxBase(b, 'woodDark', x + sx * (w / 2 - 0.2), 0, z - d / 2 + 0.04, 0.3, 0.1, 0.12);
  }
}

/* ------------------------------------------------------------------------- */
/* Palms, planters                                                            */
/* ------------------------------------------------------------------------- */

/**
 * A single frond: alpha-tested plane, base at (x, y, z), extending outwards in
 * the horizontal direction `yaw` and drooping by `droop` radians.
 */
function addFrond(b, x, y, z, yaw, droop, length, width) {
  const g = new THREE.PlaneGeometry(length, width, 1, 1);
  g.rotateX(-Math.PI / 2); // lie flat: length along +X, normal +Y
  g.translate(length / 2, 0, 0); // base at origin, tip at +X
  g.rotateZ(-droop); // tip droops downward
  g.rotateY(yaw); // fan around the trunk
  g.translate(x, y, z);
  b.add('ns:palmLeaf', g);
}

/** Crown of palm fronds around (x,y,z). */
export function addPalmCrown(b, x, y, z, { scale = 1, rng = Math.random, fronds = 9 } = {}) {
  for (let i = 0; i < fronds; i++) {
    const yaw = (i / fronds) * Math.PI * 2 + (rng() - 0.5) * 0.35;
    const droop = 0.38 + rng() * 0.42;
    const len = (1.45 + rng() * 0.35) * scale;
    const wid = (0.58 + rng() * 0.12) * scale;
    addFrond(b, x, y + (rng() - 0.5) * 0.08 * scale, z, yaw, droop, len, wid);
  }
  // upper, shorter, more upright fronds
  for (let i = 0; i < 5; i++) {
    const yaw = (i / 5) * Math.PI * 2 + 0.6 + (rng() - 0.5) * 0.4;
    const droop = 0.95 + rng() * 0.3;
    addFrond(b, x, y + 0.1 * scale, z, yaw, droop, (1.0 + rng() * 0.25) * scale, (0.46 + rng() * 0.1) * scale);
  }
}

/** Full palm tree (used for potted palms and skyline palms). */
export function addPalmTree(b, x, z, { baseY = 0, trunkH = 4.5, scale = 1.8, rng = Math.random, lean = 0 } = {}) {
  // trunk: tapered stacked segments with a gentle lean
  const segs = 5;
  for (let i = 0; i < segs; i++) {
    const t0 = i / segs;
    const t1 = (i + 1) / segs;
    const r0 = (0.16 - t0 * 0.06) * scale;
    const r1 = (0.16 - t1 * 0.06) * scale;
    const cx = x + lean * t0 * trunkH;
    const cx1 = x + lean * t1 * trunkH;
    const cz = z;
    addCylinder(b, 'trunk', (cx + cx1) / 2, baseY + t0 * trunkH, cz, r1, r0, trunkH / segs + 0.02, { radialSeg: 8 });
  }
  addPalmCrown(b, x + lean * trunkH, baseY + trunkH, z, { scale, rng });
  // a couple of dry hanging fronds near the crown
  void 0;
}

function addPlanter(b, p) {
  const { x, z, variant = 0 } = p;
  // terracotta pot with rim and soil
  addCylinder(b, 'terracotta', x, 0, z, 0.36, 0.46, 0.6, { radialSeg: 14 });
  addCylinder(b, 'terracotta', x, 0.56, z, 0.42, 0.42, 0.12, { radialSeg: 14 });
  addCylinder(b, 'soil', x, 0.66, z, 0.33, 0.33, 0.05, { radialSeg: 12 });
  const rng = mulberry32(7000 + variant * 37 + Math.round(x * 11 + z * 17));
  // short trunk
  addCylinder(b, 'trunk', x, 0.68, z, 0.075, 0.1, 1.15, { radialSeg: 8 });
  addPalmCrown(b, x, 1.86, z, { scale: 0.82, rng, fronds: 8 });
}

/* ------------------------------------------------------------------------- */
/* Market stall (T spawn)                                                     */
/* ------------------------------------------------------------------------- */

function addStall(b, p) {
  const { x, z, w, d } = p;
  const x0 = x - w / 2;
  const x1 = x + w / 2;
  const z0 = z - d / 2;
  const z1 = z + d / 2;
  // legs
  for (const lx of [x0 + 0.12, x1 - 0.12]) {
    for (const lz of [z0 + 0.1, z1 - 0.1]) {
      addBoxBase(b, 'woodDark', lx, 0, lz, 0.09, 0.9, 0.09);
    }
  }
  // table top + striped cloth + front valance
  addBoxBase(b, 'wood', x, 0.9, z, w, 0.08, d);
  addBoxBase(b, 'awningRed', x, 0.98, z, w + 0.04, 0.035, d + 0.04);
  addBox(b, 'awningRed', x, 0.84, z0 - 0.015, w + 0.04, 0.28, 0.03);
  // cross braces
  addBoxBase(b, 'woodDark', x, 0.28, z0 + 0.12, w - 0.2, 0.07, 0.06);
  addBoxBase(b, 'woodDark', x, 0.28, z1 - 0.12, w - 0.2, 0.07, 0.06);

  // produce trays + fruit + spice bowls
  const trayZ = z - 0.12;
  const tray = (tx, mat) => {
    addBoxBase(b, 'wood', tx, 1.015, trayZ, 0.68, 0.12, 0.48);
    addBoxBase(b, mat, tx, 1.08, trayZ, 0.6, 0.07, 0.4);
  };
  tray(x - 0.82, 'fruitOrange');
  tray(x + 0.12, 'fruitGreen');
  // fruit domes: small spheres on the trays
  const rng = mulberry32(9001);
  for (let i = 0; i < 7; i++) {
    addSphere(b, 'fruitOrange', x - 0.82 + (rng() - 0.5) * 0.46, 1.19 + rng() * 0.03, trayZ + (rng() - 0.5) * 0.28, 0.085, { wSeg: 7, hSeg: 5 });
  }
  for (let i = 0; i < 7; i++) {
    addSphere(b, 'fruitGreen', x + 0.12 + (rng() - 0.5) * 0.46, 1.19 + rng() * 0.03, trayZ + (rng() - 0.5) * 0.28, 0.078, { wSeg: 7, hSeg: 5 });
  }
  // spice bowls on the right
  addCylinder(b, 'terracotta', x + 0.86, 1.015, trayZ + 0.06, 0.17, 0.13, 0.13, { radialSeg: 12 });
  addCylinder(b, 'spiceRed', x + 0.86, 1.11, trayZ + 0.06, 0.145, 0.145, 0.06, { radialSeg: 12 });
  addCylinder(b, 'terracotta', x + 0.86, 1.015, trayZ - 0.26, 0.14, 0.11, 0.11, { radialSeg: 12 });
  addCylinder(b, 'spiceYellow', x + 0.86, 1.1, trayZ - 0.26, 0.12, 0.12, 0.055, { radialSeg: 12 });
  // hanging lantern off the front pole
  addBox(b, 'metal', x + 1.18, 2.42, z0 + 0.14, 0.04, 0.04, 0.34);
  addBox(b, 'metal', x + 1.18, 2.24, z0 + 0.3, 0.03, 0.34, 0.03);
  addBox(b, 'metal', x + 1.18, 2.05, z0 + 0.3, 0.2, 0.05, 0.2);
  addBox(b, 'lanternGlow', x + 1.18, 1.9, z0 + 0.3, 0.14, 0.24, 0.14);
  addBox(b, 'metal', x + 1.18, 1.77, z0 + 0.3, 0.17, 0.04, 0.17);
}

/* ------------------------------------------------------------------------- */
/* Public: build all props                                                    */
/* ------------------------------------------------------------------------- */

export function buildProps(b, layout) {
  for (const p of layout.props) {
    switch (p.type) {
      case 'crate':
        addCrate(b, p.x, p.z, p.size, p.variant, 0);
        break;
      case 'crateStack':
        addCrateStack(b, p);
        break;
      case 'barrel':
        addBarrel(b, p);
        break;
      case 'car':
        addCar(b, p);
        break;
      case 'container':
        addContainer(b, p);
        break;
      case 'planter':
        addPlanter(b, p);
        break;
      case 'stall':
        addStall(b, p);
        break;
      default:
        throw new Error(`props: unknown prop type '${p.type}'`);
    }
  }
}

export { TUNNEL_FLOOR_RECTS };
