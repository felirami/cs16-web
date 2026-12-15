/**
 * Procedural weapon geometry for all 28 CS 1.6 weapons.
 *
 * Weapon space conventions (shared by viewmodel + world models):
 *   +X = right, +Y = up, −Z = forward (muzzle). Units are metres.
 *   - Long guns / pistols: origin is at the bore axis just above the trigger.
 *   - Knife: origin at the handle centre, blade forward (−Z), edge down.
 *   - Grenades: origin at the grenade body centre.
 *   - C4: origin at the block centre, keypad facing +Z (toward the camera).
 *
 * Each builder accepts `world` (skip gloved hands, skip viewmodel-only extras)
 * and returns a descriptor consumed by models.js:
 *   { body, mags[], bolt|null, suppressor|null, worldSuppressor, fireParts[],
 *     grenade|null, muzzles[], muzzleSuppressed, flashScale, kick, reload, pose }
 *
 * Poses & animation constants were tuned by rendering every weapon at 16:9 and
 * 16:10; the weapon sits in the lower-right without touching the crosshair.
 */

import * as THREE from 'three';
import { PartBatch } from './parts.js';
import { MAT } from './materials.js';
import {
  makeGripHand,
  makeForegripHand,
  makeKnifeHand,
  makeGrenadeHand,
  makeC4Hands,
} from './hands.js';

const PI = Math.PI;

// ---------------------------------------------------------------------------
// Base viewmodel poses (camera space: camera at origin looking down −Z)
// ---------------------------------------------------------------------------

const POSES = {
  rifle: { pos: [0.34, -0.15, -0.66], rot: [0.012, 0.055, 0.03] },
  smg: { pos: [0.335, -0.147, -0.66], rot: [0.012, 0.06, 0.03] },
  pistol: { pos: [0.24, -0.098, -0.48], rot: [0.018, 0.06, 0.02] },
  sniper: { pos: [0.335, -0.15, -0.65], rot: [0.012, 0.055, 0.03] },
  shotgun: { pos: [0.338, -0.15, -0.65], rot: [0.012, 0.06, 0.03] },
  mg: { pos: [0.338, -0.15, -0.65], rot: [0.012, 0.055, 0.03] },
  dual: { pos: [0.175, -0.095, -0.52], rot: [0.02, 0.0, 0.015] },
  knife: { pos: [0.27, -0.15, -0.5], rot: [0.1, 0.32, 0.22] },
  grenade: { pos: [0.285, -0.145, -0.56], rot: [0.02, 0.16, 0.05] },
  c4: { pos: [0.215, -0.13, -0.58], rot: [0.06, -0.1, 0.03] },
};

// ---------------------------------------------------------------------------
// Small builder helpers
// ---------------------------------------------------------------------------

const _tmpObj = new THREE.Object3D();
/** Transform a point by an Object3D-style (pos, rot) pair. */
function xform(pos, rot, p) {
  _tmpObj.position.set(pos[0], pos[1], pos[2]);
  _tmpObj.rotation.set(rot[0], rot[1], rot[2]);
  _tmpObj.updateMatrix();
  const v = new THREE.Vector3(p[0], p[1], p[2]).applyMatrix4(_tmpObj.matrix);
  return [v.x, v.y, v.z];
}

/** Stamp a gloved grip hand onto a gun body. */
function gripHand(body, side, pos, rot = [-0.28, 0, 0], opts = {}) {
  body.addBatch(makeGripHand(side, opts), pos[0], pos[1], pos[2], rot[0], rot[1] || 0, rot[2] || 0);
}

/** Stamp the support hand onto a handguard. */
function foreHand(body, pos, rot = [0, 0, 0], opts = {}) {
  body.addBatch(makeForegripHand(opts), pos[0], pos[1], pos[2], rot[0], rot[1] || 0, rot[2] || 0);
}

/** Trigger guard ring + trigger blade (ring lies in the YZ plane). */
function addTriggerGuard(
  b,
  { x = 0, y = -0.044, z = 0.006, R = 0.019, tube = 0.0034, mat = MAT.steelDark, triggerMat = MAT.steelMid, trigger = true } = {},
) {
  b.torus(mat, R, tube, x, y, z, 0, PI / 2, 0, 12, 6);
  if (trigger) b.box(triggerMat, 0.006, 0.022, 0.007, x, y + R * 0.42, z + 0.002, 0.34, 0, 0);
}

/** Front sight: base + post + protective ears. */
function addFrontSight(
  b,
  x,
  y,
  z,
  { h = 0.028, mat = MAT.steelDark, w = 0.02, base = 0.012, ears = true, post = true } = {},
) {
  b.box(mat, w, base, 0.024, x, y + base / 2, z);
  if (post) b.cylY(MAT.steelMid, 0.0032, h, x, y + base + h / 2, z, 6);
  if (ears) {
    b.box(mat, 0.0035, h * 0.95, 0.01, x - w * 0.42, y + base + h * 0.46, z);
    b.box(mat, 0.0035, h * 0.95, 0.01, x + w * 0.42, y + base + h * 0.46, z);
  }
}

/** Rear notch sight. */
function addRearSight(b, x, y, z, { mat = MAT.steelDark, w = 0.024, h = 0.014, d = 0.02 } = {}) {
  b.box(mat, w, h * 0.55, d, x, y + h * 0.275, z);
  b.box(mat, w * 0.28, h, d * 0.8, x - w * 0.34, y + h * 0.6, z);
  b.box(mat, w * 0.28, h, d * 0.8, x + w * 0.34, y + h * 0.6, z);
}

/**
 * Scope assembly: tube + objective bell + eyepiece + glass + turrets + mounts.
 * `z` is the tube centre, `y` the optical axis height; `mountY` is the rail
 * height the ring mounts bolt down to.
 */
function addScope(
  b,
  { z = 0, y = 0.11, len = 0.28, r = 0.024, frontR = 0.032, rearR = 0.03, mountY = null, mounts = null, mat = MAT.scopeBody } = {},
) {
  const frontZ = z - len * 0.5;
  const rearZ = z + len * 0.5;
  // Main tube.
  b.cylZ(mat, r, len * 0.64, 0, y, z, 14);
  // Objective bell (front) & eyepiece (rear).
  b.cylZ(mat, r * 1.06, len * 0.24, 0, y, frontZ + len * 0.12, 14, frontR);
  b.cylZ(mat, r * 1.08, len * 0.2, 0, y, rearZ - len * 0.1, 14, rearR);
  // Glass: protrudes a hair so it never z-fights with the tube end caps.
  b.cylZ(MAT.lens, frontR * 0.84, 0.005, 0, y, frontZ - 0.0015, 14);
  b.cylZ(MAT.lens, rearR * 0.84, 0.005, 0, y, rearZ + 0.0015, 14);
  // Turrets.
  b.cylY(mat, 0.0115, 0.026, 0, y + r + 0.008, z + len * 0.04, 10);
  b.cylX(mat, 0.0105, 0.024, r + 0.008, y, z + len * 0.04, 10);
  b.cylX(mat, 0.008, 0.02, -(r + 0.006), y, z + len * 0.04, 10);
  // Ring mounts + posts down to the rail.
  const mzs = mounts || [z - len * 0.27, z + len * 0.27];
  for (const mz of mzs) {
    b.cylZ(MAT.scopeRing, r * 1.28, 0.028, 0, y, mz, 14);
    if (mountY !== null) {
      const h = Math.max(0.008, y - r - mountY);
      b.box(MAT.scopeRing, 0.02, h + 0.012, 0.032, 0, mountY + h / 2, mz);
      b.box(MAT.scopeRing, 0.034, 0.012, 0.04, 0, mountY + 0.005, mz);
    }
  }
}

/** Common return-shape defaults. */
function finish(id, spec) {
  const pose = spec.pose || POSES.rifle;
  return {
    id,
    body: spec.body || new PartBatch(),
    mags: spec.mags || [],
    bolt: spec.bolt || null,
    suppressor: spec.suppressor || null,
    worldSuppressor: !!spec.worldSuppressor,
    fireParts: spec.fireParts || [],
    grenade: spec.grenade || null,
    muzzles: spec.muzzles || [spec.muzzle || [0, 0.01, -0.5]],
    muzzleSuppressed: spec.muzzleSuppressed || null,
    flashScale: spec.flashScale ?? 0.2,
    kick: {
      back: 0.032,
      up: 0.046,
      side: 0.028,
      roll: 0.034,
      impulse: 11,
      flashTime: 0.055,
      ...(spec.kick || {}),
    },
    reload: { dip: 0.1, tilt: 0.34, ...(spec.reload || {}) },
    pose: { pos: pose.pos.slice(), rot: pose.rot.slice() },
  };
}

// ===========================================================================
// MELEE
// ===========================================================================

function buildKnife(world) {
  const b = new PartBatch();

  // Handle (black rubber with grooves) + pommel.
  b.cylZ(MAT.rubber, 0.0155, 0.112, 0, 0, 0.032, 10);
  b.sphere(MAT.rubber, 0.0165, 0, 0, 0.088, 1, 1, 0.85, 8);
  b.cylZ(MAT.steelDark, 0.0175, 0.012, 0, 0, 0.097, 10);
  for (let i = 0; i < 4; i++) b.cylZ(MAT.darkPoly, 0.0172, 0.007, 0, 0, 0.0 + i * 0.018, 10);
  // Cross guard.
  b.box(MAT.steelDark, 0.021, 0.06, 0.013, 0, 0, -0.03);
  b.box(MAT.steelMid, 0.022, 0.012, 0.015, 0, 0.022, -0.03);

  // Clip-point blade: thin side-profile extrusion, edge down.
  b.profile(
    MAT.knifeBlade,
    [
      [0.0, 0.018], [0.075, 0.021], [0.15, 0.019], [0.195, 0.011],
      [0.228, 0.0], [0.2, -0.01], [0.15, -0.021], [0.07, -0.027],
      [0.01, -0.021], [0.0, -0.012],
    ],
    0.006,
    0,
    0,
    -0.036,
    { bevel: 0.0012 },
  );
  // Bright sharpened edge strip (slightly proud of the blade sides).
  b.profile(
    MAT.knifeEdge,
    [
      [0.03, -0.018], [0.2, -0.006], [0.226, -0.001], [0.15, -0.022],
      [0.07, -0.027], [0.03, -0.023],
    ],
    0.0068,
    0,
    0,
    -0.036,
    {},
  );
  // Spine serrations near the guard + fuller groove.
  for (let i = 0; i < 4; i++) b.box(MAT.steelDark, 0.0078, 0.006, 0.008, 0, 0.017, -0.058 - i * 0.011);
  b.box(MAT.steelDark, 0.0068, 0.0035, 0.09, 0, 0.003, -0.115);

  if (!world) {
    b.addBatch(makeKnifeHand(), 0, 0, 0.032, 0, 0, 0);
  }

  return finish('knife', {
    body: b,
    pose: POSES.knife,
    muzzles: [[0, 0, -0.26]],
    flashScale: 0,
    kick: { back: 0.02, up: 0.02, side: 0.02, roll: 0.02, impulse: 6, flashTime: 0 },
    reload: { dip: 0.08, tilt: 0.3 },
  });
}

// ===========================================================================
// PISTOLS
// ===========================================================================

function buildGlock18(world) {
  const b = new PartBatch();

  // Slide (reciprocating, in its own batch).
  const slide = new PartBatch();
  slide.box(MAT.steelDark, 0.028, 0.035, 0.176, 0, 0.02, -0.004);
  slide.box(MAT.steel, 0.022, 0.006, 0.16, 0, 0.04, -0.004); // flat top strip
  for (let i = 0; i < 6; i++) slide.box(MAT.steelMid, 0.03, 0.027, 0.005, 0, 0.02, 0.068 - i * 0.01);
  slide.box(MAT.steelDark, 0.007, 0.008, 0.01, 0, 0.045, 0.078); // rear sight
  slide.box(MAT.steelDark, 0.005, 0.007, 0.012, 0, 0.045, -0.084); // front sight
  slide.box(MAT.steelDark, 0.009, 0.018, 0.05, 0.0145, 0.022, 0.005); // ejection port hint

  // Frame + squared trigger guard.
  b.box(MAT.blackPoly, 0.028, 0.036, 0.16, 0, -0.014, 0.0);
  b.box(MAT.darkPoly, 0.025, 0.016, 0.05, 0, -0.034, -0.068); // accessory rail
  b.box(MAT.blackPoly, 0.023, 0.009, 0.062, 0, -0.056, 0.015); // guard bottom
  b.box(MAT.blackPoly, 0.023, 0.034, 0.009, 0, -0.038, -0.018); // guard front
  b.box(MAT.steelMid, 0.006, 0.022, 0.007, 0, -0.036, 0.004, 0.32, 0, 0); // trigger
  b.cylX(MAT.steelMid, 0.005, 0.03, 0, -0.028, 0.032, 8); // slide stop bar
  // Grip with finger grooves.
  b.rbox(MAT.blackPoly, 0.033, 0.102, 0.052, 0.013, 0, -0.075, 0.052, -0.24, 0, 0, 1);
  for (let i = 0; i < 3; i++) b.capsuleBetween(MAT.darkPoly, 0.006, [-0.014, -0.05 - i * 0.024, 0.036], [0.014, -0.05 - i * 0.024, 0.036], 6);
  // Barrel + muzzle.
  b.cylZ(MAT.steelMid, 0.0072, 0.03, 0, 0.013, -0.1, 12);
  b.cylZ(MAT.steelDark, 0.006, 0.006, 0, 0.013, -0.115, 10);
  // Magazine (long 20-round, separate).
  const mag = new PartBatch();
  mag.box(MAT.greyPoly, 0.024, 0.098, 0.036, 0, -0.048, 0);
  mag.box(MAT.steelDark, 0.03, 0.014, 0.046, 0, -0.104, 0);
  mag.box(MAT.darkPoly, 0.027, 0.012, 0.04, 0, -0.004, 0);

  if (!world) gripHand(b, 'R', [0, -0.075, 0.052], [-0.24, 0, 0]);

  return finish('glock18', {
    body: b,
    bolt: { batch: slide, pos: [0, 0, 0], travel: 0.032 },
    mags: [{ batch: mag, pos: [0, -0.036, 0.052], rot: [-0.24, 0, 0] }],
    muzzles: [[0, 0.013, -0.122]],
    pose: POSES.pistol,
    flashScale: 0.1,
    kick: { back: 0.024, up: 0.048, side: 0.026, roll: 0.03, impulse: 8.2, flashTime: 0.048 },
    reload: { dip: 0.085, tilt: 0.36 },
  });
}

