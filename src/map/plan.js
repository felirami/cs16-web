/**
 * de_dust2 — pure layout data & collision plan (no THREE / DOM dependency).
 *
 * Coordinates: 1 unit = 1 metre, Y up. +X is east, +Z is south (camera at yaw 0 looks -Z).
 * T spawn is at +Z (south), CT spawn at -Z (north).
 * Walkable cells are 1x1 m squares centred on integer (x, z) with footprint
 * [x-0.5, x+0.5] x [z-0.5, z+0.5].
 *
 * This module is the single source of truth for:
 *   - floor rectangles (walkable union)
 *   - boundary wall runs / chunks (visual + colliders)
 *   - door chokepoint partitions + leaves + lintels
 *   - arch portals, tunnel roofs/ribs
 *   - props (crates, barrels, cars, container, planters, stall) + colliders
 *   - spawns, buy zones, bombsites, callouts
 *
 * It is imported by src/map.js (visual build) and by src/map/_verify.mjs (checks).
 */

export const MAP_NAME = 'de_dust2';

/* ------------------------------------------------------------------------- */
/* Floor plan — exact rectangles from INTERFACES.md section 1                 */
/* ------------------------------------------------------------------------- */

export const FLOOR_RECTS = [
  { id: 't_spawn', minX: -8, maxX: 8, minZ: 28, maxZ: 36 }, // T spawn
  { id: 'ct_spawn', minX: -8, maxX: 8, minZ: -36, maxZ: -28 }, // CT spawn
  { id: 'mid', minX: -5, maxX: 5, minZ: -28, maxZ: 28 }, // Mid
  { id: 'catwalk', minX: 5, maxX: 16, minZ: -12, maxZ: -6 }, // Catwalk / short
  { id: 'a_site', minX: 12, maxX: 34, minZ: -28, maxZ: -8 }, // A site
  { id: 'long_a', minX: 26, maxX: 34, minZ: -8, maxZ: 28 }, // Long A
  { id: 'outside_long', minX: 8, maxX: 34, minZ: 28, maxZ: 36 }, // Outside long
  { id: 'ct_a', minX: 8, maxX: 20, minZ: -35, maxZ: -28 }, // CT -> A corridor
  { id: 'ct_b', minX: -34, maxX: -8, minZ: -35, maxZ: -28 }, // CT -> B corridor
  { id: 'b_site', minX: -36, maxX: -14, minZ: -28, maxZ: -8 }, // B site
  { id: 'upper_1', minX: -24, maxX: -8, minZ: 28, maxZ: 36 }, // Upper tunnels (T spawn -> west)
  { id: 'upper_2', minX: -24, maxX: -16, minZ: 16, maxZ: 28 },
  { id: 'upper_3', minX: -36, maxX: -16, minZ: 10, maxZ: 16 },
  { id: 'upper_4', minX: -36, maxX: -28, minZ: -8, maxZ: 10 }, // exits into B site from south
  { id: 'lower_1', minX: -22, maxX: -5, minZ: 2, maxZ: 8 }, // Lower tunnels (mid -> west)
  { id: 'lower_2', minX: -22, maxX: -16, minZ: -8, maxZ: 2 }, // exits into B site from south
];

/* ------------------------------------------------------------------------- */
/* Continuous footprints of regions (derived from cell rects, ±0.5)           */
/* ------------------------------------------------------------------------- */

const R = (minX, maxX, minZ, maxZ) => ({ minX, maxX, minZ, maxZ });

export const REGION_RECTS = {
  tSpawn: R(-8.5, 8.5, 27.5, 36.5),
  ctSpawn: R(-8.5, 8.5, -36.5, -27.5),
  mid: R(-5.5, 5.5, -27.5, 27.5),
  catwalk: R(5.5, 16.5, -12.5, -5.5),
  siteA: R(11.5, 34.5, -28.5, -7.5),
  siteB: R(-36.5, -13.5, -28.5, -7.5),
  longA: R(25.5, 34.5, -7.5, 27.5),
  outside: R(8.5, 34.5, 27.5, 36.5),
  ctRamp: R(7.5, 20.5, -35.5, -27.5),
  bCorridor: R(-34.5, -7.5, -35.5, -27.5),
};

/** Footprints of the covered tunnel corridors (used for material/roofs/zone tests). */
export const TUNNEL_FOOTPRINTS = [
  { id: 'upperA', minX: -24.5, maxX: -8.5, minZ: 27.5, maxZ: 36.5 },
  { id: 'upperB', minX: -24.5, maxX: -15.5, minZ: 15.5, maxZ: 28.5 },
  { id: 'upperC', minX: -36.5, maxX: -15.5, minZ: 9.5, maxZ: 16.5 },
  { id: 'upperD', minX: -36.5, maxX: -27.5, minZ: -8.5, maxZ: 10.5 },
  { id: 'lowerA', minX: -22.5, maxX: -4.5, minZ: 1.5, maxZ: 8.5 },
  { id: 'lowerB', minX: -22.5, maxX: -15.5, minZ: -8.5, maxZ: 2.5 },
];

/**
 * Tunnel roof slabs (non-overlapping, y top ~4.6). Edges that meet an arch
 * portal are extended slightly into the portal panel so no gap can show.
 */
export const TUNNEL_ROOFS = [
  { id: 'upperA', minX: -24.5, maxX: -8.7, minZ: 27.5, maxZ: 36.5 },
  { id: 'upperB', minX: -24.5, maxX: -15.5, minZ: 15.5, maxZ: 27.5 },
  { id: 'upperC1', minX: -36.5, maxX: -24.5, minZ: 9.5, maxZ: 16.5 },
  { id: 'upperC2', minX: -24.5, maxX: -15.5, minZ: 9.5, maxZ: 15.5 },
  { id: 'upperD', minX: -36.5, maxX: -27.5, minZ: -8.0, maxZ: 9.5 },
  { id: 'lowerA', minX: -22.5, maxX: -5.8, minZ: 1.5, maxZ: 8.5 },
  { id: 'lowerB', minX: -22.5, maxX: -15.5, minZ: -8.0, maxZ: 1.5 },
];

