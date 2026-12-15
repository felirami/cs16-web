/**
 * Procedural gloved hands / forearms for the first-person viewmodel.
 *
 * Each builder returns a PartBatch in its own local frame; gun builders stamp
 * them into the weapon model with `body.addBatch(hand, x, y, z, rx, ry, rz)`.
 * Local frames:
 *   - grip hands: origin = grip centre, +Y = up along grip, -Z = forward.
 *   - foregrip hand: origin = handguard centre on the support side.
 *   - knife hand: origin = handle centre, blade points -Z, edge down.
 *   - grenade hand: origin = grenade body centre.
 *   - C4 hands: origin = C4 block centre, keypad faces +Z (toward camera).
 *
 * Materials are shared from materials.js. All parts are low-poly capsules,
 * rounded boxes and rods — around 1.2k triangles per hand.
 */

import { PartBatch } from './parts.js';
import { MAT } from './materials.js';

function lerp3(a, b, t) {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
}

/**
 * Add a forearm: glove wrist, darker cuff, strap and a tapering fabric sleeve
 * that runs off toward the elbow (which is intentionally below/off screen).
 */
function addArm(b, wrist, elbow) {
  b.rod(MAT.sleeveCuff, 0.028, 0.032, lerp3(wrist, elbow, 0.0), lerp3(wrist, elbow, 0.17), 10);
  b.rod(MAT.sleeveStrap, 0.0334, 0.034, lerp3(wrist, elbow, 0.11), lerp3(wrist, elbow, 0.165), 10);
  b.rod(MAT.sleeve, 0.0315, 0.044, lerp3(wrist, elbow, 0.15), elbow, 10);
  // A subtle fabric fold where the sleeve bends.
  b.sphere(MAT.sleeve, 0.04, ...lerp3(wrist, elbow, 0.5), 1, 1, 1, 8);
}

function addFinger(b, r, pts, seg = 7) {
  for (let i = 0; i < pts.length - 1; i++) {
    b.capsuleBetween(i === pts.length - 2 ? MAT.gloveFinger : MAT.glove, i === pts.length - 2 ? r * 0.93 : r, pts[i], pts[i + 1], seg);
  }
}

// ---------------------------------------------------------------------------
// Grip hand (pistol grip / rifle grip / dual-elite left hand)
// ---------------------------------------------------------------------------

/**
 * A right (or mirrored left) hand wrapped around a vertical-ish grip.
 * @param {'R'|'L'} side
 * @param {{ arm?: number[] }} [opts] arm = local elbow offset from the wrist
 */
export function makeGripHand(side = 'R', opts = {}) {
  const s = side === 'L' ? -1 : 1;
  const arm = opts.arm || [0.19 * s, -0.34, 0.28];
  const b = new PartBatch();

  // Back of hand / palm on the outer side of the grip.
  b.rbox(MAT.glove, 0.035, 0.084, 0.064, 0.012, 0.037 * s, -0.003, 0.010, 0, 0, 0.08 * s, 1);
  // Knuckle guard / padding on the outer back.
  b.rbox(MAT.glovePad, 0.019, 0.056, 0.048, 0.007, 0.0565 * s, 0.010, 0.008, 0, 0, 0.06 * s, 1);
  // Finger ridge seams across the back of the hand.
  for (let i = 0; i < 3; i++) {
    b.capsuleBetween(MAT.glovePad, 0.0042, [0.050 * s, 0.026 - i * 0.018, 0.022], [0.052 * s, 0.026 - i * 0.018, -0.004], 5);
  }

  // Four fingers wrapping around the front of the grip toward the far side.
  const fy = [0.034, 0.013, -0.009, -0.031];
  const fr = [0.0106, 0.0108, 0.0102, 0.0094];
  for (let i = 0; i < 4; i++) {
    const y = fy[i];
    const r = fr[i];
    const k = 1 - i * 0.04;
    addFinger(b, r, [
      [0.034 * s, y, -0.008],
      [0.028 * s, y - 0.001, -0.039 * k],
      [-0.005 * s, y - 0.002, -0.052 * k],
      [-0.028 * s, y - 0.001, -0.032 * k],
    ]);
  }

  // Thumb wrapping over the top / far side.
  b.capsuleBetween(MAT.glove, 0.013, [0.020 * s, 0.044, 0.024], [-0.004 * s, 0.055, 0.014], 8);
  b.capsuleBetween(MAT.glove, 0.0122, [-0.004 * s, 0.055, 0.014], [-0.028 * s, 0.046, -0.005], 8);

  // Wrist & glove cuff.
  b.capsuleBetween(MAT.glove, 0.0255, [0.033 * s, -0.044, 0.028], [0.046 * s, -0.082, 0.058], 8);
  b.rod(MAT.glovePad, 0.028, 0.0295, [0.038 * s, -0.058, 0.042], [0.046 * s, -0.080, 0.057], 10);

  const wrist = [0.048 * s, -0.086, 0.062];
  const elbow = [wrist[0] + arm[0], wrist[1] + arm[1], wrist[2] + arm[2]];
  addArm(b, wrist, elbow);
  return b;
}