function buildUSP(world) {
  const b = new PartBatch();

  // Slide (reciprocating).
  const slide = new PartBatch();
  slide.box(MAT.steelDark, 0.027, 0.035, 0.172, 0, 0.019, -0.006);
  slide.box(MAT.steelDark, 0.021, 0.007, 0.155, 0, 0.041, -0.006);
  for (let i = 0; i < 6; i++) slide.box(MAT.steelMid, 0.029, 0.028, 0.005, 0, 0.019, 0.066 - i * 0.01);
  slide.box(MAT.steelDark, 0.008, 0.009, 0.012, 0, 0.048, 0.074);
  slide.box(MAT.steelDark, 0.006, 0.008, 0.013, 0, 0.048, -0.083);
  slide.box(MAT.steelDark, 0.009, 0.016, 0.045, 0.014, 0.02, -0.005);

  // Frame.
  b.box(MAT.blackPoly, 0.027, 0.031, 0.158, 0, -0.015, 0.002);
  b.box(MAT.blackPoly, 0.02, 0.013, 0.07, 0, -0.035, -0.052);
  b.box(MAT.steelDark, 0.012, 0.012, 0.014, 0, -0.036, -0.008);
  addTriggerGuard(b, { y: -0.048, z: 0.006, R: 0.019, tube: 0.0036 });
  // Grip with textured panels.
  b.rbox(MAT.blackPoly, 0.033, 0.108, 0.05, 0.013, 0, -0.078, 0.052, -0.26, 0, 0, 1);
  b.box(MAT.darkPoly, 0.035, 0.062, 0.036, 0, -0.075, 0.053, -0.26, 0, 0);
  // Hammer + barrel.
  b.box(MAT.steelDark, 0.012, 0.022, 0.01, 0, 0.016, 0.088, 0.35, 0, 0);
  b.cylZ(MAT.steelMid, 0.0078, 0.036, 0, 0.012, -0.099, 12);
  b.cylZ(MAT.steelDark, 0.0062, 0.007, 0, 0.012, -0.119, 10);

  // Detachable suppressor (hidden by default; toggled via setSuppressed).
  const sup = new PartBatch();
  sup.cylZ(MAT.steelDark, 0.0185, 0.15, 0, 0.012, -0.176, 14);
  sup.cylZ(MAT.steelMid, 0.0205, 0.018, 0, 0.012, -0.106, 14);
  sup.cylZ(MAT.steelMid, 0.0198, 0.016, 0, 0.012, -0.247, 14);
  for (let i = 0; i < 4; i++) sup.cylZ(MAT.steel, 0.0194, 0.007, 0, 0.012, -0.138 - i * 0.028, 12);
  sup.cylZ(MAT.steelDark, 0.015, 0.005, 0, 0.012, -0.255, 12);

  // Magazine.
  const mag = new PartBatch();
  mag.box(MAT.greyPoly, 0.024, 0.088, 0.036, 0, -0.044, 0);
  mag.box(MAT.steelDark, 0.03, 0.012, 0.045, 0, -0.092, 0);
  mag.box(MAT.darkPoly, 0.026, 0.012, 0.04, 0, -0.004, 0);

  if (!world) gripHand(b, 'R', [0, -0.078, 0.052], [-0.26, 0, 0]);

  return finish('usp', {
    body: b,
    bolt: { batch: slide, pos: [0, 0, 0], travel: 0.031 },
    mags: [{ batch: mag, pos: [0, -0.041, 0.05], rot: [-0.26, 0, 0] }],
    suppressor: { batch: sup, pos: [0, 0, 0] },
    muzzles: [[0, 0.012, -0.124]],
    muzzleSuppressed: [0, 0.012, -0.262],
    pose: POSES.pistol,
    flashScale: 0.105,
    kick: { back: 0.026, up: 0.05, side: 0.026, roll: 0.03, impulse: 9.2, flashTime: 0.05 },
    reload: { dip: 0.085, tilt: 0.36 },
  });
}

function buildP228(world) {
  const b = new PartBatch();

  const slide = new PartBatch();
  slide.box(MAT.steelMid, 0.026, 0.032, 0.158, 0, 0.018, -0.002);
  slide.box(MAT.steelLight, 0.02, 0.006, 0.14, 0, 0.037, -0.002);
  for (let i = 0; i < 5; i++) slide.box(MAT.steel, 0.028, 0.025, 0.005, 0, 0.018, 0.062 - i * 0.01);
  slide.box(MAT.steelDark, 0.008, 0.008, 0.011, 0, 0.042, 0.068);
  slide.box(MAT.steelDark, 0.006, 0.008, 0.012, 0, 0.042, -0.075);
  slide.box(MAT.steelDark, 0.009, 0.015, 0.04, 0.0135, 0.018, 0.0);

  b.box(MAT.blackPoly, 0.026, 0.029, 0.145, 0, -0.014, 0.004);
  b.box(MAT.darkPoly, 0.02, 0.012, 0.05, 0, -0.032, -0.045);
  addTriggerGuard(b, { y: -0.045, z: 0.006, R: 0.018, tube: 0.0034 });
  b.rbox(MAT.blackPoly, 0.032, 0.1, 0.048, 0.012, 0, -0.073, 0.05, -0.26, 0, 0, 1);
  b.box(MAT.darkPoly, 0.034, 0.056, 0.034, 0, -0.07, 0.051, -0.26, 0, 0);
  b.box(MAT.steelDark, 0.011, 0.022, 0.01, 0, 0.014, 0.084, 0.35, 0, 0);
  b.cylZ(MAT.steel, 0.0076, 0.034, 0, 0.012, -0.094, 12);
  b.cylZ(MAT.steelDark, 0.006, 0.006, 0, 0.012, -0.112, 10);

  const mag = new PartBatch();
  mag.box(MAT.greyPoly, 0.024, 0.086, 0.036, 0, -0.043, 0);
  mag.box(MAT.steelDark, 0.03, 0.012, 0.045, 0, -0.09, 0);

  if (!world) gripHand(b, 'R', [0, -0.073, 0.05], [-0.26, 0, 0]);

  return finish('p228', {
    body: b,
    bolt: { batch: slide, pos: [0, 0, 0], travel: 0.03 },
    mags: [{ batch: mag, pos: [0, -0.039, 0.049], rot: [-0.26, 0, 0] }],
    muzzles: [[0, 0.012, -0.118]],
    pose: POSES.pistol,
    flashScale: 0.11,
    kick: { back: 0.028, up: 0.052, side: 0.027, roll: 0.032, impulse: 9.8, flashTime: 0.05 },
    reload: { dip: 0.085, tilt: 0.36 },
  });
}

function buildDeagle(world) {
  const b = new PartBatch();

  // Big chrome slide + top rib.
  const slide = new PartBatch();
  slide.rbox(MAT.chrome, 0.032, 0.044, 0.19, 0.006, 0, 0.023, -0.014, 0, 0, 0, 1);
  slide.box(MAT.chrome, 0.021, 0.012, 0.2, 0, 0.05, -0.014);
  slide.box(MAT.steelLight, 0.014, 0.006, 0.16, 0, 0.059, -0.014);
  for (let i = 0; i < 5; i++) slide.box(MAT.steelMid, 0.034, 0.034, 0.006, 0, 0.023, 0.062 - i * 0.011);
  slide.box(MAT.steelDark, 0.008, 0.012, 0.012, 0, 0.062, 0.062); // rear sight
  slide.box(MAT.steelDark, 0.006, 0.01, 0.014, 0, 0.062, -0.1); // front sight
  slide.box(MAT.steelDark, 0.01, 0.022, 0.058, 0.0155, 0.028, 0.0); // ejection port
  slide.box(MAT.steelMid, 0.006, 0.009, 0.06, -0.017, 0.022, 0.018); // slide release

  // Big fixed barrel + muzzle.
  b.cylZ(MAT.chrome, 0.0125, 0.075, 0, 0.021, -0.118, 14);
  b.cylZ(MAT.steelDark, 0.0085, 0.008, 0, 0.021, -0.154, 12);
  b.box(MAT.chrome, 0.024, 0.018, 0.09, 0, 0.008, -0.1);
  // Frame.
  b.box(MAT.steelLight, 0.03, 0.03, 0.165, 0, -0.014, 0.006);
  b.box(MAT.steelDark, 0.022, 0.014, 0.08, 0, -0.033, -0.06);
  addTriggerGuard(b, { y: -0.05, z: 0.006, R: 0.022, tube: 0.004 });
  // Chunky rubber grip with finger grooves.
  b.rbox(MAT.blackPoly, 0.036, 0.115, 0.056, 0.014, 0, -0.08, 0.052, -0.26, 0, 0, 1);
  b.box(MAT.darkPoly, 0.038, 0.07, 0.04, 0, -0.078, 0.054, -0.26, 0, 0);
  for (let i = 0; i < 3; i++) b.capsuleBetween(MAT.rubber, 0.0065, [-0.016, -0.052 - i * 0.026, 0.036], [0.016, -0.052 - i * 0.026, 0.036], 6);
  // Hammer + safety.
  b.box(MAT.steelDark, 0.01, 0.02, 0.011, 0, 0.034, 0.088, 0.35, 0, 0);
  b.cylX(MAT.steelMid, 0.006, 0.036, 0, -0.012, 0.055, 8);

  // 7-round magazine.
  const mag = new PartBatch();
  mag.box(MAT.greyPoly, 0.026, 0.092, 0.038, 0, -0.046, 0);
  mag.box(MAT.steelDark, 0.032, 0.014, 0.048, 0, -0.096, 0);

  if (!world) gripHand(b, 'R', [0, -0.08, 0.052], [-0.26, 0, 0]);

  return finish('deagle', {
    body: b,
    bolt: { batch: slide, pos: [0, 0, 0], travel: 0.038 },
    mags: [{ batch: mag, pos: [0, -0.041, 0.051], rot: [-0.26, 0, 0] }],
    muzzles: [[0, 0.021, -0.16]],
    pose: POSES.pistol,
    flashScale: 0.15,
    kick: { back: 0.05, up: 0.1, side: 0.045, roll: 0.055, impulse: 16.5, flashTime: 0.07 },
    reload: { dip: 0.095, tilt: 0.38 },
  });
}

/** Beretta 92 used by Dual Elites (built in a local pistol frame). */
function addBeretta(b) {
  // Open-top slide: two side rails + rear block, exposed barrel.
  b.cylZ(MAT.steel, 0.0085, 0.145, 0, 0.019, -0.04, 12);
  b.cylZ(MAT.steelDark, 0.0062, 0.008, 0, 0.019, -0.115, 10);
  b.box(MAT.steelLight, 0.008, 0.03, 0.15, -0.012, 0.021, -0.006);
  b.box(MAT.steelLight, 0.008, 0.03, 0.15, 0.012, 0.021, -0.006);
  b.box(MAT.steelLight, 0.03, 0.016, 0.078, 0, 0.038, 0.045);
  b.box(MAT.steelLight, 0.03, 0.03, 0.026, 0, 0.024, 0.075);
  for (let i = 0; i < 5; i++) b.box(MAT.steelMid, 0.032, 0.026, 0.005, 0, 0.022, 0.064 - i * 0.009);
  b.box(MAT.steelDark, 0.008, 0.008, 0.012, 0, 0.048, 0.07); // rear sight
  b.box(MAT.steelDark, 0.006, 0.008, 0.013, 0, 0.038, -0.084); // front sight
  b.box(MAT.steelDark, 0.01, 0.016, 0.04, 0.014, 0.022, 0.0); // ejection port
  // Frame.
  b.box(MAT.blackPoly, 0.027, 0.03, 0.15, 0, -0.013, 0.004);
  b.box(MAT.darkPoly, 0.02, 0.012, 0.052, 0, -0.032, -0.05);
  addTriggerGuard(b, { y: -0.046, z: 0.006, R: 0.019, tube: 0.0035 });
  b.box(MAT.steelMid, 0.006, 0.024, 0.008, 0, -0.042, 0.0, 0.3, 0, 0);
  // Grip + hammer.
  b.rbox(MAT.blackPoly, 0.033, 0.102, 0.05, 0.013, 0, -0.075, 0.05, -0.26, 0, 0, 1);
  b.box(MAT.darkPoly, 0.035, 0.06, 0.036, 0, -0.072, 0.051, -0.26, 0, 0);
  b.box(MAT.steelDark, 0.012, 0.02, 0.01, 0, 0.016, 0.09, 0.35, 0, 0);
  b.cylZ(MAT.steelDark, 0.006, 0.006, 0, 0.012, -0.118, 10);
}