export const TUNNEL_ROOF_Y = 4.25; // underside of roof slab
export const TUNNEL_ROOF_TOP = 4.63; // top of roof slab
export const TUNNEL_WALL_HEIGHT = 4.75;

/* ------------------------------------------------------------------------- */
/* Gameplay data: spawns, buy zones, bombsites, callouts, doors, portals      */
/* ------------------------------------------------------------------------- */

export const BUY_ZONES = {
  T: { minX: -8, maxX: 8, minZ: 28, maxZ: 36 },
  CT: { minX: -8, maxX: 8, minZ: -36, maxZ: -28 },
};

/** 10 T spawns (facing north, yaw 0) and 10 CT spawns (facing south, yaw PI). */
export const SPAWNS = {
  T: [-6, -3, 0, 3, 6].flatMap((x) =>
    [31, 34].map((z) => ({ x, z, yaw: 0 }))
  ),
  CT: [-6, -3, 0, 3, 6].flatMap((x) =>
    [-31, -34].map((z) => ({ x, z, yaw: Math.PI }))
  ),
};

export const BOMBSITES = {
  A: {
    minX: 16,
    maxX: 30,
    minZ: -25,
    maxZ: -11,
    center: { x: 23, z: -18 },
    label: 'A',
  },
  B: {
    minX: -34,
    maxX: -18,
    minZ: -26,
    maxZ: -12,
    center: { x: -26, z: -19 },
    label: 'B',
  },
};

/**
 * Callouts, in priority order (first matching rect wins on the radar/HUD).
 * Every walkable cell is covered by at least one callout (checked by _verify).
 */
export const CALLOUTS = [
  { minX: -5, maxX: 5, minZ: -20, maxZ: -16, label: 'Mid Doors' },
  { minX: -30, maxX: -18, minZ: -30, maxZ: -27, label: 'B Doors' },
  { minX: 26, maxX: 34, minZ: 26, maxZ: 29, label: 'Long Doors' },
  { minX: -8, maxX: 8, minZ: 28, maxZ: 36, label: 'T Spawn' },
  { minX: -8, maxX: 8, minZ: -36, maxZ: -28, label: 'CT Spawn' },
  { minX: -24, maxX: -8, minZ: 28, maxZ: 36, label: 'Upper Tunnels' },
  { minX: -24, maxX: -16, minZ: 16, maxZ: 28, label: 'Upper Tunnels' },
  { minX: -36, maxX: -16, minZ: 10, maxZ: 16, label: 'Upper Tunnels' },
  { minX: -36, maxX: -28, minZ: -8, maxZ: 10, label: 'Upper Tunnels' },
  { minX: -22, maxX: -5, minZ: 2, maxZ: 8, label: 'Lower Tunnels' },
  { minX: -22, maxX: -16, minZ: -8, maxZ: 2, label: 'Lower Tunnels' },
  { minX: 5, maxX: 16, minZ: -12, maxZ: -6, label: 'Catwalk' },
  { minX: 8, maxX: 34, minZ: 28, maxZ: 36, label: 'Outside Long' },
  { minX: 26, maxX: 34, minZ: -8, maxZ: 28, label: 'Long A' },
  { minX: 12, maxX: 34, minZ: -28, maxZ: -8, label: 'A Site' },
  { minX: -36, maxX: -14, minZ: -28, maxZ: -8, label: 'B Site' },
  { minX: 8, maxX: 20, minZ: -35, maxZ: -28, label: 'CT Ramp' },
  { minX: -34, maxX: -8, minZ: -35, maxZ: -28, label: 'B Corridor' },
  { minX: -5, maxX: 5, minZ: -28, maxZ: 28, label: 'Mid' },
];

/**
 * The four door chokepoints. All are partitions along Z (constant z line) with
 * a passable opening. `clear` is the rectangle that must stay free of
 * nav-blocking colliders (checked by _verify).
 */
export const DOOR_OPENINGS = [
  {
    id: 'mid',
    label: 'Mid Doors',
    axis: 'z',
    line: -18.0,
    thickness: 0.7,
    wallSpan: { min: -5.5, max: 5.5 },
    opening: { min: -2, max: 2 },
    clear: { minX: -2, maxX: 2, minZ: -19.5, maxZ: -16.5 },
    height: 5.25,
    wallMaterial: 'plasterWarm',
    archSpring: 3.05,
    lintelTop: 3.55,
  },
  {
    id: 'long',
    label: 'Long Doors',
    axis: 'z',
    line: 27.5,
    thickness: 0.7,
    wallSpan: { min: 25.5, max: 34.5 },
    opening: { min: 28, max: 32 },
    clear: { minX: 28, maxX: 32, minZ: 26.4, maxZ: 28.6 },
    height: 5.1,
    wallMaterial: 'plasterWarm',
    archSpring: 3.05,
    lintelTop: 3.55,
  },
  {
    id: 'b',
    label: 'B Doors',
    axis: 'z',
    line: -28.5,
    thickness: 0.7,
    wallSpan: { min: -34.5, max: -13.5 },
    opening: { min: -27, max: -21 },
    clear: { minX: -27, maxX: -21, minZ: -29.6, maxZ: -27.4 },
    height: 5.25,
    wallMaterial: 'plasterLight',
    archSpring: 3.05,
    lintelTop: 3.55,
  },
  {
    id: 'cta',
    label: 'CT -> A',
    axis: 'z',
    line: -28.5,
    thickness: 0.7,
    wallSpan: { min: 11.5, max: 20.5 },
    opening: { min: 14, max: 18 },
    clear: { minX: 14, maxX: 18, minZ: -29.6, maxZ: -27.4 },
    height: 5.1,
    wallMaterial: 'plasterWarm',
    archSpring: 3.05,
    lintelTop: 3.55,
  },
];

