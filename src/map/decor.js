/**
 * de_dust2 — wall dressing: painted signs & markers, hanging plaques, striped
 * awnings, carpets and their wall keep-out zones (so procedural windows/doors
 * never collide with them).
 */
import { addBox, addCylinder, addCylinderC, addPlane } from './geo.js';

/**
 * Wall coordinate convention:
 *   wall = { axis: 'z'|'x', line, face }
 *   axis 'z': wall runs along X on plane z = line; face +1 → walkable side is +Z.
 *   axis 'x': wall runs along Z on plane x = line; face +1 → walkable side is +X.
 *   `u` is the coordinate along the wall (x for axis 'z', z for axis 'x').
 */
function facePoint(wall, u, depth) {
  if (wall.axis === 'z') return { x: u, y: 0, z: wall.line + wall.face * depth };
  return { x: wall.line + wall.face * depth, y: 0, z: u };
}

function facingRotY(wall) {
  if (wall.axis === 'z') return wall.face > 0 ? 0 : Math.PI;
  return wall.face > 0 ? Math.PI / 2 : -Math.PI / 2;
}

/** Painted / plaque markers. `board: true` hangs a wooden sign on iron brackets. */
export const SIGN_PLACEMENTS = [
  // T spawn cafe
  { key: 'sign_cafe', wall: { axis: 'z', line: 36.5, face: -1 }, u: 2.8, y: 3.98, w: 2.0, h: 1.0, board: true },
  // Mid hotel
  { key: 'sign_hotel', wall: { axis: 'x', line: -5.5, face: 1 }, u: 17.8, y: 3.86, w: 2.1, h: 1.05, board: true },
  // Catwalk bazar
  { key: 'sign_bazar', wall: { axis: 'z', line: -5.5, face: -1 }, u: 8.2, y: 3.78, w: 2.0, h: 1.0, board: true },
  // Outside long souk
  { key: 'sign_souk', wall: { axis: 'z', line: 27.5, face: 1 }, u: 13.9, y: 3.82, w: 2.0, h: 1.0, board: true },
  // Long A direction
  { key: 'sign_long', wall: { axis: 'z', line: 27.5, face: 1 }, u: 19.5, y: 3.66, w: 2.85, h: 0.95 },
  // Big painted site letters on walls
  { key: 'paint_a', wall: { axis: 'z', line: -28.5, face: 1 }, u: 25.5, y: 3.42, w: 2.5, h: 2.5 },
  { key: 'paint_b', wall: { axis: 'x', line: -36.5, face: 1 }, u: -20.4, y: 3.42, w: 2.5, h: 2.5 },
  // Directional arrows
  { key: 'paint_arrow_a', wall: { axis: 'z', line: -28.86, face: -1 }, u: 16.0, y: 4.05, w: 1.7, h: 0.95 },
  { key: 'paint_arrow_a', wall: { axis: 'z', line: -12.5, face: 1 }, u: 8.35, y: 3.72, w: 1.5, h: 1.05 },
  { key: 'paint_arrow_b', wall: { axis: 'z', line: -35.5, face: 1 }, u: -18.4, y: 3.74, w: 1.8, h: 1.15 },
  { key: 'paint_arrow_b', wall: { axis: 'x', line: -5.48, face: 1 }, u: 5.0, y: 4.76, w: 1.9, h: 1.25 },
];

/** Striped cloth awnings projecting from walls (above head height). */
export const AWNING_PLACEMENTS = [
  // market stall in T spawn (poles stand on the stall table)
  { wall: { axis: 'z', line: 36.5, face: -1 }, u: 2.8, width: 3.2, proj: 1.3, yTop: 3.15, yOuter: 2.8, mat: 'awningRed', poles: [1.62, 3.98], poleBase: 0.95 },
  // mid hotel awning
  { wall: { axis: 'x', line: -5.5, face: 1 }, u: 17.8, width: 2.9, proj: 1.2, yTop: 3.2, yOuter: 2.86, mat: 'awningTeal' },
  // catwalk bazar awning
  { wall: { axis: 'z', line: -5.5, face: -1 }, u: 8.2, width: 2.9, proj: 1.15, yTop: 3.15, yOuter: 2.82, mat: 'awningRed' },
  // outside long souk awning
  { wall: { axis: 'z', line: 27.5, face: 1 }, u: 13.9, width: 3.0, proj: 1.15, yTop: 3.15, yOuter: 2.82, mat: 'awningTeal' },
  // CT spawn awning
  { wall: { axis: 'z', line: -36.5, face: 1 }, u: -1.4, width: 3.0, proj: 1.2, yTop: 3.2, yOuter: 2.86, mat: 'awningTeal' },
  // B corridor awning over supply crates
  { wall: { axis: 'z', line: -35.5, face: 1 }, u: -31.0, width: 2.8, proj: 1.15, yTop: 3.15, yOuter: 2.82, mat: 'awningRed' },
];

