/**
 * Assembly of viewmodel and world weapon models from raw procedural builders.
 *
 * - Viewmodel models: each weapon is built once, cached per ViewModel instance,
 *   and consists of a static merged body plus a few animated child groups
 *   (magazines, slide/bolt, suppressor, dual pistols, grenade).
 * - World weapons: compact static meshes shared across all bot instances.
 *   Geometry is cached per weapon id and never disposed by ViewModel.dispose().
 *
 * Materials are shared from materials.js and are never disposed here.
 */

import * as THREE from 'three';
import { PartBatch, disposeGroupGeometries } from './parts.js';
import { buildWeaponGeometry } from './guns.js';
import { WEAPONS, getWeapon } from '../weapons.js';

// ---------------------------------------------------------------------------
// Viewmodel models
// ---------------------------------------------------------------------------

/**
 * Build (but do not cache) the viewmodel model for a weapon id.
 * Returns a descriptor used by ViewModel:
 *   { id, root, pose, muzzles, muzzleSuppressed, flashScale, kick, reload,
 *     mags:[{obj, basePos, baseRot}], bolt:{obj, basePos, travel}|null,
 *     suppressor:{obj}|null, fireParts:[{obj, basePos, baseRot}],
 *     grenade:{obj, basePos, baseRot}|null }
 */
export function buildViewModelModel(weaponId) {
  const raw = buildWeaponGeometry(weaponId, { world: false });
  const root = new THREE.Group();
  root.name = `vm:${weaponId}`;

  // Static body (+ gloved hands merged in by the builder).
  if (raw.body && !raw.body.isEmpty) {
    const bodyGroup = raw.body.build(`${weaponId}:body`);
    root.add(bodyGroup);
  }

  const buildPart = (spec, name) => {
    const g = spec.batch.build(name);
    const pos = spec.pos || [0, 0, 0];
    const rot = spec.rot || [0, 0, 0];
    g.position.set(pos[0], pos[1], pos[2]);
    g.rotation.set(rot[0], rot[1], rot[2]);
    root.add(g);
    return g;
  };

  const mags = (raw.mags || []).map((spec, i) => {
    const obj = buildPart(spec, `${weaponId}:mag${i}`);
    return { obj, basePos: obj.position.clone(), baseRot: obj.rotation.clone(), delay: spec.delay || 0 };
  });

  let bolt = null;
  if (raw.bolt) {
    const obj = buildPart(raw.bolt, `${weaponId}:bolt`);
    bolt = {
      obj,
      basePos: obj.position.clone(),
      baseRot: obj.rotation.clone(),
      travel: raw.bolt.travel ?? 0.03,
    };
  }

  let suppressor = null;
  if (raw.suppressor) {
    const obj = buildPart(raw.suppressor, `${weaponId}:suppressor`);
    suppressor = { obj, basePos: obj.position.clone(), baseRot: obj.rotation.clone() };
  }

  const fireParts = (raw.fireParts || []).map((spec, i) => {
    const obj = buildPart(spec, `${weaponId}:firePart${i}`);
    return { obj, basePos: obj.position.clone(), baseRot: obj.rotation.clone() };
  });

  let grenade = null;
  if (raw.grenade) {
    const obj = buildPart(raw.grenade, `${weaponId}:grenade`);
    grenade = { obj, basePos: obj.position.clone(), baseRot: obj.rotation.clone() };
  }

  return {
    id: weaponId,
    root,
    pose: raw.pose,
    muzzles: raw.muzzles.map((m) => new THREE.Vector3(m[0], m[1], m[2])),
    muzzleSuppressed: raw.muzzleSuppressed ? new THREE.Vector3(...raw.muzzleSuppressed) : null,
    flashScale: raw.flashScale,
    kick: raw.kick,
    reload: raw.reload,
    mags,
    bolt,
    suppressor,
    fireParts,
    grenade,
  };
}

/** Dispose a built viewmodel model's geometries (materials stay shared). */
export function disposeViewModelModel(model) {
  if (!model) return;
  disposeGroupGeometries(model.root);
}

// ---------------------------------------------------------------------------
// World weapons
// ---------------------------------------------------------------------------

/** @type {Map<string, {parts: {geometry: THREE.BufferGeometry, material: THREE.Material}[]}>} */
const WORLD_CACHE = new Map();

function buildWorldGeometry(id) {
  const raw = buildWeaponGeometry(id, { world: true });
  const all = new PartBatch();

  const merge = (batch, pos, rot) => {
    if (!batch || batch.isEmpty) return;
    const p = pos || [0, 0, 0];
    const r = rot || [0, 0, 0];
    all.addBatch(batch, p[0], p[1], p[2], r[0], r[1], r[2]);
  };

  merge(raw.body);
  for (const spec of raw.mags || []) merge(spec.batch, spec.pos, spec.rot);
  if (raw.bolt) merge(raw.bolt.batch, raw.bolt.pos, raw.bolt.rot);
  if (raw.suppressor && raw.worldSuppressor) merge(raw.suppressor.batch, raw.suppressor.pos, raw.suppressor.rot);
  for (const spec of raw.fireParts || []) merge(spec.batch, spec.pos, spec.rot);
  if (raw.grenade) merge(raw.grenade.batch, raw.grenade.pos, raw.grenade.rot);

  // Build one merged mesh per material, then keep only geometry/material pairs
  // so every buildWorldWeapon() call can make fresh lightweight Mesh wrappers.
  const built = all.build(`world:${id}`, { frustumCulled: true });
  const parts = [];
  for (const mesh of built.children) {
    if (mesh.isMesh) parts.push({ geometry: mesh.geometry, material: mesh.material });
  }
  return { parts };
}

/**
 * buildWorldWeapon(weaponId) -> THREE.Group
 *
 * Real-world scale (metres), barrel along −Z, grip near origin. Compact,
 * low-poly, cheap shared materials, no lights, no hands. Safe for every id
 * (unknown ids fall back to a knife, never throws). Geometries and materials
 * are shared between all instances of the same weapon, so don't dispose them
 * per instance.
 */
export function buildWorldWeapon(weaponId) {
  const def = getWeapon(weaponId);
  let id = def ? def.id : 'knife';
  if (!WEAPONS[id]) id = 'knife';

  let cached = WORLD_CACHE.get(id);
  if (!cached) {
    try {
      cached = buildWorldGeometry(id);
    } catch (err) {
      console.warn(`[weapons] world model for "${id}" failed, using knife fallback`, err);
      id = 'knife';
      cached = WORLD_CACHE.get(id) || buildWorldGeometry('knife');
    }
    WORLD_CACHE.set(id, cached);
  }

  const group = new THREE.Group();
  group.name = `world:${id}`;
  for (const part of cached.parts) {
    const mesh = new THREE.Mesh(part.geometry, part.material);
    mesh.frustumCulled = true;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    group.add(mesh);
  }
  return group;
}

/** Number of cached world weapon models (diagnostics/tests). */
export function getWorldCacheSize() {
  return WORLD_CACHE.size;
}

/** Clear the world weapon geometry cache (full teardown / tests). */
export function disposeWorldCache() {
  for (const entry of WORLD_CACHE.values()) {
    for (const part of entry.parts) part.geometry.dispose();
  }
  WORLD_CACHE.clear();
}