/**
 * Open arched gateways (walkable on both sides; full walkable width is kept
 * open). Each panel is an extruded arch-spandrel wall, `thickness` deep,
 * occupying [line, line + thickness] (dir +1) or [line - thickness, line] (dir -1).
 */
export const PORTALS = [
  {
    id: 't_mid',
    axis: 'z',
    line: 27.5,
    center: 0,
    halfWidth: 5.5,
    springY: 3.5,
    rise: 1.25,
    topY: 6.5,
    thickness: 1.05,
    dir: -1,
    material: 'plasterWarm',
    ringMaterial: 'stoneTrim',
    ring: true,
    pilasters: false,
  },
  {
    id: 't_upper',
    axis: 'x',
    line: -8.5,
    center: 32.0,
    halfWidth: 4.5,
    springY: 3.0,
    rise: 0.85,
    topY: 5.7,
    thickness: 1.0,
    dir: -1,
    material: 'stoneTrim',
    ringMaterial: 'stoneTrim',
    ring: true,
  },
  {
    id: 't_outside',
    axis: 'x',
    line: 8.5,
    center: 32.0,
    halfWidth: 4.5,
    springY: 3.0,
    rise: 0.95,
    topY: 5.9,
    thickness: 1.0,
    dir: 1,
    material: 'plasterLight',
    ringMaterial: 'stoneTrim',
    ring: true,
  },
  {
    id: 'cat_mid',
    axis: 'x',
    line: 5.5,
    center: -9.0,
    halfWidth: 3.5,
    springY: 3.0,
    rise: 0.95,
    topY: 5.8,
    thickness: 1.0,
    dir: 1,
    material: 'plasterLight',
    ringMaterial: 'stoneTrim',
    ring: true,
  },
  {
    id: 'cat_a',
    axis: 'x',
    line: 11.5,
    center: -9.0,
    halfWidth: 3.5,
    springY: 3.0,
    rise: 0.95,
    topY: 6.0,
    thickness: 1.0,
    dir: 1,
    material: 'plasterLight',
    ringMaterial: 'stoneTrim',
    ring: true,
  },
  {
    id: 'upper_b',
    axis: 'z',
    line: -7.5,
    center: -32.0,
    halfWidth: 4.5,
    springY: 3.0,
    rise: 0.85,
    topY: 5.7,
    thickness: 1.0,
    dir: -1,
    material: 'stoneTrim',
    ringMaterial: 'stoneTrim',
    ring: true,
  },
  {
    id: 'lower_mid',
    axis: 'x',
    line: -5.5,
    center: 5.0,
    halfWidth: 3.5,
    springY: 3.0,
    rise: 0.9,
    topY: 5.8,
    thickness: 1.0,
    dir: -1,
    material: 'stoneTrim',
    ringMaterial: 'stoneTrim',
    ring: true,
  },
  {
    id: 'lower_b',
    axis: 'z',
    line: -7.5,
    center: -19.0,
    halfWidth: 3.5,
    springY: 3.0,
    rise: 0.9,
    topY: 5.7,
    thickness: 1.0,
    dir: -1,
    material: 'stoneTrim',
    ringMaterial: 'stoneTrim',
    ring: true,
  },
];

/**
 * Transverse vault ribs inside the tunnels. Same extruded arch-panel shape as
 * portals, spanning the full tunnel width, from springY up to the roof underside.
 */
export const TUNNEL_RIBS = [
  { id: 'ua1', axis: 'x', line: -18.0, center: 32.0, halfWidth: 4.5 },
  { id: 'ua2', axis: 'x', line: -12.0, center: 32.0, halfWidth: 4.5 },
  { id: 'ub1', axis: 'z', line: 22.0, center: -20.0, halfWidth: 4.5 },
  { id: 'uc1', axis: 'x', line: -30.0, center: 13.0, halfWidth: 3.5 },
  { id: 'uc2', axis: 'x', line: -22.0, center: 13.0, halfWidth: 3.5 },
  { id: 'ud1', axis: 'z', line: 4.5, center: -32.0, halfWidth: 4.5 },
  { id: 'ud2', axis: 'z', line: -2.0, center: -32.0, halfWidth: 4.5 },
  { id: 'la1', axis: 'x', line: -17.5, center: 5.0, halfWidth: 3.5 },
  { id: 'la2', axis: 'x', line: -11.0, center: 5.0, halfWidth: 3.5 },
  { id: 'lb1', axis: 'z', line: -1.5, center: -19.0, halfWidth: 3.5 },
].map((r) => ({
  ...r,
  springY: 2.9,
  rise: 0.85,
  topY: TUNNEL_ROOF_Y,
  thickness: 0.55,
  dir: 1,
  material: 'tunnelBrick',
  ringMaterial: 'tunnelStone',
  ring: true,
  isRib: true,
}));

/** Ceiling lamp positions (visual fixtures); the first three get PointLights. */
export const TUNNEL_LAMPS = [
  { x: -15.5, z: 32.0, light: true }, // upper A
  { x: -31.8, z: 1.0, light: true }, // upper D (near B mouth)
  { x: -13.5, z: 5.0, light: true }, // lower A
  { x: -20.0, z: 22.0, light: false }, // upper B
  { x: -25.0, z: 13.0, light: false }, // upper C
  { x: -19.0, z: -2.5, light: false }, // lower B
];