/**
 * Closed shop/hotel doors placed beneath awnings (purely decorative; the wall
 * collider behind them remains the boundary). These read as entrances to the
 * cafés/hôtel/bazar/souk and stop awnings from floating over blank walls.
 */
export const DOOR_FRONT_PLACEMENTS = [
  { wall: { axis: 'z', line: -36.5, face: 1 }, u: -1.4 }, // CT spawn awning
  { wall: { axis: 'x', line: -5.5, face: 1 }, u: 17.8 }, // HÔTEL entrance (mid)
  { wall: { axis: 'z', line: 27.5, face: 1 }, u: 13.9 }, // SOUK shop (outside long)
  { wall: { axis: 'z', line: -5.5, face: -1 }, u: 8.2 }, // BAZAR (catwalk)
];

/** Hanging gypsum/wool rugs on walls. */
export const CARPET_PLACEMENTS = [
  { wall: { axis: 'z', line: 27.5, face: 1 }, u: -7.0, y0: 1.45, w: 1.25, h: 2.15 },
  { wall: { axis: 'x', line: 5.5, face: -1 }, u: 21.0, y0: 1.5, w: 1.3, h: 2.15 },
  { wall: { axis: 'z', line: -35.5, face: 1 }, u: -25.4, y0: 1.5, w: 1.3, h: 2.15 },
  { wall: { axis: 'z', line: -36.5, face: 1 }, u: 5.8, y0: 1.5, w: 1.3, h: 2.15 },
];

/**
 * Wall keep-out zones where procedural windows / false doors must not be
 * placed (signs, awnings, carpets). Same wall-space coords as above.
 */
export function computeWallKeepouts() {
  const out = [];
  // Window assemblies are ~2.15 m wide (shutters included), so pad by >= 1.25 m
  // from each edge to guarantee no procedural window collides with wall decor.
  for (const s of SIGN_PLACEMENTS) {
    if (Math.abs(s.wall.line) === 28.86 || Math.abs(s.wall.line + 5.48) < 0.001) continue;
    out.push({ axis: s.wall.axis, line: s.wall.line, a: s.u - s.w / 2 - 1.3, b: s.u + s.w / 2 + 1.3 });
  }
  for (const a of AWNING_PLACEMENTS) {
    out.push({ axis: a.wall.axis, line: a.wall.line, a: a.u - a.width / 2 - 1.35, b: a.u + a.width / 2 + 1.35 });
  }
  for (const c of CARPET_PLACEMENTS) {
    out.push({ axis: c.wall.axis, line: c.wall.line, a: c.u - c.w / 2 - 1.25, b: c.u + c.w / 2 + 1.25 });
  }
  for (const d of DOOR_FRONT_PLACEMENTS) {
    out.push({ axis: d.wall.axis, line: d.wall.line, a: d.u - 1.35, b: d.u + 1.35 });
  }
  return out;
}

/**
 * Tight physical extents of wall decor: pilasters that would intersect a sign,
 * awning, carpet or door front are skipped instead of poking through it.
 */
export function computePilasterSkips() {
  const out = [];
  const add = (wall, u0, u1) => out.push({ axis: wall.axis, line: wall.line, a: u0 - 0.06, b: u1 + 0.06 });
  for (const s of SIGN_PLACEMENTS) add(s.wall, s.u - s.w / 2, s.u + s.w / 2);
  for (const a of AWNING_PLACEMENTS) add(a.wall, a.u - a.width / 2, a.u + a.width / 2);
  for (const c of CARPET_PLACEMENTS) add(c.wall, c.u - c.w / 2, c.u + c.w / 2);
  for (const d of DOOR_FRONT_PLACEMENTS) add(d.wall, d.u - 0.92, d.u + 0.92);
  return out;
}