function buildElites(world) {
  if (world) {
    // World model: a single Beretta (a bot holds one pistol in its right hand).
    const b = new PartBatch();
    addBeretta(b);
    return finish('elites', {
      body: b,
      muzzles: [[0, 0.019, -0.118]],
      pose: POSES.pistol,
      flashScale: 0.16,
      kick: { back: 0.028, up: 0.05, side: 0.028, roll: 0.032, impulse: 9.8, flashTime: 0.05 },
      reload: { dip: 0.085, tilt: 0.36 },
    });
  }

  const posR = [0.086, 0.012, 0.0];
  const rotR = [0.03, 0.16, -0.04];
  const posL = [-0.096, 0.0, 0.02];
  const rotL = [0.04, 0.36, 0.08];

  const bR = new PartBatch();
  addBeretta(bR);
  bR.addBatch(makeGripHand('R'), 0, -0.075, 0.05, -0.26, 0, 0);

  const bL = new PartBatch();
  addBeretta(bL);
  bL.addBatch(makeGripHand('L'), 0, -0.075, 0.05, -0.26, 0, 0);

  const mLocal = [0, 0.019, -0.12];
  return finish('elites', {
    body: new PartBatch(),
    fireParts: [
      { batch: bR, pos: posR, rot: rotR },
      { batch: bL, pos: posL, rot: rotL },
    ],
    muzzles: [xform(posR, rotR, mLocal), xform(posL, rotL, mLocal)],
    pose: POSES.dual,
    flashScale: 0.105,
    kick: { back: 0.03, up: 0.052, side: 0.03, roll: 0.034, impulse: 10, flashTime: 0.05 },
    reload: { dip: 0.1, tilt: 0.36 },
  });
}

// ===========================================================================
// SHOTGUNS
// ===========================================================================

function buildM3(world) {
  const b = new PartBatch();

  // Receiver.
  b.box(MAT.steelDark, 0.046, 0.072, 0.22, 0, 0.0, 0.02);
  b.rbox(MAT.steel, 0.044, 0.03, 0.2, 0.012, 0, 0.036, 0.02, 0, 0, 0, 1);
  // Barrel + magazine tube.
  b.cylZ(MAT.barrel, 0.0115, 0.5, 0, 0.0, -0.47, 12);
  b.cylZ(MAT.steelDark, 0.0125, 0.46, 0, -0.028, -0.44, 10);
  b.cylZ(MAT.steelMid, 0.0145, 0.022, 0, -0.028, -0.665, 10); // tube cap
  // Barrel clamp + bead.
  b.box(MAT.steelDark, 0.036, 0.064, 0.02, 0, -0.014, -0.645);
  b.sphere(MAT.accentWhite, 0.0045, 0, 0.014, -0.712, 1, 1, 1, 6);
  // Ribbed pump fore-end.
  b.rbox(MAT.greyPoly, 0.052, 0.05, 0.17, 0.015, 0, -0.032, -0.275, 0, 0, 0, 1);
  for (let i = 0; i < 5; i++) b.box(MAT.blackPoly, 0.054, 0.01, 0.013, 0, -0.032, -0.218 - i * 0.028);
  b.box(MAT.blackPoly, 0.05, 0.03, 0.05, 0, -0.052, -0.36);
  // Synthetic stock with a wrist/grip.
  b.rbox(MAT.greyPoly, 0.036, 0.086, 0.052, 0.013, 0, -0.072, 0.105, -0.34, 0, 0, 1);
  b.rbox(MAT.greyPoly, 0.042, 0.082, 0.25, 0.016, 0, -0.062, 0.285, 0.17, 0, 0, 1);
  b.box(MAT.blackPoly, 0.044, 0.03, 0.16, 0, -0.024, 0.3, 0.17, 0, 0);
  b.box(MAT.rubber, 0.046, 0.108, 0.02, 0, -0.093, 0.41, 0.17, 0, 0);
  addTriggerGuard(b, { y: -0.05, z: 0.035, R: 0.022, tube: 0.0038 });
  // Ejection port + loading gate hints on the right.
  b.box(MAT.steelDark, 0.008, 0.026, 0.07, 0.026, 0.01, 0.03);

  if (!world) {
    gripHand(b, 'R', [0, -0.072, 0.105], [-0.34, 0, 0]);
    foreHand(b, [0, -0.032, -0.275]);
  }

  return finish('m3', {
    body: b,
    muzzles: [[0, 0.0, -0.722]],
    pose: POSES.shotgun,
    flashScale: 0.31,
    kick: { back: 0.058, up: 0.075, side: 0.042, roll: 0.052, impulse: 17.5, flashTime: 0.075 },
    reload: { dip: 0.12, tilt: 0.34 },
  });
}

function buildXM1014(world) {
  const b = new PartBatch();

  // Receiver + top rail.
  b.rbox(MAT.parkerized, 0.048, 0.074, 0.23, 0.012, 0, 0.0, 0.02, 0, 0, 0, 1);
  b.box(MAT.steelDark, 0.05, 0.02, 0.13, 0, 0.046, 0.03);
  b.box(MAT.steelDark, 0.01, 0.026, 0.1, 0.026, -0.01, 0.03);
  // Barrel with vented heat shield + magazine tube.
  b.cylZ(MAT.barrel, 0.0115, 0.46, 0, 0.0, -0.44, 12);
  b.cylZ(MAT.parkerized, 0.019, 0.27, 0, 0.0, -0.37, 12);
  for (let i = 0; i < 6; i++) b.cylZ(MAT.blackPoly, 0.0205, 0.013, 0, 0.0, -0.268 - i * 0.04, 12);
  b.cylZ(MAT.steelDark, 0.0125, 0.42, 0, -0.028, -0.41, 10);
  b.cylZ(MAT.steelMid, 0.0145, 0.022, 0, -0.028, -0.625, 10);
  // Ribbed pump fore-end.
  b.rbox(MAT.blackPoly, 0.052, 0.05, 0.17, 0.015, 0, -0.032, -0.26, 0, 0, 0, 1);
  for (let i = 0; i < 4; i++) b.box(MAT.darkPoly, 0.054, 0.011, 0.014, 0, -0.032, -0.208 - i * 0.032);
  // Sights: front post + ghost ring.
  addFrontSight(b, 0, 0.014, -0.605, { h: 0.02, w: 0.016, ears: false });
  b.box(MAT.steelDark, 0.03, 0.012, 0.018, 0, 0.062, 0.075);
  b.torus(MAT.steelDark, 0.009, 0.0026, 0, 0.076, 0.075, 0, 0, 0, 12, 6);
  // Tactical stock + pistol grip.
  b.rbox(MAT.greyPoly, 0.042, 0.088, 0.24, 0.016, 0, -0.04, 0.255, 0.09, 0, 0, 1);
  b.box(MAT.blackPoly, 0.044, 0.03, 0.15, 0, -0.006, 0.27, 0.09, 0, 0);
  b.box(MAT.rubber, 0.046, 0.108, 0.02, 0, -0.062, 0.38, 0.09, 0, 0);
  b.rbox(MAT.blackPoly, 0.034, 0.105, 0.05, 0.012, 0, -0.085, 0.068, -0.3, 0, 0, 1);
  addTriggerGuard(b, { y: -0.048, z: 0.008, R: 0.021 });
  // Charging handle (reciprocating).
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.014, 0.014, 0.04, 0.028, 0.025, 0.02);
  bolt.cylX(MAT.steelMid, 0.007, 0.024, 0.043, 0.025, 0.03, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.068], [-0.3, 0, 0]);
    foreHand(b, [0, -0.032, -0.26]);
  }

  return finish('xm1014', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.028 },
    muzzles: [[0, 0.0, -0.672]],
    pose: POSES.shotgun,
    flashScale: 0.3,
    kick: { back: 0.044, up: 0.058, side: 0.036, roll: 0.042, impulse: 14.5, flashTime: 0.07 },
    reload: { dip: 0.11, tilt: 0.32 },
  });
}

// ===========================================================================
// SMGs
// ===========================================================================

function buildMP5(world) {
  const b = new PartBatch();

  // Receiver + rounded top.
  b.box(MAT.steelDark, 0.042, 0.06, 0.25, 0, 0.008, 0.02);
  b.cylZ(MAT.steelDark, 0.024, 0.25, 0, 0.022, 0.01, 12);
  // Rear sight drum.
  b.box(MAT.steelDark, 0.028, 0.02, 0.045, 0, 0.054, 0.078);
  b.cylY(MAT.steelDark, 0.011, 0.022, 0, 0.062, 0.078, 10);
  // Ribbed handguard.
  b.rbox(MAT.blackPoly, 0.046, 0.052, 0.17, 0.014, 0, 0.0, -0.19, 0, 0, 0, 1);
  for (let i = 0; i < 3; i++) b.box(MAT.darkPoly, 0.048, 0.012, 0.014, 0, -0.012, -0.14 - i * 0.05);
  // Barrel, 3-lug muzzle, hooded front sight.
  b.cylZ(MAT.barrel, 0.009, 0.18, 0, 0.01, -0.36, 12);
  b.cylZ(MAT.steelDark, 0.013, 0.032, 0, 0.01, -0.452, 10);
  b.box(MAT.steelDark, 0.02, 0.016, 0.032, 0, 0.038, -0.4);
  b.torus(MAT.steelDark, 0.014, 0.0032, 0, 0.05, -0.4, PI / 2, 0, 0, 12, 6);
  b.cylY(MAT.steelMid, 0.003, 0.02, 0, 0.052, -0.4, 6);
  // Trigger housing + guard + grip.
  b.box(MAT.blackPoly, 0.038, 0.04, 0.13, 0, -0.036, 0.04);
  addTriggerGuard(b, { y: -0.056, z: 0.012, R: 0.021 });
  b.rbox(MAT.blackPoly, 0.034, 0.11, 0.05, 0.012, 0, -0.085, 0.075, -0.28, 0, 0, 1);
  // Slim fixed stock.
  b.rbox(MAT.blackPoly, 0.036, 0.075, 0.19, 0.013, 0, -0.008, 0.285, 0.04, 0, 0, 1);
  b.box(MAT.rubber, 0.04, 0.09, 0.018, 0, -0.014, 0.385, 0.04, 0, 0);
  // Mag well + cocking tube on the left + handle.
  b.box(MAT.steelDark, 0.038, 0.03, 0.07, 0, -0.05, -0.065);
  b.cylZ(MAT.steel, 0.008, 0.14, -0.026, 0.022, -0.03, 8);
  const bolt = new PartBatch();
  bolt.cylX(MAT.steelMid, 0.007, 0.036, -0.045, 0.022, 0.02, 8);
  bolt.sphere(MAT.steelMid, 0.01, -0.066, 0.022, 0.02, 1, 1, 1, 8);

  // Curved 30-round magazine.
  const mag = new PartBatch();
  mag.profile(
    MAT.steelDark,
    [
      [-0.02, 0.004], [0.024, 0.004], [0.026, -0.07], [0.04, -0.14],
      [0.074, -0.185], [0.072, -0.2], [0.03, -0.19], [0.004, -0.12], [-0.014, -0.05],
    ],
    0.028,
    0,
    0,
    0,
    { bevel: 0.0018 },
  );
  mag.box(MAT.steelMid, 0.03, 0.006, 0.06, 0, -0.07, 0.005, 0.12, 0, 0);
  mag.box(MAT.steelMid, 0.03, 0.006, 0.06, 0, -0.135, 0.03, 0.28, 0, 0);
  mag.box(MAT.steelMid, 0.03, 0.006, 0.05, 0, -0.185, 0.062, 0.48, 0, 0);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.075], [-0.28, 0, 0]);
    foreHand(b, [0, 0.0, -0.19]);
  }

  return finish('mp5', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.038 },
    mags: [{ batch: mag, pos: [0, -0.04, -0.05] }],
    muzzles: [[0, 0.01, -0.474]],
    pose: POSES.smg,
    flashScale: 0.18,
    kick: { back: 0.026, up: 0.038, side: 0.024, roll: 0.026, impulse: 9.2, flashTime: 0.048 },
    reload: { dip: 0.1, tilt: 0.34 },
  });
}