/* ------------------------------------------------------------------------- */
/* Seeded deterministic RNG / hashing                                         */
/* ------------------------------------------------------------------------- */

export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const round3 = (v) => Math.round(v * 1000) / 1000;

/* ------------------------------------------------------------------------- */
/* Floor helpers                                                              */
/* ------------------------------------------------------------------------- */

export const cellKey = (x, z) => `${x},${z}`;

export function buildFloorSet(rects = FLOOR_RECTS) {
  const set = new Set();
  for (const r of rects) {
    for (let x = r.minX; x <= r.maxX; x++) {
      for (let z = r.minZ; z <= r.maxZ; z++) set.add(cellKey(x, z));
    }
  }
  return set;
}

export function inRect(x, z, r, pad = 0) {
  return x >= r.minX - pad && x <= r.maxX + pad && z >= r.minZ - pad && z <= r.maxZ + pad;
}

/** Region / material zone for a point inside the walkable map. */
export function zoneAt(x, z) {
  if (TUNNEL_FOOTPRINTS.some((r) => inRect(x, z, r, 0.12))) return 'tunnel';
  if (inRect(x, z, REGION_RECTS.catwalk)) return 'catwalk';
  if (inRect(x, z, REGION_RECTS.siteA)) return 'siteA';
  if (inRect(x, z, REGION_RECTS.siteB)) return 'siteB';
  if (inRect(x, z, REGION_RECTS.longA)) return 'longA';
  if (inRect(x, z, REGION_RECTS.outside)) return 'outside';
  if (inRect(x, z, REGION_RECTS.tSpawn)) return 'tSpawn';
  if (inRect(x, z, REGION_RECTS.mid)) return 'mid';
  if (inRect(x, z, REGION_RECTS.ctRamp) || inRect(x, z, REGION_RECTS.bCorridor)) return 'ctside';
  if (inRect(x, z, REGION_RECTS.ctSpawn)) return 'ctside';
  return 'town';
}

/** Whether a continuous point is inside a covered tunnel corridor. */
export function isInTunnel(x, z, pad = 0.12) {
  return TUNNEL_FOOTPRINTS.some((r) => inRect(x, z, r, pad));
}

/* ------------------------------------------------------------------------- */
/* Zone visual palettes (deterministic)                                       */
/* ------------------------------------------------------------------------- */

export const ZONE_STYLE = {
  tunnel: { mats: ['tunnelBrick'], height: [TUNNEL_WALL_HEIGHT, TUNNEL_WALL_HEIGHT], windowChance: 0 },
  siteA: { mats: ['plasterLight', 'plasterWarm', 'plasterLight', 'mudBrick'], height: [5.6, 6.9], windowChance: 0.6 },
  siteB: { mats: ['plasterWarm', 'plasterDeep', 'plasterWarm', 'mudBrick'], height: [5.5, 6.7], windowChance: 0.55 },
  mid: { mats: ['plasterWarm', 'plasterLight', 'plasterDeep', 'mudBrick'], height: [5.1, 6.4], windowChance: 0.68 },
  catwalk: { mats: ['plasterLight', 'plasterWarm', 'mudBrick'], height: [4.9, 5.9], windowChance: 0.55 },
  longA: { mats: ['plasterWarm', 'plasterDeep', 'plasterWarm', 'mudBrick'], height: [5.2, 6.4], windowChance: 0.58 },
  outside: { mats: ['plasterLight', 'plasterWarm', 'plasterDeep', 'mudBrick'], height: [5.0, 6.2], windowChance: 0.62 },
  tSpawn: { mats: ['plasterDeep', 'plasterWarm', 'mudBrick'], height: [5.1, 6.0], windowChance: 0.62 },
  ctside: { mats: ['plasterLight', 'plasterWarm', 'mudBrick'], height: [4.9, 5.9], windowChance: 0.55 },
  town: { mats: ['plasterLight', 'plasterWarm', 'plasterDeep', 'mudBrick'], height: [4.8, 6.2], windowChance: 0.5 },
};

export const WALL_THICKNESS = 0.7;

/* ------------------------------------------------------------------------- */
/* Boundary wall generation                                                   */
/* ------------------------------------------------------------------------- */

const SIDES = [
  { ori: 'h', side: 'N', dx: 0, dz: -1, s: 1 },
  { ori: 'h', side: 'S', dx: 0, dz: 1, s: -1 },
  { ori: 'v', side: 'W', dx: -1, dz: 0, s: 1 },
  { ori: 'v', side: 'E', dx: 1, dz: 0, s: -1 },
];

/**
 * Build merged wall chunks along every walkable/solid boundary edge.
 * Each chunk: { id, ori, side, s, line, a, b, thickness, height, material, zone, seed }
 *   - 'h' chunks run along X on plane z = line, occupy z in [line, line - s*t]
 *   - 'v' chunks run along Z on plane x = line, occupy x in [line, line - s*t]
 *   - 'a'..'b' is the extended span along the run axis (includes corner fills)
 */