// ---------------------------------------------------------------------------
// Support hand cupping a fore-end / handguard from below-left
// ---------------------------------------------------------------------------

/**
 * Left hand cupping the handguard; local origin = handguard centre.
 * Fingers wrap under and up the far (right) side; thumb rests on the near side.
 */
export function makeForegripHand(opts = {}) {
  const arm = opts.arm || [-0.23, -0.32, 0.30];
  const b = new PartBatch();

  // Palm hugging the lower-left of the handguard.
  b.rbox(MAT.glove, 0.034, 0.062, 0.088, 0.013, -0.041, -0.035, 0.006, 0, 0.05, 0.16, 1);
  b.rbox(MAT.glovePad, 0.02, 0.044, 0.06, 0.007, -0.058, -0.045, 0.006, 0, 0.08, 0.1, 1);
  // Finger ridge seams on the back of the hand.
  for (let i = 0; i < 3; i++) {
    b.capsuleBetween(MAT.glovePad, 0.0042, [-0.060, -0.020 - i * 0.004, 0.028 - i * 0.020], [-0.062, -0.055 - i * 0.004, 0.022 - i * 0.020], 5);
  }

  // Four fingers curling under the handguard from left to right.
  const zs = [-0.040, -0.016, 0.008, 0.031];
  const fr = [0.0106, 0.0108, 0.0102, 0.0094];
  for (let i = 0; i < 4; i++) {
    const z = zs[i];
    const r = fr[i];
    const k = 1 - i * 0.03;
    addFinger(b, r, [
      [-0.038, -0.048, z + 0.004],
      [-0.012, -0.063 * k, z],
      [0.019, -0.059 * k, z - 0.002],
      [0.036, -0.035 * k, z - 0.003],
    ]);
  }

  // Thumb along the near side, pointing forward.
  b.capsuleBetween(MAT.glove, 0.0132, [-0.036, -0.016, 0.044], [-0.052, 0.006, 0.012], 8);
  b.capsuleBetween(MAT.glove, 0.0122, [-0.052, 0.006, 0.012], [-0.048, 0.013, -0.032], 8);

  // Wrist & forearm running down-left toward the bottom-centre of the screen.
  b.capsuleBetween(MAT.glove, 0.0255, [-0.042, -0.062, 0.044], [-0.056, -0.096, 0.070], 8);
  b.rod(MAT.glovePad, 0.028, 0.0295, [-0.047, -0.076, 0.055], [-0.055, -0.094, 0.068], 10);
  const wrist = [-0.059, -0.102, 0.076];
  const elbow = [wrist[0] + arm[0], wrist[1] + arm[1], wrist[2] + arm[2]];
  addArm(b, wrist, elbow);
  return b;
}

// ---------------------------------------------------------------------------
// Knife hand (horizontal handle, blade forward, edge down)
// ---------------------------------------------------------------------------

export function makeKnifeHand(opts = {}) {
  const arm = opts.arm || [0.18, -0.34, 0.28];
  const b = new PartBatch();

  // Palm on the right side of the handle.
  b.rbox(MAT.glove, 0.034, 0.072, 0.088, 0.013, 0.037, -0.006, 0.008, 0, 0, 0.08, 1);
  b.rbox(MAT.glovePad, 0.019, 0.05, 0.058, 0.007, 0.056, -0.010, 0.008, 0, 0, 0.06, 1);
  for (let i = 0; i < 3; i++) {
    b.capsuleBetween(MAT.glovePad, 0.0042, [0.050, 0.016 - i * 0.014, -0.024 + i * 0.006], [0.052, 0.016 - i * 0.014, 0.022], 5);
  }

  // Four fingers wrapping underneath the handle from right to left.
  const zs = [-0.040, -0.018, 0.004, 0.026];
  const fr = [0.0106, 0.0108, 0.0102, 0.0094];
  for (let i = 0; i < 4; i++) {
    const z = zs[i];
    const r = fr[i];
    addFinger(b, r, [
      [0.033, -0.012, z],
      [0.022, -0.040, z],
      [-0.010, -0.044, z + 0.002],
      [-0.028, -0.024, z + 0.003],
    ]);
  }

  // Thumb wrapping over the top of the handle.
  b.capsuleBetween(MAT.glove, 0.013, [0.020, 0.030, 0.046], [-0.002, 0.045, 0.022], 8);
  b.capsuleBetween(MAT.glove, 0.0122, [-0.002, 0.045, 0.022], [-0.026, 0.038, -0.008], 8);

  // Wrist & forearm down-right.
  b.capsuleBetween(MAT.glove, 0.026, [0.036, -0.040, 0.058], [0.046, -0.078, 0.086], 8);
  b.rod(MAT.glovePad, 0.028, 0.0295, [0.040, -0.056, 0.070], [0.046, -0.076, 0.085], 10);
  const wrist = [0.049, -0.084, 0.091];
  const elbow = [wrist[0] + arm[0], wrist[1] + arm[1], wrist[2] + arm[2]];
  addArm(b, wrist, elbow);
  return b;
}