function buildTMP(world) {
  const b = new PartBatch();

  // Compact polymer body + front shroud.
  b.rbox(MAT.greyPoly, 0.044, 0.064, 0.23, 0.014, 0, 0.008, 0.0, 0, 0, 0, 1);
  b.rbox(MAT.darkPoly, 0.04, 0.05, 0.11, 0.012, 0, 0.014, -0.155, 0.02, 0, 0, 1);
  // Top rail + sights.
  b.box(MAT.steelDark, 0.018, 0.01, 0.2, 0, 0.046, 0.0);
  b.box(MAT.steelDark, 0.018, 0.018, 0.022, 0, 0.058, 0.075);
  b.box(MAT.steelDark, 0.006, 0.02, 0.012, 0, 0.058, -0.16);
  // Barrel + muzzle.
  b.cylZ(MAT.barrel, 0.0095, 0.08, 0, 0.016, -0.2, 12);
  b.cylZ(MAT.steelDark, 0.012, 0.022, 0, 0.016, -0.248, 10);
  // Front hand stop + trigger guard + grip.
  b.rbox(MAT.blackPoly, 0.03, 0.05, 0.036, 0.01, 0, -0.045, -0.115, 0.18, 0, 0, 1);
  addTriggerGuard(b, { y: -0.05, z: 0.005, R: 0.021 });
  b.rbox(MAT.blackPoly, 0.034, 0.105, 0.048, 0.012, 0, -0.08, 0.065, -0.22, 0, 0, 1);
  // Long magazine in the grip.
  const mag = new PartBatch();
  mag.box(MAT.steelDark, 0.026, 0.13, 0.038, 0, -0.065, 0);
  mag.box(MAT.steelMid, 0.03, 0.012, 0.046, 0, -0.135, 0);
  mag.box(MAT.steelMid, 0.028, 0.008, 0.04, 0, -0.03, 0);
  // Charging handle (bolt) on the right.
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.012, 0.014, 0.04, 0.024, 0.03, 0.05);
  bolt.cylX(MAT.steelMid, 0.006, 0.024, 0.034, 0.03, 0.06, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.08, 0.065], [-0.22, 0, 0]);
    foreHand(b, [0, 0.0, -0.125]);
  }

  return finish('tmp', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.026 },
    mags: [{ batch: mag, pos: [0, -0.032, 0.066], rot: [-0.22, 0, 0] }],
    muzzles: [[0, 0.016, -0.264]],
    pose: POSES.smg,
    flashScale: 0.16,
    kick: { back: 0.022, up: 0.034, side: 0.022, roll: 0.024, impulse: 8.2, flashTime: 0.042 },
    reload: { dip: 0.09, tilt: 0.36 },
  });
}

function buildP90(world) {
  const b = new PartBatch();

  // Iconic bullpup slab with thumbhole.
  b.profile(
    MAT.p90Body,
    [
      [-0.33, -0.058], [-0.345, -0.005], [-0.325, 0.048], [-0.27, 0.07],
      [-0.08, 0.073], [0.1, 0.07], [0.27, 0.052], [0.36, 0.03],
      [0.385, 0.0], [0.365, -0.048], [0.3, -0.066], [0.12, -0.068],
      [0.06, -0.07], [0.02, -0.062], [-0.04, -0.062], [-0.16, -0.062],
      [-0.27, -0.062],
    ],
    0.058,
    0,
    0,
    0,
    {
      bevel: 0.004,
      holes: [
        [
          [-0.165, -0.02], [-0.152, 0.016], [-0.12, 0.032], [-0.085, 0.026],
          [-0.063, 0.006], [-0.073, -0.018], [-0.105, -0.03], [-0.142, -0.028],
        ],
      ],
    },
  );
  // Grip + trigger + guard.
  b.rbox(MAT.blackPoly, 0.04, 0.1, 0.052, 0.014, 0, -0.085, 0.045, -0.22, 0, 0, 1);
  addTriggerGuard(b, { y: -0.084, z: 0.03, R: 0.021, tube: 0.0038 });
  // Signature top-mounted magazine (smoky amber) with dark end caps.
  b.rbox(MAT.p90Mag, 0.044, 0.034, 0.235, 0.01, 0, 0.088, -0.07, 0.02, 0, 0, 1);
  b.box(MAT.p90Body, 0.048, 0.042, 0.026, 0, 0.086, 0.05);
  b.box(MAT.p90Body, 0.048, 0.04, 0.02, 0, 0.086, -0.19);
  // Barrel + muzzle.
  b.cylZ(MAT.barrel, 0.011, 0.078, 0, 0.014, -0.385, 12);
  b.cylZ(MAT.steelDark, 0.015, 0.032, 0, 0.014, -0.432, 10);
  // Sights.
  b.box(MAT.steelDark, 0.024, 0.022, 0.03, 0, 0.072, 0.04);
  b.box(MAT.steelDark, 0.012, 0.016, 0.012, 0, 0.05, -0.31);
  // Front hand-stop + side detail caps.
  b.rbox(MAT.darkPoly, 0.036, 0.05, 0.046, 0.012, 0, -0.068, -0.21, 0.25, 0, 0, 1);
  b.cylX(MAT.steelMid, 0.011, 0.014, 0.03, -0.03, -0.03, 8);
  b.cylX(MAT.steelMid, 0.011, 0.014, -0.03, -0.03, -0.03, 8);
  // Charging handle (bolt) on the left near the grip.
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.012, 0.016, 0.05, -0.032, 0.026, 0.07);
  bolt.cylX(MAT.steelMid, 0.007, 0.028, -0.045, 0.026, 0.085, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.045], [-0.22, 0, 0]);
    foreHand(b, [0, -0.012, -0.19]);
  }

  return finish('p90', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.03 },
    muzzles: [[0, 0.014, -0.452]],
    pose: { pos: [0.36, -0.155, -0.7], rot: [0.012, 0.06, 0.03] },
    flashScale: 0.17,
    kick: { back: 0.022, up: 0.033, side: 0.02, roll: 0.023, impulse: 8.3, flashTime: 0.048 },
    reload: { dip: 0.095, tilt: 0.38 },
  });
}

function buildMAC10(world) {
  const b = new PartBatch();

  // Boxy stamped receiver + top strap.
  b.box(MAT.steelMid, 0.05, 0.058, 0.21, 0, 0.004, 0.0);
  b.box(MAT.steelDark, 0.03, 0.01, 0.19, 0, 0.038, 0.0);
  b.box(MAT.steelDark, 0.052, 0.02, 0.045, 0, -0.028, 0.062);
  // Sights.
  b.box(MAT.steelDark, 0.018, 0.02, 0.016, 0, 0.052, -0.08);
  b.box(MAT.steelDark, 0.026, 0.014, 0.016, 0, 0.05, 0.085);
  // Short barrel + muzzle ring.
  b.cylZ(MAT.barrel, 0.011, 0.085, 0, 0.008, -0.145, 12);
  b.cylZ(MAT.steelDark, 0.015, 0.028, 0, 0.008, -0.198, 10);
  // Trigger guard + trigger.
  addTriggerGuard(b, { y: -0.045, z: 0.01, R: 0.022, tube: 0.0038 });
  // Front strap / hand stop.
  b.rbox(MAT.rubber, 0.03, 0.07, 0.034, 0.01, 0, -0.045, -0.075, 0.18, 0, 0, 1);
  // Top charging handle (bolt).
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.018, 0.012, 0.032, 0, 0.048, 0.025);
  bolt.cylX(MAT.steelMid, 0.007, 0.024, 0.022, 0.048, 0.025, 8);

  // Long magazine (also serves as the grip).
  const mag = new PartBatch();
  mag.box(MAT.steelMid, 0.03, 0.14, 0.048, 0, -0.07, 0);
  mag.box(MAT.steelDark, 0.026, 0.12, 0.01, 0, -0.065, -0.024);
  mag.box(MAT.steelDark, 0.034, 0.014, 0.054, 0, -0.146, 0);
  mag.box(MAT.steelDark, 0.034, 0.014, 0.054, 0, -0.008, 0);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.063], [-0.12, 0, 0]);
    foreHand(b, [0, -0.012, -0.075]);
  }

  return finish('mac10', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.03 },
    mags: [{ batch: mag, pos: [0, -0.025, 0.058], rot: [-0.12, 0, 0] }],
    muzzles: [[0, 0.008, -0.214]],
    pose: POSES.smg,
    flashScale: 0.17,
    kick: { back: 0.03, up: 0.042, side: 0.03, roll: 0.032, impulse: 10.2, flashTime: 0.05 },
    reload: { dip: 0.1, tilt: 0.36 },
  });
}

function buildUMP45(world) {
  const b = new PartBatch();

  // Polymer receiver + lower.
  b.rbox(MAT.greyPoly, 0.048, 0.066, 0.25, 0.014, 0, 0.006, 0.02, 0, 0, 0, 1);
  b.box(MAT.darkPoly, 0.05, 0.02, 0.12, 0, -0.038, -0.04);
  b.box(MAT.steelDark, 0.018, 0.01, 0.22, 0, 0.044, 0.02);
  // Ribbed handguard.
  b.rbox(MAT.darkPoly, 0.05, 0.05, 0.13, 0.013, 0, 0.0, -0.195, 0, 0, 0, 1);
  for (let i = 0; i < 3; i++) b.box(MAT.blackPoly, 0.052, 0.012, 0.016, 0, -0.008, -0.16 - i * 0.035);
  // Barrel + muzzle.
  b.cylZ(MAT.barrel, 0.012, 0.12, 0, 0.012, -0.275, 12);
  b.cylZ(MAT.steelDark, 0.016, 0.036, 0, 0.012, -0.345, 10);
  // Sights.
  b.box(MAT.steelDark, 0.02, 0.02, 0.016, 0, 0.052, 0.11);
  b.box(MAT.steelDark, 0.016, 0.018, 0.016, 0, 0.05, -0.245);
  // Folding skeleton stock.
  b.cylZ(MAT.steelDark, 0.007, 0.22, 0, 0.036, 0.25, 8);
  b.cylZ(MAT.steelDark, 0.007, 0.22, 0, -0.024, 0.25, 8);
  b.rbox(MAT.blackPoly, 0.04, 0.11, 0.032, 0.01, 0, -0.004, 0.365, 0, 0, 0, 1);
  b.box(MAT.rubber, 0.042, 0.105, 0.016, 0, -0.004, 0.386);
  // Grip + trigger guard.
  b.rbox(MAT.blackPoly, 0.034, 0.108, 0.05, 0.012, 0, -0.085, 0.068, -0.28, 0, 0, 1);
  addTriggerGuard(b, { y: -0.048, z: 0.008, R: 0.022 });
  // Straight 25-round .45 magazine.
  const mag = new PartBatch();
  mag.box(MAT.greyPoly, 0.03, 0.18, 0.056, 0, -0.085, 0);
  mag.box(MAT.steelDark, 0.034, 0.012, 0.06, 0, -0.178, 0);
  for (let i = 0; i < 3; i++) mag.box(MAT.darkPoly, 0.032, 0.008, 0.058, 0, -0.05 - i * 0.04, 0);
  // Charging handle (bolt) on the right.
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.012, 0.016, 0.05, 0.03, 0.028, 0.02);
  bolt.cylX(MAT.steelMid, 0.007, 0.026, 0.042, 0.028, 0.04, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.068], [-0.28, 0, 0]);
    foreHand(b, [0, 0.0, -0.195]);
  }

  return finish('ump45', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.028 },
    mags: [{ batch: mag, pos: [0, -0.04, -0.06], rot: [0.08, 0, 0] }],
    muzzles: [[0, 0.012, -0.366]],
    pose: POSES.smg,
    flashScale: 0.205,
    kick: { back: 0.03, up: 0.042, side: 0.026, roll: 0.028, impulse: 10.6, flashTime: 0.055 },
    reload: { dip: 0.1, tilt: 0.35 },
  });
}

// ===========================================================================
// RIFLES
// ===========================================================================

function buildGalil(world) {
  const b = new PartBatch();

  // Receiver + dust cover.
  b.box(MAT.steelDark, 0.05, 0.062, 0.27, 0, 0.006, 0.03);
  b.cylZ(MAT.steel, 0.024, 0.24, 0, 0.028, 0.03, 12);
  b.box(MAT.steelDark, 0.028, 0.024, 0.06, 0, 0.046, -0.082);
  // Ribbed polymer handguard.
  b.rbox(MAT.darkPoly, 0.05, 0.056, 0.19, 0.014, 0, 0.0, -0.21, 0, 0, 0, 1);
  for (let i = 0; i < 4; i++) b.box(MAT.blackPoly, 0.052, 0.01, 0.016, 0, -0.012, -0.145 - i * 0.035);
  // Gas block + tube.
  b.box(MAT.steelDark, 0.032, 0.052, 0.03, 0, 0.022, -0.335);
  b.cylZ(MAT.steel, 0.01, 0.16, 0, 0.038, -0.3, 10);
  // Barrel + muzzle brake.
  b.cylZ(MAT.barrel, 0.0105, 0.3, 0, 0.004, -0.45, 12);
  b.cylZ(MAT.steelDark, 0.0145, 0.06, 0, 0.004, -0.6, 10);
  b.cylZ(MAT.steelDark, 0.016, 0.026, 0, 0.004, -0.642, 10);
  addFrontSight(b, 0, 0.022, -0.545, { h: 0.032, w: 0.022 });
  // Skeleton stock: twin tubes + butt.
  b.rod(MAT.steelDark, 0.009, 0.009, [0.018, 0.028, 0.16], [0.018, 0.02, 0.39], 8);
  b.rod(MAT.steelDark, 0.009, 0.009, [-0.018, 0.028, 0.16], [-0.018, 0.02, 0.39], 8);
  b.rod(MAT.steelDark, 0.01, 0.01, [0, 0.02, 0.39], [0, -0.085, 0.395], 8);
  b.rbox(MAT.blackPoly, 0.044, 0.115, 0.024, 0.008, 0, -0.052, 0.4, 0.02, 0, 0, 1);
  b.box(MAT.rubber, 0.046, 0.11, 0.012, 0, -0.052, 0.414, 0.02, 0, 0);
  // Grip + trigger guard.
  b.rbox(MAT.blackPoly, 0.034, 0.108, 0.05, 0.012, 0, -0.085, 0.068, -0.28, 0, 0, 1);
  addTriggerGuard(b, { y: -0.046, z: 0.005, R: 0.021 });
  // Bolt / charging handle.
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.014, 0.02, 0.075, 0.032, 0.014, 0.02);
  bolt.cylX(MAT.steelMid, 0.008, 0.028, 0.05, 0.014, 0.04, 8);

  // Curved 35-round magazine.
  const mag = new PartBatch();
  mag.profile(
    MAT.darkPoly,
    [
      [-0.027, 0.006], [0.028, 0.006], [0.034, -0.06], [0.05, -0.14],
      [0.088, -0.22], [0.092, -0.238], [0.046, -0.25], [0.016, -0.18],
      [-0.008, -0.1], [-0.022, -0.04],
    ],
    0.034,
    0,
    0,
    0,
    { bevel: 0.002 },
  );
  mag.box(MAT.steelDark, 0.036, 0.007, 0.065, 0, -0.075, -0.014, 0.28, 0, 0);
  mag.box(MAT.steelDark, 0.036, 0.007, 0.075, 0, -0.15, -0.05, 0.38, 0, 0);
  mag.box(MAT.steelDark, 0.036, 0.007, 0.06, 0, -0.215, -0.095, 0.52, 0, 0);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.068], [-0.28, 0, 0]);
    foreHand(b, [0, 0.0, -0.21]);
  }

  return finish('galil', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.042 },
    mags: [{ batch: mag, pos: [0, -0.032, -0.035] }],
    muzzles: [[0, 0.004, -0.662]],
    pose: POSES.rifle,
    flashScale: 0.25,
    kick: { back: 0.038, up: 0.052, side: 0.034, roll: 0.036, impulse: 12.2, flashTime: 0.06 },
    reload: { dip: 0.11, tilt: 0.35 },
  });
}