export function buildWallChunks(floorSet) {
  const isWalk = (x, z) => floorSet.has(cellKey(x, z));
  const groups = new Map(); // key -> { ori, side, s, line, cells: [{c, zone}] }

  for (const key of floorSet) {
    const [xs, zs] = key.split(',');
    const x = +xs;
    const z = +zs;
    for (const sd of SIDES) {
      if (isWalk(x + sd.dx, z + sd.dz)) continue;
      const line = sd.ori === 'h' ? z + (sd.side === 'N' ? -0.5 : 0.5) : x + (sd.side === 'W' ? -0.5 : 0.5);
      // point just inside the walkable region at the middle of the edge
      const fx = sd.ori === 'h' ? x : line + sd.s * 0.05;
      const fz = sd.ori === 'h' ? line + sd.s * 0.05 : z;
      const zone = zoneAt(fx, fz);
      const gkey = `${sd.ori}|${sd.side}|${line}`;
      let g = groups.get(gkey);
      if (!g) {
        g = { ori: sd.ori, side: sd.side, s: sd.s, line, cells: [] };
        groups.set(gkey, g);
      }
      g.cells.push({ c: sd.ori === 'h' ? x : z, zone });
    }
  }

  const chunks = [];
  for (const g of groups.values()) {
    g.cells.sort((p, q) => p.c - q.c);
    // 1) split into runs of consecutive cells
    const runs = [];
    let cur = null;
    for (const cell of g.cells) {
      if (cur && cell.c === cur[cur.length - 1].c + 1) cur.push(cell);
      else {
        cur = [cell];
        runs.push(cur);
      }
    }
    // 2) per run: split by zone groups, then chunk each group
    for (const run of runs) {
      const c0 = run[0].c;
      const c1 = run[run.length - 1].c;
      // corner fill decisions at the run's physical ends
      const zWalk = g.line + g.s * 0.5;
      const zSolid = g.line - g.s * 0.5;
      const cellAt = (along, across) => (g.ori === 'h' ? [along, across] : [across, along]);
      const [lx, lz] = cellAt(c0 - 1, zWalk);
      const [lsx, lsz] = cellAt(c0 - 1, zSolid);
      const leftFill = !isWalk(lx, lz) && !isWalk(lsx, lsz);
      const [rx, rz] = cellAt(c1 + 1, zWalk);
      const [rsx, rsz] = cellAt(c1 + 1, zSolid);
      const rightFill = !isWalk(rx, rz) && !isWalk(rsx, rsz);

      // group by zone
      const zGroups = [];
      let zg = null;
      for (const cell of run) {
        if (zg && cell.zone === zg.zone) zg.cells.push(cell);
        else {
          zg = { zone: cell.zone, cells: [cell] };
          zGroups.push(zg);
        }
      }

      zGroups.forEach((group, gi) => {
        const gStart = group.cells[0].c;
        const gEnd = group.cells[group.cells.length - 1].c;
        const spanCells = gEnd - gStart + 1;
        const style = ZONE_STYLE[group.zone] || ZONE_STYLE.town;
        // deterministic chunk lengths (3..7 cells) within this zone group
        const lens = [];
        let remaining = spanCells;
        let idx = 0;
        while (remaining > 0) {
          const rnd = hash2(gStart + idx * 13, g.line * 7 + idx * 5, 91);
          let len = 3 + Math.floor(rnd * 5); // 3..7
          if (remaining - len < 3) len = remaining;
          if (len > remaining) len = remaining;
          lens.push(len);
          remaining -= len;
          idx++;
        }
        let pos = gStart;
        lens.forEach((len, li) => {
          const cA = pos;
          const cB = pos + len - 1;
          pos += len;
          const isFirstChunk = gi === 0 && li === 0;
          const isLastChunk = gi === zGroups.length - 1 && li === lens.length - 1;
          let a = cA - 0.5;
          let b = cB + 0.5;
          if (isFirstChunk && leftFill) a -= WALL_THICKNESS;
          if (isLastChunk && rightFill) b += WALL_THICKNESS;
          const seed = Math.floor(hash2(cA * 3 + 1, cB * 5 + 2, g.line * 11 + 3) * 1e9);
          const rndH = hash2(cA + 17, g.line * 3 + 29, 7 + li);
          const rndM = hash2(cA + 53, g.line * 5 + 11, 13 + li);
          const height = round3(style.height[0] + rndH * (style.height[1] - style.height[0]));
          const material = style.mats[Math.floor(rndM * style.mats.length) % style.mats.length];
          chunks.push({
            id: `${g.ori}${g.side}_${g.line}_${cA}_${cB}`,
            ori: g.ori,
            side: g.side,
            s: g.s,
            line: g.line,
            a,
            b,
            coreA: cA - 0.5,
            coreB: cB + 0.5,
            cells: len,
            thickness: WALL_THICKNESS,
            height,
            material,
            zone: group.zone,
            seed,
            contiguousLeft: !isFirstChunk,
            contiguousRight: !isLastChunk,
          });
        });
      });
    }
  }
  chunks.sort((p, q) => (p.ori + p.line + p.a).localeCompare(q.ori + q.line + q.a));
  return chunks;
}

/** Convert a wall chunk into its visual/collider box footprint. */
export function chunkBox(ch) {
  const t = ch.thickness;
  if (ch.ori === 'h') {
    return {
      minX: ch.a,
      maxX: ch.b,
      minZ: ch.s > 0 ? ch.line - t : ch.line,
      maxZ: ch.s > 0 ? ch.line : ch.line + t,
    };
  }
  return {
    minX: ch.s > 0 ? ch.line - t : ch.line,
    maxX: ch.s > 0 ? ch.line : ch.line + t,
    minZ: ch.a,
    maxZ: ch.b,
  };
}

/* ------------------------------------------------------------------------- */
/* Door partitions & leaves                                                   */
/* ------------------------------------------------------------------------- */

const LEAF_OPEN_DEG = 155;
const LEAF_WIDTH_DEFAULT = 1.9;
const LEAF_THICK = 0.09;
const LEAF_HEIGHT = 2.95;

/**
 * Door leaves per opening. `closedDir` is the direction along X the closed leaf
 * points from its hinge; `swing` is +1 toward +Z / -1 toward -Z.
 */