/* ------------------------------------------------------------------------- */
/* Builders                                                                  */
/* ------------------------------------------------------------------------- */

function buildSigns(b) {
  for (const s of SIGN_PLACEMENTS) {
    const rotY = facingRotY(s.wall);
    const p = facePoint(s.wall, s.u, 0);
    if (s.board) {
      // hanging wooden board on two iron arms
      const depth = 0.15;
      const c = facePoint(s.wall, s.u, depth);
      // board: box aligned with wall
      if (s.wall.axis === 'z') addBox(b, 'wood', c.x, s.y, c.z, s.w + 0.18, s.h + 0.18, 0.07);
      else addBox(b, 'wood', c.x, s.y, c.z, 0.07, s.h + 0.18, s.w + 0.18);
      // sign face (0.03 proud of board)
      const f = facePoint(s.wall, s.u, depth + 0.04);
      addPlane(b, `flat:${s.key}`, f.x, s.y, f.z, s.w, s.h, { rotY });
      // iron arms + rods
      const top = s.y + s.h / 2 + 0.2;
      const armLen = depth + 0.16;
      for (const du of [-s.w * 0.3, s.w * 0.3]) {
        const armC = facePoint(s.wall, s.u + du, armLen / 2);
        if (s.wall.axis === 'z') addBox(b, 'metal', armC.x, top, armC.z, 0.05, 0.06, armLen + 0.08);
        else addBox(b, 'metal', armC.x, top, armC.z, armLen + 0.08, 0.06, 0.05);
        // vertical rod from arm down to board
        const rodC = facePoint(s.wall, s.u + du, depth + 0.02);
        const rodTop = top;
        const rodBot = s.y + s.h / 2 + 0.08;
        addBox(b, 'metal', rodC.x, (rodTop + rodBot) / 2, rodC.z, 0.035, rodTop - rodBot, 0.035);
      }
      const barC = facePoint(s.wall, s.u, armLen + 0.02);
      if (s.wall.axis === 'z') addBox(b, 'metal', barC.x, top, barC.z, s.w * 0.6 + 0.14, 0.055, 0.055);
      else addBox(b, 'metal', barC.x, top, barC.z, 0.055, 0.055, s.w * 0.6 + 0.14);
      // wall mount plates
      for (const du of [-s.w * 0.3, s.w * 0.3]) {
        const m = facePoint(s.wall, s.u + du, 0.02);
        if (s.wall.axis === 'z') addBox(b, 'metal', m.x, top, m.z, 0.14, 0.16, 0.05);
        else addBox(b, 'metal', m.x, top, m.z, 0.05, 0.16, 0.14);
      }
    } else {
      // painted directly on the wall
      const off = 0.022;
      const f = facePoint(s.wall, s.u, off);
      addPlane(b, `flat:${s.key}`, f.x, s.y, f.z, s.w, s.h, { rotY });
    }
  }
}

function buildAwnings(b) {
  for (const a of AWNING_PLACEMENTS) {
    const { wall, u, width, proj, yTop, yOuter, mat } = a;
    const hyp = Math.hypot(proj, yTop - yOuter);
    const slope = Math.atan2(yTop - yOuter, proj);
    const yMid = (yTop + yOuter) / 2;
    const c = facePoint(wall, u, proj / 2);
    const key = mat; // awningRed / awningTeal
    if (wall.axis === 'z') {
      const rotX = wall.face > 0 ? slope : -slope;
      addBox(b, key, c.x, yMid, c.z, width, 0.055, hyp, { rotX });
      // valance hanging at outer edge
      const v = facePoint(wall, u, proj + 0.02);
      addBox(b, key, v.x, yOuter - 0.11, v.z, width, 0.24, 0.045);
      // wooden struts
      for (const du of [-(width / 2 - 0.32), width / 2 - 0.32]) {
        const p0 = facePoint(wall, u + du, 0.02);
        const p1 = facePoint(wall, u + du, proj - 0.08);
        const zDir = p1.z - p0.z;
        const yDir = yOuter - 0.02 - (yTop - 0.62);
        const len = Math.hypot(zDir, yDir);
        addBox(b, 'woodDark', (p0.x + p1.x) / 2, (yTop - 0.62 + yOuter - 0.02) / 2, (p0.z + p1.z) / 2, 0.07, 0.07, len, {
          rotX: Math.atan2(yDir, zDir),
        });
      }
    } else {
      const rotZ = wall.face > 0 ? -slope : slope;
      addBox(b, key, c.x, yMid, c.z, hyp, 0.055, width, { rotZ, uvSwap: true });
      const v = facePoint(wall, u, proj + 0.02);
      addBox(b, key, v.x, yOuter - 0.11, v.z, 0.045, 0.24, width);
      for (const du of [-(width / 2 - 0.32), width / 2 - 0.32]) {
        const p0 = facePoint(wall, u + du, 0.02);
        const p1 = facePoint(wall, u + du, proj - 0.08);
        const xDir = p1.x - p0.x;
        const yDir = yOuter - 0.02 - (yTop - 0.62);
        const len = Math.hypot(xDir, yDir);
        addBox(b, 'woodDark', (p0.x + p1.x) / 2, (yTop - 0.62 + yOuter - 0.02) / 2, (p0.z + p1.z) / 2, len, 0.07, 0.07, {
          rotZ: Math.atan2(yDir, xDir),
        });
      }
    }
    // support poles (stall awning only)
    if (a.poles) {
      for (const pu of a.poles) {
        const p = facePoint(wall, pu, proj - 0.2);
        addCylinder(b, 'woodDark', p.x, a.poleBase ?? 0, p.z, 0.045, 0.055, yOuter - (a.poleBase ?? 0) + 0.06, { radialSeg: 8 });
      }
    }
  }
}