// ---------------------------------------------------------------------------
// Grenade hand (cupping a grenade body)
// ---------------------------------------------------------------------------

export function makeGrenadeHand(opts = {}) {
  const arm = opts.arm || [0.19, -0.34, 0.28];
  const b = new PartBatch();

  // Palm on the right side of the grenade body.
  b.rbox(MAT.glove, 0.034, 0.082, 0.07, 0.013, 0.041, -0.012, 0.012, 0, 0, 0.1, 1);
  b.rbox(MAT.glovePad, 0.019, 0.05, 0.048, 0.007, 0.060, 0.004, 0.006, 0, 0, 0.07, 1);

  // Four fingers wrapped around the front of the body.
  const fy = [0.030, 0.008, -0.014, -0.036];
  const fr = [0.0106, 0.0108, 0.0102, 0.0094];
  for (let i = 0; i < 4; i++) {
    const y = fy[i];
    const r = fr[i];
    addFinger(b, r, [
      [0.037, y, -0.006],
      [0.029, y - 0.001, -0.036],
      [-0.005, y - 0.002, -0.046],
      [-0.031, y - 0.001, -0.027],
    ]);
  }

  // Thumb on the upper-left near the fuse.
  b.capsuleBetween(MAT.glove, 0.013, [0.022, 0.047, 0.028], [-0.004, 0.058, 0.016], 8);
  b.capsuleBetween(MAT.glove, 0.0122, [-0.004, 0.058, 0.016], [-0.030, 0.046, -0.004], 8);

  // Wrist & forearm down-right.
  b.capsuleBetween(MAT.glove, 0.0255, [0.038, -0.052, 0.036], [0.049, -0.090, 0.066], 8);
  b.rod(MAT.glovePad, 0.028, 0.0295, [0.042, -0.066, 0.050], [0.049, -0.088, 0.065], 10);
  const wrist = [0.051, -0.094, 0.070];
  const elbow = [wrist[0] + arm[0], wrist[1] + arm[1], wrist[2] + arm[2]];
  addArm(b, wrist, elbow);
  return b;
}

// ---------------------------------------------------------------------------
// C4 hands (both hands gripping the block from the lower corners)
// ---------------------------------------------------------------------------

function makeC4SingleHand(side = 'R') {
  const s = side === 'R' ? 1 : -1;
  const b = new PartBatch();
  // Palm behind/outside the block edge.
  b.rbox(MAT.glove, 0.036, 0.088, 0.07, 0.013, 0.108 * s, -0.018, 0.01, 0, 0, -0.12 * s, 1);
  b.rbox(MAT.glovePad, 0.02, 0.054, 0.05, 0.007, 0.126 * s, -0.02, 0.026, 0, 0, -0.08 * s, 1);
  // Fingers wrapping around the front face from the outer edge inward.
  const fy = [0.026, 0.004, -0.018, -0.040];
  const fr = [0.0104, 0.0106, 0.0102, 0.0094];
  for (let i = 0; i < 4; i++) {
    const y = fy[i];
    const r = fr[i];
    addFinger(b, r, [
      [0.112 * s, y, 0.040],
      [0.104 * s, y, 0.062],
      [0.078 * s, y - 0.002, 0.070],
      [0.056 * s, y - 0.002, 0.058],
    ]);
  }
  // Thumb hooked onto the front lower edge.
  b.capsuleBetween(MAT.glove, 0.013, [0.098 * s, -0.052, 0.048], [0.072 * s, -0.070, 0.066], 8);
  b.capsuleBetween(MAT.glove, 0.012, [0.072 * s, -0.070, 0.066], [0.046 * s, -0.066, 0.060], 8);
  // Wrist/forearm off the bottom corner.
  b.capsuleBetween(MAT.glove, 0.026, [0.108 * s, -0.066, 0.044], [0.120 * s, -0.102, 0.072], 8);
  b.rod(MAT.glovePad, 0.028, 0.0295, [0.112 * s, -0.080, 0.056], [0.120 * s, -0.100, 0.070], 10);
  const wrist = [0.123 * s, -0.106, 0.076];
  const arm = [0.11 * s, -0.34, 0.28];
  const elbow = [wrist[0] + arm[0], wrist[1] + arm[1], wrist[2] + arm[2]];
  addArm(b, wrist, elbow);
  return b;
}

/** Both hands holding a C4 block; local origin = block centre. */
export function makeC4Hands(opts = {}) {
  const b = new PartBatch();
  const r = makeC4SingleHand('R');
  const l = makeC4SingleHand('L');
  const dx = opts.dx ?? 0;
  const dy = opts.dy ?? 0;
  b.addBatch(r, dx, dy, 0);
  b.addBatch(l, dx, dy, 0);
  return b;
}