const LEAF_SPECS = {
  mid: [
    { side: 'left', hinge: [-2.08, -18.36], closedDir: 1, swing: -1, width: 1.9 },
    { side: 'right', hinge: [2.08, -18.36], closedDir: -1, swing: -1, width: 1.9 },
  ],
  long: [
    { side: 'left', hinge: [27.94, 27.86], closedDir: 1, swing: 1, width: 1.9 },
    { side: 'right', hinge: [32.06, 27.86], closedDir: -1, swing: 1, width: 1.9 },
  ],
  b: [
    { side: 'left', hinge: [-27.06, -28.14], closedDir: 1, swing: 1, width: 2.8 },
    { side: 'right', hinge: [-20.94, -28.14], closedDir: -1, swing: 1, width: 2.8 },
  ],
  cta: [
    { side: 'left', hinge: [13.94, -28.14], closedDir: 1, swing: 1, width: 1.9 },
    { side: 'right', hinge: [18.06, -28.14], closedDir: -1, swing: 1, width: 1.9 },
  ],
};

/** Build partition + door detail descriptors and their colliders. */
export function buildPartitions() {
  const partitions = [];
  for (const d of DOOR_OPENINGS) {
    const t = d.thickness;
    const zMin = d.line - t / 2;
    const zMax = d.line + t / 2;
    const { wallSpan, opening } = d;
    const stubs = [];
    if (opening.min > wallSpan.min + 0.01) {
      stubs.push({ minX: wallSpan.min, maxX: opening.min, minZ: zMin, maxZ: zMax });
    }
    if (opening.max < wallSpan.max - 0.01) {
      stubs.push({ minX: opening.max, maxX: wallSpan.max, minZ: zMin, maxZ: zMax });
    }
    const leaves = LEAF_SPECS[d.id].map((ls) => {
      const ang = (LEAF_OPEN_DEG * Math.PI) / 180;
      const dx = ls.closedDir * Math.cos(ang);
      const dz = ls.swing * Math.sin(ang);
      const w = ls.width;
      const th = LEAF_THICK;
      const cx = ls.hinge[0] + dx * (w / 2);
      const cz = ls.hinge[1] + dz * (w / 2);
      const ex = (w / 2) * Math.abs(dx) + (th / 2) * Math.abs(dz);
      const ez = (w / 2) * Math.abs(dz) + (th / 2) * Math.abs(dx);
      const yaw = Math.atan2(-dz, dx); // rotation about Y mapping +X to (dx,dz)
      return {
        side: ls.side,
        hinge: { x: ls.hinge[0], z: ls.hinge[1] },
        dir: { x: dx, z: dz },
        width: w,
        height: LEAF_HEIGHT,
        thick: th,
        center: { x: cx, z: cz },
        yaw,
        aabb: {
          minX: round3(cx - ex),
          maxX: round3(cx + ex),
          minZ: round3(cz - ez),
          maxZ: round3(cz + ez),
        },
      };
    });
    partitions.push({
      ...d,
      wallSpan,
      stubs,
      leaves,
      lintelY0: d.archSpring,
      lintelY1: d.lintelTop,
      zMin,
      zMax,
    });
  }
  return partitions;
}

/* ------------------------------------------------------------------------- */
/* Props                                                                      */
/* ------------------------------------------------------------------------- */

const CRATE_VARIANTS = ['plain', 'plain', 'plain', 'A', 'B'];
const BARREL_VARIANTS = ['rust', 'olive', 'blue', 'rust'];

function crate(x, z, size, variant = 'plain') {
  return { type: 'crate', x, z, size, variant };
}
function crateStack(x, z, size, top, baseVariant = 'plain', topVariant = 'plain', topOffset = [0.08, -0.06]) {
  return { type: 'crateStack', x, z, size, top, baseVariant, topVariant, topOffset };
}
function barrel(x, z, variant = 'rust') {
  return { type: 'barrel', x, z, variant };
}
function car(x, z, along, color, opts = {}) {
  return { type: 'car', x, z, along, color, ...opts };
}
function planter(x, z, variant = 0) {
  return { type: 'planter', x, z, variant };
}

/**
 * All cover / decoration props. Footprints are deliberately outside:
 *  - every spawn point (>= 0.8 m clearance)
 *  - the A / B bombsite rectangles (bombsite plant zones stay clear)
 *  - all four door clear rectangles
 *  - main routes (>= 2.5 m, typically 5+ m, remains clear)
 */