function buildFAMAS(world) {
  const b = new PartBatch();

  // Bullpup rear stock block + butt pad.
  b.rbox(MAT.famasGrey, 0.052, 0.105, 0.27, 0.018, 0, -0.002, 0.155, 0, 0, 0, 1);
  b.box(MAT.rubber, 0.05, 0.118, 0.022, 0, -0.005, 0.298);
  // Mid receiver + ribbed handguard.
  b.box(MAT.darkPoly, 0.05, 0.085, 0.2, 0, 0.0, -0.02);
  b.rbox(MAT.darkPoly, 0.05, 0.062, 0.19, 0.015, 0, 0.004, -0.185, 0, 0, 0, 1);
  for (let i = 0; i < 3; i++) b.box(MAT.blackPoly, 0.052, 0.014, 0.016, 0, -0.006, -0.12 - i * 0.04);
  // Barrel + flash hider.
  b.cylZ(MAT.barrel, 0.01, 0.24, 0, 0.005, -0.38, 12);
  b.cylZ(MAT.steelDark, 0.014, 0.06, 0, 0.005, -0.515, 10);
  // Signature carry handle: rear post, front post, long top bar.
  b.box(MAT.famasGrey, 0.04, 0.065, 0.055, 0, 0.088, 0.1);
  b.box(MAT.famasGrey, 0.04, 0.06, 0.045, 0, 0.085, -0.195);
  b.rbox(MAT.famasGrey, 0.036, 0.03, 0.34, 0.01, 0, 0.13, -0.045, 0, 0, 0, 1);
  b.box(MAT.steelMid, 0.01, 0.014, 0.14, 0, 0.148, -0.05);
  b.box(MAT.steelDark, 0.012, 0.014, 0.012, 0, 0.148, 0.11);
  b.box(MAT.steelDark, 0.006, 0.02, 0.01, 0, 0.112, -0.195);
  // Grip + big trigger guard.
  b.rbox(MAT.blackPoly, 0.036, 0.11, 0.05, 0.012, 0, -0.085, 0.035, -0.24, 0, 0, 1);
  b.torus(MAT.blackPoly, 0.032, 0.0045, 0, -0.07, -0.005, 0, PI / 2, 0, 12, 6);
  b.box(MAT.steelMid, 0.006, 0.026, 0.008, 0, -0.062, 0.0, 0.3, 0, 0);
  // Straight 25-round magazine (behind the grip, emerging from the stock block).
  const mag = new PartBatch();
  mag.box(MAT.greyPoly, 0.028, 0.17, 0.05, 0, -0.085, 0);
  mag.box(MAT.steelDark, 0.032, 0.014, 0.055, 0, -0.176, 0);
  mag.box(MAT.steelDark, 0.03, 0.01, 0.052, 0, -0.05, 0);
  for (let i = 0; i < 2; i++) mag.box(MAT.darkPoly, 0.03, 0.008, 0.052, 0, -0.08 - i * 0.045, 0);
  // Charging handle (bolt) on the left.
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.014, 0.016, 0.05, -0.032, 0.04, -0.04);
  bolt.cylX(MAT.steelMid, 0.007, 0.026, -0.042, 0.04, -0.05, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.035], [-0.24, 0, 0]);
    foreHand(b, [0, 0.004, -0.185]);
  }

  return finish('famas', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.036 },
    mags: [{ batch: mag, pos: [0, -0.042, 0.1], rot: [0.06, 0, 0] }],
    muzzles: [[0, 0.005, -0.548]],
    pose: POSES.rifle,
    flashScale: 0.215,
    kick: { back: 0.032, up: 0.046, side: 0.028, roll: 0.034, impulse: 11.5, flashTime: 0.058 },
    reload: { dip: 0.11, tilt: 0.34 },
  });
}

function buildAK47(world) {
  const b = new PartBatch();

  // Wooden stock (drops toward the butt) + steel butt plate.
  b.rbox(MAT.wood, 0.038, 0.086, 0.25, 0.012, 0, -0.048, 0.288, 0.2, 0, 0, 1);
  b.box(MAT.steelDark, 0.042, 0.104, 0.016, 0, -0.077, 0.412, 0.2, 0, 0);
  b.box(MAT.steelDark, 0.05, 0.06, 0.03, 0, 0.0, 0.165);
  // Receiver + rounded dust cover.
  b.box(MAT.steelDark, 0.05, 0.062, 0.27, 0, 0.004, 0.03);
  b.cylZ(MAT.steel, 0.024, 0.25, 0, 0.026, 0.03, 12);
  b.box(MAT.steelDark, 0.052, 0.02, 0.06, 0, -0.012, 0.098);
  // Rear sight block.
  b.box(MAT.steelDark, 0.026, 0.022, 0.07, 0, 0.044, -0.078);
  b.box(MAT.steelMid, 0.012, 0.014, 0.03, 0, 0.052, -0.07, -0.15, 0, 0);
  b.box(MAT.steelMid, 0.006, 0.012, 0.13, 0.028, -0.006, 0.05, 0, 0, -0.12);
  // Front trunnion + wooden handguard (lower + upper).
  b.box(MAT.steelDark, 0.052, 0.058, 0.035, 0, 0.0, -0.115);
  b.rbox(MAT.wood, 0.05, 0.052, 0.17, 0.014, 0, -0.008, -0.205, 0, 0, 0, 1);
  b.rbox(MAT.wood, 0.042, 0.034, 0.155, 0.011, 0, 0.04, -0.202, 0, 0, 0, 1);
  b.box(MAT.steelDark, 0.052, 0.062, 0.016, 0, 0.012, -0.292);
  // Gas tube + gas block.
  b.cylZ(MAT.steel, 0.011, 0.16, 0, 0.038, -0.31, 10);
  b.box(MAT.steelDark, 0.03, 0.05, 0.028, 0, 0.022, -0.345);
  // Barrel, muzzle brake, front sight, cleaning rod.
  b.cylZ(MAT.barrel, 0.0105, 0.3, 0, 0.004, -0.45, 12);
  b.cylZ(MAT.steelDark, 0.012, 0.06, 0, 0.004, -0.59, 10);
  b.cylZ(MAT.steelDark, 0.0145, 0.03, 0, 0.004, -0.63, 10, 0.013);
  addFrontSight(b, 0, 0.022, -0.555, { h: 0.034, w: 0.022 });
  b.cylZ(MAT.steelMid, 0.0035, 0.28, 0, -0.012, -0.46, 6);
  // Bakelite grip + trigger guard.
  b.rbox(MAT.bakeliteDark, 0.034, 0.11, 0.05, 0.012, 0, -0.085, 0.068, -0.28, 0, 0, 1);
  addTriggerGuard(b, { y: -0.046, z: 0.005, R: 0.02 });
  // Bolt / charging handle.
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.014, 0.02, 0.075, 0.032, 0.012, 0.02);
  bolt.cylX(MAT.steelMid, 0.008, 0.028, 0.05, 0.012, 0.038, 8);

  // Curved 30-round bakelite magazine.
  const mag = new PartBatch();
  mag.profile(
    MAT.bakelite,
    [
      [-0.027, 0.006], [0.027, 0.006], [0.034, -0.055], [0.052, -0.125],
      [0.088, -0.195], [0.094, -0.21], [0.048, -0.222], [0.016, -0.158],
      [-0.006, -0.09], [-0.02, -0.04],
    ],
    0.034,
    0,
    0,
    0,
    { bevel: 0.002 },
  );
  mag.box(MAT.bakeliteDark, 0.036, 0.007, 0.062, 0, -0.065, -0.014, 0.28, 0, 0);
  mag.box(MAT.bakeliteDark, 0.036, 0.007, 0.07, 0, -0.13, -0.043, 0.36, 0, 0);
  mag.box(MAT.bakeliteDark, 0.036, 0.007, 0.06, 0, -0.185, -0.08, 0.5, 0, 0);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.068], [-0.28, 0, 0]);
    foreHand(b, [0, -0.008, -0.205]);
  }

  return finish('ak47', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.045 },
    mags: [{ batch: mag, pos: [0, -0.032, -0.035] }],
    muzzles: [[0, 0.004, -0.648]],
    pose: POSES.rifle,
    flashScale: 0.23,
    kick: { back: 0.044, up: 0.066, side: 0.042, roll: 0.044, impulse: 14, flashTime: 0.065 },
    reload: { dip: 0.115, tilt: 0.36 },
  });
}

function buildM4A1(world) {
  const b = new PartBatch();

  // Upper + lower receiver.
  b.box(MAT.parkerized, 0.048, 0.052, 0.2, 0, 0.01, 0.03);
  b.box(MAT.parkerized, 0.042, 0.046, 0.16, 0, -0.032, 0.05);
  // Carry handle: top bar + front/rear posts + rear sight knob.
  b.rbox(MAT.parkerized, 0.03, 0.018, 0.16, 0.006, 0, 0.076, 0.045, 0, 0, 0, 1);
  b.box(MAT.parkerized, 0.032, 0.034, 0.036, 0, 0.06, 0.115);
  b.box(MAT.parkerized, 0.034, 0.032, 0.032, 0, 0.06, -0.02);
  b.cylZ(MAT.steelDark, 0.009, 0.014, 0, 0.088, 0.126, 10);
  b.box(MAT.steelMid, 0.014, 0.01, 0.014, 0, 0.088, 0.115);
  // Ejection port cover + forward assist + brass deflector.
  b.box(MAT.steelDark, 0.008, 0.022, 0.055, 0.026, 0.012, 0.02);
  b.cylZ(MAT.steelDark, 0.011, 0.03, 0.028, 0.02, 0.09, 8);
  // Charging handle (bolt).
  const bolt = new PartBatch();
  bolt.box(MAT.steelDark, 0.034, 0.014, 0.03, 0, 0.042, 0.155);
  bolt.box(MAT.steelDark, 0.05, 0.01, 0.014, 0, 0.042, 0.145);
  // Ribbed handguard (octagonal) + delta ring.
  b.cylZ(MAT.parkerized, 0.029, 0.21, 0, 0.006, -0.19, 8);
  b.cylZ(MAT.steelDark, 0.031, 0.014, 0, 0.006, -0.1, 8);
  b.cylZ(MAT.steelDark, 0.031, 0.014, 0, 0.006, -0.18, 8);
  b.cylZ(MAT.steelDark, 0.031, 0.014, 0, 0.006, -0.26, 8);
  b.cylZ(MAT.steelDark, 0.03, 0.025, 0, 0.006, -0.305, 10);
  // Barrel + front sight tower + flash hider.
  b.cylZ(MAT.barrel, 0.0098, 0.28, 0, 0.006, -0.43, 12);
  b.box(MAT.parkerized, 0.022, 0.03, 0.028, 0, 0.022, -0.33);
  b.box(MAT.parkerized, 0.007, 0.045, 0.01, 0, 0.055, -0.33);
  b.box(MAT.parkerized, 0.004, 0.036, 0.01, -0.013, 0.05, -0.33);
  b.box(MAT.parkerized, 0.004, 0.036, 0.01, 0.013, 0.05, -0.33);
  b.cylZ(MAT.steelDark, 0.013, 0.055, 0, 0.006, -0.585, 10);
  for (let i = 0; i < 3; i++) b.box(MAT.steelDark, 0.004, 0.018, 0.012, 0.013, 0.006, -0.575 - i * 0.012);
  // Buffer tube + castle nut + carbine stock + butt pad.
  b.cylZ(MAT.steelDark, 0.0145, 0.19, 0, 0.008, 0.23, 10);
  b.cylZ(MAT.steelMid, 0.019, 0.022, 0, 0.008, 0.145, 10);
  b.rbox(MAT.blackPoly, 0.044, 0.09, 0.17, 0.014, 0, -0.015, 0.3, 0.04, 0, 0, 1);
  b.box(MAT.rubber, 0.046, 0.105, 0.018, 0, -0.02, 0.39, 0.06, 0, 0);
  // Grip + trigger guard + mag release.
  b.rbox(MAT.blackPoly, 0.034, 0.108, 0.05, 0.012, 0, -0.086, 0.068, -0.3, 0, 0, 1);
  addTriggerGuard(b, { y: -0.047, z: 0.006, R: 0.02 });
  b.cylX(MAT.steelMid, 0.007, 0.01, 0.025, -0.035, -0.035, 8);

  // STANAG magazine.
  const mag = new PartBatch();
  mag.profile(
    MAT.parkerized,
    [
      [-0.028, 0.006], [0.028, 0.006], [0.03, -0.08], [0.036, -0.155],
      [0.072, -0.178], [0.068, -0.19], [0.022, -0.172], [-0.006, -0.1], [-0.026, -0.02],
    ],
    0.03,
    0,
    0,
    0,
    { bevel: 0.002 },
  );
  mag.box(MAT.steelDark, 0.032, 0.006, 0.05, 0, -0.075, 0.004, 0.08, 0, 0);
  mag.box(MAT.steelDark, 0.032, 0.006, 0.05, 0, -0.132, 0.02, 0.16, 0, 0);

  // Detachable suppressor (default on; hidden when unsuppressed).
  const sup = new PartBatch();
  sup.cylZ(MAT.steelDark, 0.021, 0.205, 0, 0.006, -0.655, 14, 0.0225);
  sup.cylZ(MAT.steel, 0.0235, 0.018, 0, 0.006, -0.56, 14);
  sup.cylZ(MAT.steel, 0.023, 0.014, 0, 0.006, -0.752, 14);
  sup.cylZ(MAT.steelDark, 0.018, 0.006, 0, 0.006, -0.762, 12);
  for (let i = 0; i < 5; i++) sup.cylZ(MAT.steelMid, 0.0228, 0.008, 0, 0.006, -0.6 - i * 0.025, 12);

  if (!world) {
    gripHand(b, 'R', [0, -0.086, 0.068], [-0.3, 0, 0]);
    foreHand(b, [0, 0.006, -0.19]);
  }

  return finish('m4a1', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.032 },
    mags: [{ batch: mag, pos: [0, -0.056, -0.07] }],
    suppressor: { batch: sup, pos: [0, 0, 0] },
    worldSuppressor: true,
    muzzles: [[0, 0.006, -0.614]],
    muzzleSuppressed: [0, 0.006, -0.77],
    pose: POSES.rifle,
    flashScale: 0.215,
    kick: { back: 0.032, up: 0.046, side: 0.028, roll: 0.034, impulse: 11.5, flashTime: 0.055 },
    reload: { dip: 0.1, tilt: 0.34 },
  });
}