function buildCarpets(b) {
  for (const c of CARPET_PLACEMENTS) {
    const { wall, u, y0, w, h } = c;
    const p = facePoint(wall, u, 0.06);
    if (wall.axis === 'z') {
      addBox(b, 'carpet', p.x, y0 + h / 2, p.z, w, h, 0.05);
      addCylinderC(b, 'woodDark', p.x, y0 + h + 0.04, p.z, 0.045, 0.045, w + 0.24, { radialSeg: 8, rotZ: Math.PI / 2 });
    } else {
      addBox(b, 'carpet', p.x, y0 + h / 2, p.z, 0.05, h, w);
      addCylinderC(b, 'woodDark', p.x, y0 + h + 0.04, p.z, 0.045, 0.045, w + 0.24, { radialSeg: 8, rotX: Math.PI / 2 });
    }
  }
}

function wallBox(b, key, wall, u0, u1, y0, y1, d0, d1) {
  const depth = d1 - d0;
  const mid = (d0 + d1) / 2;
  if (wall.axis === 'z') {
    addBox(b, key, (u0 + u1) / 2, (y0 + y1) / 2, wall.line + wall.face * mid, u1 - u0, y1 - y0, depth);
  } else {
    addBox(b, key, wall.line + wall.face * mid, (y0 + y1) / 2, (u0 + u1) / 2, depth, y1 - y0, u1 - u0);
  }
}

function buildDoorFronts(b) {
  for (const d of DOOR_FRONT_PLACEMENTS) {
    const { wall, u } = d;
    // closed timber door in a stone surround
    wallBox(b, 'doorWood', wall, u - 0.56, u + 0.56, 0.14, 2.36, -0.1, 0.06);
    wallBox(b, 'stoneTrim', wall, u - 0.78, u - 0.56, 0, 2.36, -0.1, 0.13);
    wallBox(b, 'stoneTrim', wall, u + 0.56, u + 0.78, 0, 2.36, -0.1, 0.13);
    wallBox(b, 'stoneTrim', wall, u - 0.86, u + 0.86, 2.36, 2.62, -0.1, 0.15);
    wallBox(b, 'stoneTrim', wall, u - 0.2, u + 0.2, 2.62, 2.84, -0.1, 0.19);
    // threshold step + iron ring pull
    wallBox(b, 'stoneTrim', wall, u - 0.88, u + 0.88, 0, 0.14, -0.08, 0.22);
    wallBox(b, 'metal', wall, u + 0.26, u + 0.44, 1.08, 1.24, -0.02, 0.1);
    // small carved stone plaque above the lintel
    wallBox(b, 'stoneTrim', wall, u - 0.36, u + 0.36, 2.88, 3.08, -0.06, 0.09);
  }
}

export function buildDecor(b) {
  buildSigns(b);
  buildAwnings(b);
  buildCarpets(b);
  buildDoorFronts(b);
}

export { facePoint, facingRotY };