export const PROP_DEFS = [
  // ---------------- T spawn ----------------
  { id: 't_crate_sw', ...crateStack(-7.65, 35.65, 1.3, 0.95, 'plain', 'plain') },
  { id: 't_barrel_a', ...barrel(7.7, 35.65, 'rust') },
  { id: 't_barrel_b', ...barrel(7.55, 34.55, 'olive') },
  { id: 't_stall', type: 'stall', x: 2.8, z: 35.7, w: 2.6, d: 1.0 },
  { id: 't_planter', ...planter(-7.7, 28.35, 0) },

  // ---------------- Outside long ----------------
  { id: 'ol_car', ...car(20.0, 34.85, 'x', 'rust', { roofCrate: true }) },
  { id: 'ol_crate_1', ...crateStack(11.7, 35.3, 1.4, 1.0, 'plain', 'plain') },
  { id: 'ol_barrel_1', ...barrel(13.2, 35.7, 'rust') },
  { id: 'ol_crate_2', ...crateStack(25.5, 28.8, 1.3, 0.9, 'plain', 'plain') },
  { id: 'ol_barrel_2', ...barrel(16.5, 28.15, 'blue') },
  { id: 'ol_barrel_3', ...barrel(17.25, 28.5, 'rust') },
  { id: 'ol_planter', ...planter(33.3, 35.3, 1) },
  { id: 'ol_barrel_4', ...barrel(33.8, 29.0, 'olive') },

  // ---------------- Long A ----------------
  { id: 'long_container', type: 'container', x: 26.92, z: 4.8, w: 2.4, d: 5.6, h: 2.72, doors: 'south' },
  { id: 'long_crate_1', ...crateStack(33.6, 14.6, 1.35, 1.0, 'plain', 'plain') },
  { id: 'long_barrel_1', ...barrel(33.75, 16.3, 'rust') },
  { id: 'long_crate_2', ...crateStack(26.35, 20.9, 1.35, 1.0, 'plain', 'plain') },
  { id: 'long_barrel_2', ...barrel(33.8, -4.6, 'olive') },
  { id: 'long_crate_3', ...crateStack(26.4, -5.2, 1.4, 1.1, 'A', 'plain') },

  // ---------------- A site ----------------
  { id: 'a_crate_s1', ...crateStack(20.6, -8.55, 1.5, 1.1, 'plain', 'A') },
  { id: 'a_barrel_s1', ...barrel(23.6, -8.2, 'rust') },
  { id: 'a_crate_n1', ...crateStack(28.3, -27.45, 1.45, 1.05, 'A', 'plain') },
  { id: 'a_crate_n2', ...crate(22.0, -27.3, 1.35, 'plain') },
  { id: 'a_crate_w1', ...crateStack(12.45, -18.2, 1.4, 1.0, 'plain', 'plain') },
  { id: 'a_barrel_w1', ...barrel(12.3, -15.6, 'blue') },
  { id: 'a_car', ...car(32.9, -13.8, 'z', 'cream') },
  { id: 'a_planter', ...planter(12.35, -26.8, 2) },

  // ---------------- Catwalk ----------------
  { id: 'cat_crate_1', ...crate(8.8, -11.45, 1.25, 'plain') },
  { id: 'cat_crate_2', ...crate(13.8, -6.2, 1.2, 'plain') },
  { id: 'cat_barrel_1', ...barrel(11.6, -6.15, 'rust') },
  { id: 'cat_planter', ...planter(15.9, -6.1, 0) },

  // ---------------- Mid ----------------
  { id: 'mid_xbox', ...crateStack(2.2, 6.0, 1.7, 1.15, 'plain', 'A', [0.15, -0.1]) },
  { id: 'mid_crate_w1', ...crateStack(-4.7, 22.0, 1.35, 0.95, 'plain', 'plain') },
  { id: 'mid_barrel_w1', ...barrel(-4.7, 20.45, 'olive') },
  { id: 'mid_crate_e1', ...crate(4.7, 16.0, 1.2, 'plain') },
  { id: 'mid_crate_w2', ...crate(-4.7, 12.0, 1.4, 'plain') },
  { id: 'mid_barrel_e1', ...barrel(4.75, 11.4, 'rust') },
  { id: 'mid_crate_e2', ...crate(4.55, -14.0, 1.25, 'plain') },
  { id: 'mid_barrel_w2', ...barrel(-4.7, -15.2, 'blue') },
  { id: 'mid_crate_w3', ...crateStack(-4.65, -22.6, 1.35, 0.95, 'plain', 'plain') },
  { id: 'mid_crate_e3', ...crate(4.6, -24.8, 1.2, 'plain') },
  { id: 'mid_crate_e0', ...crate(4.65, 24.0, 1.3, 'plain') },
  { id: 'mid_planter', ...planter(-4.85, 26.6, 1) },

  // ---------------- Lower tunnels ----------------
  { id: 'lt_barrel_1', ...barrel(-20.6, 7.8, 'rust') },
  { id: 'lt_barrel_2', ...barrel(-19.85, 7.55, 'olive') },
  { id: 'lt_crate_1', ...crate(-12.5, 2.35, 1.25, 'plain') },
  { id: 'lt_barrel_3', ...barrel(-9.0, 7.75, 'blue') },
  { id: 'lt_crate_2', ...crateStack(-21.6, -4.4, 1.3, 0.9, 'plain', 'plain') },
  { id: 'lt_barrel_4', ...barrel(-16.15, 0.7, 'rust') },

  // ---------------- B site ----------------
  { id: 'b_car', ...car(-31.2, -27.1, 'x', 'teal') },
  { id: 'b_crate_w1', ...crateStack(-35.55, -23.2, 1.35, 1.0, 'plain', 'B') },
  { id: 'b_barrel_w1', ...barrel(-35.5, -21.0, 'rust') },
  { id: 'b_crate_w2', ...crate(-35.4, -14.6, 1.35, 'plain') },
  { id: 'b_crate_ne', ...crateStack(-15.65, -26.3, 1.45, 1.05, 'B', 'plain') },
  { id: 'b_crate_e1', ...crateStack(-15.3, -15.2, 1.35, 0.95, 'plain', 'plain') },
  { id: 'b_crate_e2', ...crate(-16.6, -21.0, 1.45, 'plain') },
  { id: 'b_barrel_sw1', ...barrel(-35.55, -9.75, 'blue') },
  { id: 'b_barrel_sw2', ...barrel(-34.7, -10.4, 'rust') },
  { id: 'b_crate_tunnel', ...crate(-23.9, -9.7, 1.35, 'plain') },
  { id: 'b_planter', ...planter(-14.35, -9.5, 0) },
  { id: 'b_barrel_e', ...barrel(-17.2, -24.0, 'olive') },

  // ---------------- B corridor ----------------
  { id: 'bc_crate_1', ...crateStack(-29.5, -34.55, 1.4, 1.0, 'plain', 'plain') },
  { id: 'bc_barrel_1', ...barrel(-22.0, -34.7, 'rust') },
  { id: 'bc_barrel_2', ...barrel(-21.2, -34.45, 'olive') },
  { id: 'bc_crate_2', ...crate(-11.2, -29.25, 1.25, 'plain') },
  { id: 'bc_planter', ...planter(-33.9, -29.48, 1) },
  { id: 'bc_barrel_3', ...barrel(-14.2, -34.75, 'blue') },

  // ---------------- CT -> A corridor ----------------
  { id: 'ca_crate_1', ...crateStack(12.1, -34.55, 1.4, 1.0, 'plain', 'plain') },
  { id: 'ca_barrel_1', ...barrel(17.4, -34.7, 'rust') },
  { id: 'ca_planter', ...planter(19.65, -34.6, 2) },
  { id: 'ca_crate_2', ...crate(9.6, -29.2, 1.25, 'plain') },
  { id: 'ca_barrel_2', ...barrel(14.8, -34.6, 'olive') },

  // ---------------- CT spawn ----------------
  { id: 'ct_crate_nw', ...crateStack(-7.65, -35.7, 1.3, 0.95, 'plain', 'plain') },
  { id: 'ct_barrel_ne', ...barrel(7.7, -35.75, 'rust') },
  { id: 'ct_barrel_2', ...barrel(7.55, -34.6, 'olive') },
  { id: 'ct_crate_se', ...crate(7.55, -28.4, 1.3, 'plain') },
  { id: 'ct_planter', ...planter(-7.4, -28.85, 0) },
];