function buildSG552(world) {
  const b = new PartBatch();

  // Receiver + lower.
  b.box(MAT.steelDark, 0.048, 0.062, 0.25, 0, 0.004, 0.03);
  b.box(MAT.parkerized, 0.05, 0.03, 0.2, 0, -0.03, 0.04);
  // Vented handguard.
  b.rbox(MAT.darkPoly, 0.05, 0.056, 0.17, 0.014, 0, 0.002, -0.19, 0, 0, 0, 1);
  for (let i = 0; i < 3; i++) b.box(MAT.blackPoly, 0.052, 0.012, 0.018, 0, 0.012, -0.14 - i * 0.04);
  // Barrel + muzzle brake.
  b.cylZ(MAT.barrel, 0.01, 0.21, 0, 0.005, -0.36, 12);
  b.cylZ(MAT.steelDark, 0.015, 0.055, 0, 0.005, -0.49, 10);
  b.cylZ(MAT.steelDark, 0.017, 0.018, 0, 0.005, -0.525, 10);
  // Compact folding stock + butt pad.
  b.rbox(MAT.blackPoly, 0.04, 0.08, 0.2, 0.014, 0, -0.018, 0.285, 0.06, 0, 0, 1);
  b.box(MAT.rubber, 0.044, 0.095, 0.018, 0, -0.026, 0.395, 0.06, 0, 0);
  // Grip + trigger guard.
  b.rbox(MAT.blackPoly, 0.034, 0.108, 0.05, 0.012, 0, -0.085, 0.068, -0.28, 0, 0, 1);
  addTriggerGuard(b, { y: -0.046, z: 0.006, R: 0.021 });
  // Scope on rail.
  addScope(b, { z: -0.03, y: 0.105, len: 0.25, r: 0.022, frontR: 0.03, rearR: 0.028, mountY: 0.035, mounts: [-0.1, 0.06] });
  // Curved 30-round magazine.
  const mag = new PartBatch();
  mag.profile(
    MAT.darkPoly,
    [
      [-0.026, 0.006], [0.027, 0.006], [0.032, -0.07], [0.05, -0.145],
      [0.082, -0.18], [0.078, -0.195], [0.036, -0.182], [0.006, -0.11], [-0.016, -0.04],
    ],
    0.032,
    0,
    0,
    0,
    { bevel: 0.002 },
  );
  mag.box(MAT.steelDark, 0.034, 0.007, 0.06, 0, -0.075, -0.006, 0.22, 0, 0);
  mag.box(MAT.steelDark, 0.034, 0.007, 0.06, 0, -0.14, -0.03, 0.34, 0, 0);
  // Charging handle (bolt) on the left.
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.014, 0.018, 0.06, -0.032, 0.03, 0.0);
  bolt.cylX(MAT.steelMid, 0.007, 0.026, -0.046, 0.03, 0.01, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.068], [-0.28, 0, 0]);
    foreHand(b, [0, 0.002, -0.19]);
  }

  return finish('sg552', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.036 },
    mags: [{ batch: mag, pos: [0, -0.032, -0.04] }],
    muzzles: [[0, 0.005, -0.542]],
    pose: POSES.rifle,
    flashScale: 0.205,
    kick: { back: 0.034, up: 0.048, side: 0.03, roll: 0.035, impulse: 12, flashTime: 0.057 },
    reload: { dip: 0.105, tilt: 0.34 },
  });
}

function buildAUG(world) {
  const b = new PartBatch();

  // Bullpup body + butt pad.
  b.rbox(MAT.augGreen, 0.056, 0.115, 0.3, 0.02, 0, 0.0, 0.13, 0, 0, 0, 1);
  b.box(MAT.rubber, 0.052, 0.125, 0.022, 0, 0.0, 0.29);
  // Front handguard with top ribs + vertical foregrip.
  b.rbox(MAT.augDark, 0.052, 0.078, 0.21, 0.018, 0, 0.008, -0.17, 0, 0, 0, 1);
  for (let i = 0; i < 3; i++) b.box(MAT.blackPoly, 0.054, 0.014, 0.018, 0, 0.038, -0.11 - i * 0.045);
  b.rbox(MAT.augDark, 0.034, 0.088, 0.042, 0.013, 0, -0.075, -0.205, 0.22, 0, 0, 1);
  // Barrel + muzzle brake.
  b.cylZ(MAT.barrel, 0.01, 0.17, 0, 0.01, -0.31, 12);
  b.cylZ(MAT.steelDark, 0.015, 0.055, 0, 0.01, -0.435, 10);
  b.cylZ(MAT.steelDark, 0.017, 0.018, 0, 0.01, -0.47, 10);
  // Green scope shroud + integrated scope.
  b.rbox(MAT.augGreen, 0.044, 0.03, 0.18, 0.01, 0, 0.062, -0.01, 0, 0, 0, 1);
  addScope(b, {
    z: -0.01, y: 0.112, len: 0.3, r: 0.026, frontR: 0.035, rearR: 0.032,
    mountY: 0.05, mounts: [-0.12, 0.09],
  });
  // Grip + trigger + large guard.
  b.rbox(MAT.blackPoly, 0.036, 0.11, 0.05, 0.012, 0, -0.088, 0.035, -0.24, 0, 0, 1);
  b.torus(MAT.augDark, 0.03, 0.0045, 0, -0.068, -0.012, 0, PI / 2, 0, 12, 6);
  b.box(MAT.steelMid, 0.006, 0.026, 0.008, 0, -0.06, -0.004, 0.3, 0, 0);
  // 30-round magazine behind the grip.
  const mag = new PartBatch();
  mag.box(MAT.greyPoly, 0.03, 0.17, 0.052, 0, -0.085, 0);
  mag.box(MAT.steelDark, 0.034, 0.014, 0.058, 0, -0.176, 0);
  mag.box(MAT.steelDark, 0.032, 0.01, 0.055, 0, -0.045, 0);
  for (let i = 0; i < 2; i++) mag.box(MAT.darkPoly, 0.032, 0.008, 0.054, 0, -0.08 - i * 0.045, 0);
  // Charging handle (bolt) on the left near the cheek.
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.014, 0.018, 0.06, -0.034, 0.045, 0.09);
  bolt.cylX(MAT.steelMid, 0.008, 0.03, -0.05, 0.045, 0.1, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.088, 0.035], [-0.24, 0, 0]);
    foreHand(b, [0, 0.0, -0.17]);
  }

  return finish('aug', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.036 },
    mags: [{ batch: mag, pos: [0, -0.04, 0.105], rot: [0.06, 0, 0] }],
    muzzles: [[0, 0.01, -0.485]],
    pose: POSES.rifle,
    flashScale: 0.21,
    kick: { back: 0.032, up: 0.046, side: 0.028, roll: 0.034, impulse: 11.5, flashTime: 0.056 },
    reload: { dip: 0.105, tilt: 0.34 },
  });
}

// ===========================================================================
// SNIPERS
// ===========================================================================

function buildScout(world) {
  const b = new PartBatch();

  // Green synthetic stock + fore-end profile.
  b.profile(
    MAT.scoutGreen,
    [
      [-0.36, 0.064], [-0.25, 0.062], [-0.14, 0.048], [-0.02, 0.038],
      [0.06, 0.02], [0.18, 0.012], [0.27, 0.004], [0.28, -0.012],
      [0.25, -0.03], [0.14, -0.034], [0.078, -0.044], [0.058, -0.066],
      [0.04, -0.095], [0.012, -0.105], [-0.02, -0.092], [-0.045, -0.062],
      [-0.08, -0.048], [-0.15, -0.05], [-0.23, -0.075], [-0.29, -0.1],
      [-0.36, -0.108], [-0.375, -0.1], [-0.375, 0.055],
    ],
    0.042,
    0,
    0,
    0,
    { bevel: 0.003 },
  );
  // Butt pad.
  b.box(MAT.rubber, 0.044, 0.175, 0.022, 0, -0.025, 0.378, 0.03, 0, 0);
  // Receiver + barrel.
  b.box(MAT.steelDark, 0.046, 0.062, 0.2, 0, 0.02, 0.03);
  b.cylZ(MAT.steel, 0.018, 0.18, 0, 0.038, 0.03, 10);
  b.cylZ(MAT.barrel, 0.0095, 0.53, 0, 0.018, -0.44, 12);
  b.cylZ(MAT.steelDark, 0.012, 0.045, 0, 0.018, -0.7, 10);
  // Compact scope.
  addScope(b, {
    z: 0.005, y: 0.108, len: 0.27, r: 0.02, frontR: 0.028, rearR: 0.026,
    mountY: 0.05, mounts: [-0.065, 0.075],
  });
  // Bolt + handle (reciprocating).
  const bolt = new PartBatch();
  bolt.cylZ(MAT.steelMid, 0.011, 0.11, 0.024, 0.022, 0.05, 10);
  bolt.rod(MAT.steelMid, 0.006, 0.007, [0.034, 0.02, 0.065], [0.072, -0.006, 0.085], 8);
  bolt.sphere(MAT.steelDark, 0.012, 0.076, -0.01, 0.088, 1, 1, 1, 8);
  // Trigger guard + trigger + sling stud.
  addTriggerGuard(b, { y: -0.058, z: -0.065, R: 0.018 });
  b.cylY(MAT.steelMid, 0.006, 0.016, 0, -0.088, -0.22, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.078, -0.018], [-0.26, 0, 0]);
    foreHand(b, [0, -0.012, -0.19]);
  }

  return finish('scout', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.038 },
    muzzles: [[0, 0.018, -0.725]],
    pose: POSES.sniper,
    flashScale: 0.27,
    kick: { back: 0.055, up: 0.072, side: 0.032, roll: 0.034, impulse: 19, flashTime: 0.08 },
    reload: { dip: 0.1, tilt: 0.36 },
  });
}