/** Collider footprint for a prop definition (also used by the visual builder). */
export function propDimensions(p) {
  switch (p.type) {
    case 'crate':
      return { hx: p.size / 2, hz: p.size / 2, height: p.size, kind: 'crate' };
    case 'crateStack':
      return { hx: p.size / 2, hz: p.size / 2, height: p.size + p.top, kind: 'crate' };
    case 'barrel':
      return { hx: 0.37, hz: 0.37, height: 1.02, kind: 'barrel' };
    case 'car': {
      const len = 4.2;
      const wid = 1.9;
      const height = p.roofCrate ? 2.4 : 1.62;
      return p.along === 'x'
        ? { hx: len / 2, hz: wid / 2, height, kind: 'car' }
        : { hx: wid / 2, hz: len / 2, height, kind: 'car' };
    }
    case 'container':
      return { hx: p.w / 2 + 0.02, hz: p.d / 2 + 0.18, height: p.h, kind: 'prop' };
    case 'planter':
      return { hx: 0.44, hz: 0.44, height: 2.2, kind: 'prop' };
    case 'stall':
      return { hx: p.w / 2, hz: p.d / 2, height: 1.0, kind: 'prop' };
    default:
      throw new Error(`Unknown prop type: ${p.type}`);
  }
}

function propCollider(p) {
  const d = propDimensions(p);
  return {
    minX: round3(p.x - d.hx),
    maxX: round3(p.x + d.hx),
    minY: 0,
    maxY: round3(d.height),
    minZ: round3(p.z - d.hz),
    maxZ: round3(p.z + d.hz),
    kind: d.kind,
    blocksMove: true,
    blocksBullets: true,
    blocksNav: true,
  };
}

/* ------------------------------------------------------------------------- */
/* Layout assembly                                                            */
/* ------------------------------------------------------------------------- */

function wallColliders(chunks) {
  const out = [];
  for (const ch of chunks) {
    const b = chunkBox(ch);
    out.push({
      minX: round3(b.minX),
      maxX: round3(b.maxX),
      minY: 0,
      maxY: round3(ch.height),
      minZ: round3(b.minZ),
      maxZ: round3(b.maxZ),
      kind: 'wall',
      blocksMove: true,
      blocksBullets: true,
      blocksNav: true,
    });
  }
  return out;
}

function partitionColliders(partitions) {
  const out = [];
  for (const p of partitions) {
    for (const s of p.stubs) {
      out.push({
        minX: round3(s.minX),
        maxX: round3(s.maxX),
        minY: 0,
        maxY: round3(p.height),
        minZ: round3(s.minZ),
        maxZ: round3(s.maxZ),
        kind: 'wall',
        blocksMove: true,
        blocksBullets: true,
        blocksNav: true,
      });
    }
    for (const leaf of p.leaves) {
      out.push({
        minX: leaf.aabb.minX,
        maxX: leaf.aabb.maxX,
        minY: 0,
        maxY: leaf.height,
        minZ: leaf.aabb.minZ,
        maxZ: leaf.aabb.maxZ,
        kind: 'door',
        blocksMove: true,
        blocksBullets: true,
        blocksNav: true,
      });
    }
  }
  return out;
}

export function buildLayout() {
  const floorSet = buildFloorSet();
  const wallChunks = buildWallChunks(floorSet);
  const partitions = buildPartitions();
  const props = PROP_DEFS;

  const colliders = [
    ...wallColliders(wallChunks),
    ...partitionColliders(partitions),
    ...props.map(propCollider),
  ];

  return {
    floorSet,
    floorRects: FLOOR_RECTS.map(({ minX, maxX, minZ, maxZ }) => ({ minX, maxX, minZ, maxZ })),
    wallChunks,
    partitions,
    portals: PORTALS,
    tunnelRoofs: TUNNEL_ROOFS,
    tunnelRibs: TUNNEL_RIBS,
    props,
    colliders,
    spawns: SPAWNS,
    buyZones: BUY_ZONES,
    bombsites: BOMBSITES,
    callouts: CALLOUTS,
  };
}

export { propCollider, round3 };