function buildAWP(world) {
  const b = new PartBatch();

  // Iconic olive thumbhole stock + fore-end profile.
  b.profile(
    MAT.awpGreen,
    [
      [-0.4, 0.092], [-0.3, 0.094], [-0.21, 0.08], [-0.11, 0.06],
      [0.01, 0.048], [0.12, 0.034], [0.27, 0.02], [0.33, 0.008],
      [0.34, -0.012], [0.31, -0.032], [0.2, -0.042], [0.105, -0.048],
      [0.085, -0.072], [0.07, -0.105], [0.035, -0.128], [-0.005, -0.128],
      [-0.04, -0.108], [-0.075, -0.08], [-0.13, -0.082], [-0.22, -0.1],
      [-0.3, -0.118], [-0.375, -0.128], [-0.415, -0.115], [-0.42, -0.04],
      [-0.415, 0.05],
    ],
    0.054,
    0,
    0,
    0,
    {
      bevel: 0.004,
      holes: [
        [
          [-0.175, -0.008], [-0.163, 0.026], [-0.134, 0.044], [-0.1, 0.04],
          [-0.076, 0.016], [-0.07, -0.014], [-0.09, -0.038], [-0.13, -0.044],
          [-0.16, -0.03],
        ],
      ],
    },
  );
  // Butt pad + cheek rest.
  b.box(MAT.rubber, 0.056, 0.235, 0.022, 0, -0.02, 0.432, 0.03, 0, 0);
  b.rbox(MAT.awpGreenDark, 0.058, 0.03, 0.16, 0.01, 0, 0.086, 0.31, 0.03, 0, 0, 1);
  // Receiver.
  b.box(MAT.steelDark, 0.048, 0.065, 0.27, 0, 0.026, 0.02);
  b.cylZ(MAT.steel, 0.02, 0.24, 0, 0.04, 0.02, 10);
  // Heavy long barrel + muzzle brake + bands.
  b.cylZ(MAT.barrel, 0.0135, 0.64, 0, 0.026, -0.53, 14);
  b.cylZ(MAT.steelDark, 0.018, 0.055, 0, 0.026, -0.845, 10);
  b.cylZ(MAT.steelDark, 0.02, 0.035, 0, 0.026, -0.885, 10);
  b.cylZ(MAT.steelMid, 0.0155, 0.012, 0, 0.026, -0.33, 12);
  b.cylZ(MAT.steelMid, 0.0155, 0.012, 0, 0.026, -0.72, 12);
  // Sling stud / accessory block under fore-end.
  b.cylY(MAT.steelDark, 0.009, 0.022, 0, -0.056, -0.24, 8);
  // Huge scope.
  addScope(b, {
    z: 0.005, y: 0.132, len: 0.38, r: 0.031, frontR: 0.041, rearR: 0.038,
    mountY: 0.058, mounts: [-0.1, 0.1],
  });
  // Bolt + handle (reciprocating).
  const bolt = new PartBatch();
  bolt.cylZ(MAT.steelMid, 0.013, 0.12, 0.026, 0.028, 0.05, 10);
  bolt.rod(MAT.steelMid, 0.007, 0.008, [0.038, 0.026, 0.075], [0.085, 0.002, 0.1], 8);
  bolt.sphere(MAT.steelDark, 0.013, 0.09, -0.002, 0.103, 1, 1, 1, 8);
  // Trigger guard + trigger.
  addTriggerGuard(b, { y: -0.072, z: -0.062, R: 0.019 });
  // Box magazine.
  const mag = new PartBatch();
  mag.box(MAT.steelDark, 0.03, 0.085, 0.075, 0, -0.04, 0);
  mag.box(MAT.steelMid, 0.034, 0.01, 0.08, 0, -0.083, 0);
  mag.box(MAT.steelDark, 0.032, 0.012, 0.07, 0, 0.004, 0);

  if (!world) {
    gripHand(b, 'R', [0, -0.088, -0.028], [-0.24, 0, 0]);
    foreHand(b, [0, -0.015, -0.2]);
  }

  return finish('awp', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.04 },
    mags: [{ batch: mag, pos: [0, -0.02, -0.085] }],
    muzzles: [[0, 0.026, -0.908]],
    pose: { pos: [0.315, -0.155, -0.67], rot: [0.012, 0.055, 0.03] },
    flashScale: 0.33,
    kick: { back: 0.066, up: 0.092, side: 0.042, roll: 0.05, impulse: 24, flashTime: 0.09 },
    reload: { dip: 0.115, tilt: 0.36 },
  });
}

function buildG3SG1(world) {
  const b = new PartBatch();

  // Receiver + top rail.
  b.box(MAT.steelDark, 0.05, 0.065, 0.28, 0, 0.012, 0.04);
  b.box(MAT.steelDark, 0.046, 0.02, 0.3, 0, 0.048, 0.0);
  // Vented dark handguard.
  b.rbox(MAT.darkPoly, 0.05, 0.06, 0.24, 0.015, 0, 0.004, -0.2, 0, 0, 0, 1);
  for (let i = 0; i < 4; i++) {
    b.box(MAT.blackPoly, 0.052, 0.014, 0.024, 0, 0.018, -0.12 - i * 0.045);
    b.box(MAT.blackPoly, 0.052, 0.012, 0.024, 0, -0.012, -0.12 - i * 0.045);
  }
  // Barrel + flash hider + front sight hood.
  b.cylZ(MAT.barrel, 0.011, 0.4, 0, 0.014, -0.5, 12);
  b.cylZ(MAT.steelDark, 0.016, 0.08, 0, 0.014, -0.72, 10);
  b.cylZ(MAT.steelDark, 0.018, 0.025, 0, 0.014, -0.77, 10);
  b.box(MAT.steelDark, 0.022, 0.024, 0.03, 0, 0.036, -0.65);
  b.torus(MAT.steelDark, 0.014, 0.003, 0, 0.054, -0.65, PI / 2, 0, 0, 12, 6);
  b.cylY(MAT.steelMid, 0.0032, 0.022, 0, 0.05, -0.65, 6);
  // Fixed stock + cheek pad + butt.
  b.rbox(MAT.sg550Green, 0.044, 0.09, 0.29, 0.016, 0, -0.03, 0.3, 0.06, 0, 0, 1);
  b.rbox(MAT.awpGreenDark, 0.046, 0.032, 0.16, 0.01, 0, 0.024, 0.32, 0.05, 0, 0, 1);
  b.box(MAT.rubber, 0.048, 0.11, 0.02, 0, -0.04, 0.455, 0.06, 0, 0);
  // Grip + trigger guard.
  b.rbox(MAT.blackPoly, 0.034, 0.108, 0.05, 0.012, 0, -0.085, 0.07, -0.28, 0, 0, 1);
  addTriggerGuard(b, { y: -0.047, z: 0.008, R: 0.022 });
  // 20-round box magazine.
  const mag = new PartBatch();
  mag.box(MAT.greyPoly, 0.032, 0.12, 0.065, 0, -0.06, 0);
  mag.box(MAT.steelDark, 0.036, 0.012, 0.07, 0, -0.124, 0);
  for (let i = 0; i < 2; i++) mag.box(MAT.darkPoly, 0.034, 0.008, 0.066, 0, -0.04 - i * 0.045, 0);
  // Big scope.
  addScope(b, {
    z: 0.0, y: 0.125, len: 0.33, r: 0.026, frontR: 0.035, rearR: 0.033,
    mountY: 0.062, mounts: [-0.1, 0.1],
  });
  // Charging handle (bolt).
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.014, 0.02, 0.07, 0.032, 0.02, 0.0);
  bolt.cylX(MAT.steelMid, 0.009, 0.03, 0.052, 0.02, 0.02, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.07], [-0.28, 0, 0]);
    foreHand(b, [0, 0.004, -0.2]);
  }

  return finish('g3sg1', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.04 },
    mags: [{ batch: mag, pos: [0, -0.038, -0.075] }],
    muzzles: [[0, 0.014, -0.79]],
    pose: POSES.sniper,
    flashScale: 0.3,
    kick: { back: 0.055, up: 0.072, side: 0.036, roll: 0.04, impulse: 19, flashTime: 0.08 },
    reload: { dip: 0.11, tilt: 0.35 },
  });
}

function buildSG550(world) {
  const b = new PartBatch();

  // Receiver.
  b.box(MAT.steelDark, 0.048, 0.062, 0.26, 0, 0.012, 0.03);
  // Green vented handguard.
  b.rbox(MAT.sg550Green, 0.05, 0.06, 0.24, 0.016, 0, 0.002, -0.19, 0, 0, 0, 1);
  for (let i = 0; i < 4; i++) {
    b.box(MAT.awpGreenDark, 0.052, 0.012, 0.026, 0, 0.016, -0.11 - i * 0.045);
    b.box(MAT.awpGreenDark, 0.052, 0.01, 0.026, 0, -0.014, -0.11 - i * 0.045);
  }
  // Barrel + muzzle brake + front sight.
  b.cylZ(MAT.barrel, 0.0105, 0.42, 0, 0.014, -0.49, 12);
  b.cylZ(MAT.steelDark, 0.017, 0.08, 0, 0.014, -0.735, 10);
  b.cylZ(MAT.steelDark, 0.019, 0.025, 0, 0.014, -0.785, 10);
  b.box(MAT.steelDark, 0.02, 0.022, 0.028, 0, 0.038, -0.66);
  // Stock + cheek rest + butt.
  b.rbox(MAT.sg550Green, 0.046, 0.1, 0.3, 0.018, 0, -0.028, 0.3, 0.05, 0, 0, 1);
  b.box(MAT.awpGreenDark, 0.048, 0.04, 0.12, 0, 0.036, 0.33, 0.05, 0, 0);
  b.box(MAT.rubber, 0.05, 0.118, 0.02, 0, -0.04, 0.46, 0.05, 0, 0);
  b.box(MAT.awpGreenDark, 0.04, 0.03, 0.12, 0, -0.068, 0.22);
  // Grip + trigger guard.
  b.rbox(MAT.blackPoly, 0.034, 0.108, 0.05, 0.012, 0, -0.085, 0.07, -0.28, 0, 0, 1);
  addTriggerGuard(b, { y: -0.047, z: 0.008, R: 0.022 });
  // 20-round box magazine.
  const mag = new PartBatch();
  mag.box(MAT.greyPoly, 0.032, 0.12, 0.062, 0, -0.06, 0);
  mag.box(MAT.steelDark, 0.036, 0.012, 0.068, 0, -0.124, 0);
  for (let i = 0; i < 2; i++) mag.box(MAT.darkPoly, 0.034, 0.008, 0.064, 0, -0.04 - i * 0.045, 0);
  // Scope.
  addScope(b, {
    z: 0.0, y: 0.12, len: 0.32, r: 0.025, frontR: 0.034, rearR: 0.032,
    mountY: 0.058, mounts: [-0.095, 0.095],
  });
  // Charging handle (bolt).
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.014, 0.018, 0.06, 0.03, 0.022, 0.01);
  bolt.cylX(MAT.steelMid, 0.008, 0.026, 0.048, 0.022, 0.025, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.085, 0.07], [-0.28, 0, 0]);
    foreHand(b, [0, 0.002, -0.19]);
  }

  return finish('sg550', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.04 },
    mags: [{ batch: mag, pos: [0, -0.038, -0.07] }],
    muzzles: [[0, 0.014, -0.802]],
    pose: POSES.sniper,
    flashScale: 0.285,
    kick: { back: 0.05, up: 0.064, side: 0.032, roll: 0.038, impulse: 17.5, flashTime: 0.08 },
    reload: { dip: 0.11, tilt: 0.34 },
  });
}

// ===========================================================================
// MACHINE GUN
// ===========================================================================

function buildM249(world) {
  const b = new PartBatch();

  // Receiver + feed cover + top rail.
  b.rbox(MAT.parkerized, 0.062, 0.085, 0.32, 0.016, 0, 0.008, 0.02, 0, 0, 0, 1);
  b.rbox(MAT.steelDark, 0.054, 0.034, 0.22, 0.011, 0, 0.058, -0.02, 0, 0, 0, 1);
  b.box(MAT.steelDark, 0.02, 0.014, 0.3, 0, 0.08, 0.0);
  // Carry handle.
  b.rod(MAT.steelDark, 0.009, 0.009, [0, 0.1, 0.04], [0, 0.118, -0.08], 8);
  b.rod(MAT.steelMid, 0.009, 0.009, [0, 0.118, -0.08], [0, 0.098, -0.15], 8);
  b.rbox(MAT.blackPoly, 0.024, 0.03, 0.07, 0.008, 0, 0.12, -0.085, 0, 0, 0, 1);
  // Vented handguard.
  b.rbox(MAT.darkPoly, 0.064, 0.07, 0.21, 0.016, 0, 0.006, -0.225, 0, 0, 0, 1);
  for (let i = 0; i < 4; i++) {
    b.box(MAT.blackPoly, 0.066, 0.014, 0.026, 0, 0.022, -0.15 - i * 0.042);
    b.box(MAT.blackPoly, 0.066, 0.012, 0.026, 0, -0.014, -0.15 - i * 0.042);
  }
  // Heavy barrel + flash hider + gas tube + front sight.
  b.cylZ(MAT.barrel, 0.015, 0.36, 0, 0.014, -0.49, 14);
  b.cylZ(MAT.steelDark, 0.022, 0.085, 0, 0.014, -0.7, 10);
  b.cylZ(MAT.steelDark, 0.024, 0.03, 0, 0.014, -0.755, 10);
  for (let i = 0; i < 4; i++) b.box(MAT.steelMid, 0.008, 0.03, 0.012, 0.021, 0.014, -0.68 - i * 0.018);
  b.cylZ(MAT.steelDark, 0.007, 0.24, 0, -0.02, -0.43, 8);
  b.box(MAT.steelDark, 0.036, 0.03, 0.04, 0, -0.022, -0.56);
  addFrontSight(b, 0, 0.03, -0.6, { h: 0.035, w: 0.024 });
  // Folded bipod.
  b.box(MAT.steelDark, 0.066, 0.018, 0.028, 0, -0.036, -0.25);
  b.rod(MAT.steelDark, 0.008, 0.007, [0.028, -0.036, -0.25], [0.03, -0.055, -0.04], 6);
  b.rod(MAT.steelDark, 0.008, 0.007, [-0.028, -0.036, -0.25], [-0.03, -0.055, -0.04], 6);
  // Skeleton stock + butt.
  b.rbox(MAT.blackPoly, 0.046, 0.09, 0.24, 0.016, 0, -0.008, 0.3, 0.04, 0, 0, 1);
  b.box(MAT.steelDark, 0.048, 0.06, 0.05, 0, 0.02, 0.26);
  b.box(MAT.rubber, 0.048, 0.105, 0.02, 0, -0.015, 0.43, 0.04, 0, 0);
  // Grip + trigger guard.
  b.rbox(MAT.blackPoly, 0.036, 0.11, 0.052, 0.013, 0, -0.088, 0.075, -0.28, 0, 0, 1);
  addTriggerGuard(b, { y: -0.05, z: 0.015, R: 0.023 });
  // 100-round ammo box (separate, drops on reload).
  const mag = new PartBatch();
  mag.rbox(MAT.olivePoly, 0.085, 0.115, 0.135, 0.012, 0, -0.058, 0, 0, 0, 0, 1);
  mag.box(MAT.olivePoly, 0.09, 0.018, 0.14, 0, 0.004, 0);
  mag.box(MAT.steelDark, 0.07, 0.018, 0.1, 0, 0.018, 0);
  for (let i = 0; i < 3; i++) mag.box(MAT.brass, 0.012, 0.012, 0.024, -0.02 + i * 0.018, 0.032, -0.02, 0, 0, 0.2);
  mag.box(MAT.accentYellow, 0.06, 0.014, 0.004, 0, -0.02, 0.068);
  // Charging handle (bolt).
  const bolt = new PartBatch();
  bolt.box(MAT.steelMid, 0.018, 0.02, 0.06, 0.036, 0.03, 0.02);
  bolt.cylX(MAT.steelMid, 0.009, 0.03, 0.058, 0.03, 0.04, 8);

  if (!world) {
    gripHand(b, 'R', [0, -0.088, 0.075], [-0.28, 0, 0]);
    foreHand(b, [0, 0.004, -0.225]);
  }

  return finish('m249', {
    body: b,
    bolt: { batch: bolt, pos: [0, 0, 0], travel: 0.04 },
    mags: [{ batch: mag, pos: [0, -0.045, -0.075] }],
    muzzles: [[0, 0.014, -0.782]],
    pose: POSES.mg,
    flashScale: 0.3,
    kick: { back: 0.04, up: 0.052, side: 0.034, roll: 0.034, impulse: 13.5, flashTime: 0.07 },
    reload: { dip: 0.125, tilt: 0.34 },
  });
}

// ===========================================================================
// GRENADES
// ===========================================================================

/** Shared fuse + spoon + pin-ring assembly for grenades (origin at body centre). */
function addGrenadeFuse(g, topY, { ringX = -0.024, ringY = 0.08, ringZ = 0.004 } = {}) {
  g.cylY(MAT.fuseMetal, 0.014, 0.032, 0, topY + 0.012, 0, 10);
  g.cylY(MAT.steelDark, 0.016, 0.008, 0, topY + 0.032, 0, 10);
  // Spoon / safety lever down the side.
  g.rbox(MAT.steelLight, 0.011, 0.088, 0.017, 0.004, topY - 0.006, 0.04, 0.037, 0, 0, -0.3, 1);
  g.box(MAT.steelLight, 0.02, 0.01, 0.016, -0.008, topY + 0.038, 0.0);
  // Pin + pull ring.
  g.torus(MAT.pinMetal, 0.014, 0.0026, ringX, ringY, ringZ, 0, 0, 0.35, 14, 6);
  g.cylX(MAT.pinMetal, 0.0024, 0.036, -0.008, topY + 0.02, 0.004, 6);
}

function buildHEGrenade(world) {
  const body = new PartBatch();
  if (!world) body.addBatch(makeGrenadeHand(), 0, 0, 0, 0, 0, 0);

  const g = new PartBatch();
  // Rounded olive body ("pineapple-ish" with ribs).
  g.cylY(MAT.heGreen, 0.034, 0.068, 0, -0.004, 0, 14);
  g.sphere(MAT.heGreen, 0.034, 0, -0.038, 0, 1, 0.72, 1, 12);
  g.sphere(MAT.heGreen, 0.0335, 0, 0.03, 0, 1, 0.72, 1, 12);
  for (const y of [-0.02, 0.008, 0.032]) g.torus(MAT.heDark, 0.034, 0.0032, 0, y, 0, PI / 2, 0, 0, 16, 5);
  // Yellow identification band.
  g.cylY(MAT.accentYellow, 0.0348, 0.01, 0, -0.004, 0, 14);
  addGrenadeFuse(g, 0.062, { ringX: -0.024, ringY: 0.078 });

  return finish('hegrenade', {
    body,
    grenade: { batch: g, pos: [0, 0, 0] },
    pose: POSES.grenade,
    muzzles: [[0, 0, -0.1]],
    flashScale: 0,
    kick: { back: 0.02, up: 0.02, side: 0.02, roll: 0.02, impulse: 6, flashTime: 0 },
    reload: { dip: 0.06, tilt: 0.25 },
  });
}

function buildFlashbang(world) {
  const body = new PartBatch();
  if (!world) body.addBatch(makeGrenadeHand(), 0, 0, 0, 0, 0, 0);

  const g = new PartBatch();
  // Light grey metal canister with rounded caps + blue band.
  g.cylY(MAT.flashBody, 0.029, 0.098, 0, 0, 0, 14);
  g.sphere(MAT.flashBody, 0.029, 0, 0.049, 0, 1, 0.55, 1, 12);
  g.sphere(MAT.flashBody, 0.029, 0, -0.049, 0, 1, 0.55, 1, 12);
  g.cylY(MAT.flashBand, 0.0306, 0.032, 0, 0.0, 0, 14);
  g.cylY(MAT.steelDark, 0.0308, 0.007, 0, -0.038, 0, 14);
  g.cylY(MAT.steelDark, 0.0308, 0.007, 0, 0.038, 0, 14);
  // Vent holes around the upper shoulder.
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * PI * 2;
    g.cylY(MAT.steelDark, 0.0042, 0.005, Math.cos(a) * 0.025, 0.06, Math.sin(a) * 0.025, 6);
  }
  addGrenadeFuse(g, 0.068, { ringX: -0.024, ringY: 0.084 });

  return finish('flashbang', {
    body,
    grenade: { batch: g, pos: [0, 0, 0] },
    pose: POSES.grenade,
    muzzles: [[0, 0, -0.1]],
    flashScale: 0,
    kick: { back: 0.02, up: 0.02, side: 0.02, roll: 0.02, impulse: 6, flashTime: 0 },
    reload: { dip: 0.06, tilt: 0.25 },
  });
}

function buildSmokeGrenade(world) {
  const body = new PartBatch();
  if (!world) body.addBatch(makeGrenadeHand(), 0, 0, 0, 0, 0, 0);

  const g = new PartBatch();
  // Grey-green canister with yellow band + white stripe.
  g.cylY(MAT.smokeBody, 0.03, 0.104, 0, 0, 0, 14);
  g.sphere(MAT.smokeBody, 0.03, 0, 0.052, 0, 1, 0.5, 1, 12);
  g.sphere(MAT.smokeBody, 0.03, 0, -0.052, 0, 1, 0.5, 1, 12);
  g.cylY(MAT.smokeBand, 0.031, 0.03, 0, 0.012, 0, 14);
  g.cylY(MAT.accentWhite, 0.031, 0.012, 0, -0.03, 0, 14);
  g.cylY(MAT.steelDark, 0.0312, 0.007, 0, 0.042, 0, 14);
  g.cylY(MAT.steelDark, 0.0312, 0.007, 0, -0.048, 0, 14);
  // White "smoke" puffs emblem on the front.
  for (const [dx, dy, r] of [[-0.018, 0.004, 0.007], [-0.006, 0.01, 0.009], [0.008, 0.004, 0.008], [0.018, -0.002, 0.006]]) {
    g.sphere(MAT.accentWhite, r, dx, dy, 0.029, 1, 1, 0.4, 8);
  }
  addGrenadeFuse(g, 0.072, { ringX: -0.024, ringY: 0.088 });

  return finish('smokegrenade', {
    body,
    grenade: { batch: g, pos: [0, 0, 0] },
    pose: POSES.grenade,
    muzzles: [[0, 0, -0.1]],
    flashScale: 0,
    kick: { back: 0.02, up: 0.02, side: 0.02, roll: 0.02, impulse: 6, flashTime: 0 },
    reload: { dip: 0.06, tilt: 0.25 },
  });
}

// ===========================================================================
// C4
// ===========================================================================

function buildC4(world) {
  const b = new PartBatch();

  // Tan explosive slabs (layered).
  b.rbox(MAT.c4Tan, 0.17, 0.118, 0.052, 0.012, 0, 0, 0, 0, 0, 0, 1);
  b.rbox(MAT.c4TanDark, 0.164, 0.11, 0.04, 0.012, 0.006, -0.004, -0.036, 0, 0, 0.02, 1);
  // Black tape straps.
  b.box(MAT.c4Tape, 0.032, 0.128, 0.064, -0.052, 0, 0.004);
  b.box(MAT.c4Tape, 0.032, 0.128, 0.064, 0.056, 0, 0.004);
  b.box(MAT.c4Tape, 0.184, 0.026, 0.064, 0, -0.045, 0.004);
  // Keypad unit + screen + keys.
  b.rbox(MAT.c4Dark, 0.086, 0.092, 0.024, 0.005, -0.03, 0.01, 0.038, 0, 0, 0, 1);
  b.box(MAT.c4Screen, 0.06, 0.02, 0.006, -0.03, 0.04, 0.051);
  b.box(MAT.c4Screen, 0.06, 0.004, 0.007, -0.03, 0.025, 0.051);
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 3; c++) {
      b.box(MAT.c4Key, 0.013, 0.011, 0.006, -0.058 + c * 0.018, 0.008 - r * 0.016, 0.051);
    }
  }
  // LEDs.
  b.cylZ(MAT.c4Led, 0.005, 0.008, 0.014, 0.044, 0.05, 8);
  b.cylZ(MAT.tritium, 0.004, 0.008, 0.03, 0.044, 0.05, 8);
  // Coloured wires looping to the right block.
  const wire = (mat, pts) => {
    for (let i = 0; i < pts.length - 1; i++) b.capsuleBetween(mat, 0.0028, pts[i], pts[i + 1], 6);
  };
  wire(MAT.c4WireRed, [[0.006, 0.052, 0.05], [0.03, 0.068, 0.048], [0.052, 0.05, 0.042], [0.062, 0.028, 0.038]]);
  wire(MAT.c4WireYellow, [[0.0, 0.05, 0.05], [0.02, 0.062, 0.055], [0.048, 0.064, 0.048], [0.07, 0.04, 0.038]]);
  wire(MAT.c4WireBlue, [[0.004, 0.046, 0.05], [0.018, 0.038, 0.056], [0.04, 0.028, 0.053], [0.055, 0.012, 0.044]]);
  // Warning label + small antenna/connector.
  b.box(MAT.accentWhite, 0.062, 0.022, 0.004, 0.055, 0.03, 0.029, 0, 0, -0.04);
  b.box(MAT.accentRed, 0.062, 0.006, 0.004, 0.055, 0.03, 0.03, 0, 0, -0.04);
  b.cylY(MAT.c4Dark, 0.006, 0.035, 0.07, 0.075, 0.0, 8);
  b.sphere(MAT.c4Led, 0.006, 0.07, 0.094, 0.0, 1, 1, 1, 8);

  if (!world) b.addBatch(makeC4Hands(), 0, 0, 0, 0, 0, 0);

  return finish('c4', {
    body: b,
    pose: POSES.c4,
    muzzles: [[0, 0, -0.1]],
    flashScale: 0,
    kick: { back: 0.02, up: 0.02, side: 0.015, roll: 0.02, impulse: 6, flashTime: 0 },
    reload: { dip: 0.07, tilt: 0.25 },
  });
}

// ===========================================================================
// Registry
// ===========================================================================

/** @type {Record<string, (world: boolean) => any>} */
export const WEAPON_BUILDERS = {
  knife: buildKnife,
  glock18: buildGlock18,
  usp: buildUSP,
  p228: buildP228,
  deagle: buildDeagle,
  elites: buildElites,
  m3: buildM3,
  xm1014: buildXM1014,
  mp5: buildMP5,
  tmp: buildTMP,
  p90: buildP90,
  mac10: buildMAC10,
  ump45: buildUMP45,
  galil: buildGalil,
  famas: buildFAMAS,
  ak47: buildAK47,
  m4a1: buildM4A1,
  sg552: buildSG552,
  aug: buildAUG,
  scout: buildScout,
  awp: buildAWP,
  g3sg1: buildG3SG1,
  sg550: buildSG550,
  m249: buildM249,
  hegrenade: buildHEGrenade,
  flashbang: buildFlashbang,
  smokegrenade: buildSmokeGrenade,
  c4: buildC4,
};

export const MODEL_IDS = Object.keys(WEAPON_BUILDERS);

/**
 * Build raw geometry for a weapon id. Unknown ids fall back to the knife.
 * @param {string} id
 * @param {{ world?: boolean }} [opts]
 */
export function buildWeaponGeometry(id, opts = {}) {
  const world = !!opts.world;
  const fn = WEAPON_BUILDERS[id] || WEAPON_BUILDERS.knife;
  return fn(world);
}
