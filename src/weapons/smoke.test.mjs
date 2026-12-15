/**
 * Weapons + viewmodel smoke tests.
 *
 * Runs in plain Node (no DOM / WebGL needed): catalog validation, procedural
 * model construction for all 28 weapons, ViewModel lifecycle, animation timing
 * (reload normalisation, fire/slide, melee/throw/equip completion), suppressor
 * handling, render contract with a mock renderer, and world model invariants.
 *
 * Usage:  node src/weapons/smoke.test.mjs
 */

import * as THREE from 'three';
import * as W from '../weapons.js';
import { ViewModel, buildWorldWeapon, VIEWMODEL_META } from '../viewmodel.js';
import { buildViewModelModel } from './models.js';
import { WEAPON_BUILDERS, MODEL_IDS } from './guns.js';

const WEAPON_IDS = W.WEAPON_IDS;

let failures = 0;
let checks = 0;
function ok(cond, msg) {
  checks++;
  if (!cond) {
    failures++;
    console.error('  ✗ FAIL:', msg);
  }
}
function eq(actual, expected, msg) {
  ok(actual === expected, `${msg} (expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)})`);
}
function section(name) {
  console.log(`\n== ${name}`);
}

const EXPECTED_IDS = [
  'knife', 'glock18', 'usp', 'p228', 'deagle', 'elites', 'm3', 'xm1014', 'mp5', 'tmp',
  'p90', 'mac10', 'ump45', 'galil', 'famas', 'ak47', 'm4a1', 'sg552', 'aug', 'scout',
  'awp', 'g3sg1', 'sg550', 'm249', 'hegrenade', 'flashbang', 'smokegrenade', 'c4',
];
const GUN_CATS = new Set(['pistol', 'shotgun', 'smg', 'rifle', 'sniper', 'mg']);
const CATEGORIES = new Set([...GUN_CATS, 'knife', 'grenade', 'c4']);
const SOUNDS = new Set(['pistol', 'heavy_pistol', 'smg', 'rifle', 'ak', 'shotgun', 'sniper', 'machinegun', 'silenced', 'knife']);
const SECONDARIES = new Set([null, 'scope', 'silencer', 'burst', 'stab']);

// ---------------------------------------------------------------------------
section('1. Catalog: 28 weapons, ids, required fields, values');
// ---------------------------------------------------------------------------
eq(WEAPON_IDS.length, 28, 'WEAPON_IDS length');
eq(JSON.stringify(WEAPON_IDS), JSON.stringify(EXPECTED_IDS), 'id list / order');
ok(JSON.stringify(MODEL_IDS) === JSON.stringify(EXPECTED_IDS), 'every id has a model builder');

const PRICES = {
  knife: 0, glock18: 400, usp: 500, p228: 600, deagle: 650, elites: 800,
  m3: 1700, xm1014: 3000, mp5: 1500, tmp: 1250, p90: 2350, mac10: 1400, ump45: 1700,
  galil: 2000, famas: 2250, ak47: 2500, m4a1: 3100, sg552: 3500, aug: 3500,
  scout: 2750, awp: 4750, g3sg1: 5000, sg550: 4200, m249: 5750,
  hegrenade: 300, flashbang: 200, smokegrenade: 300, c4: 0,
};
const SLOTS = {
  glock18: 2, usp: 2, p228: 2, deagle: 2, elites: 2, knife: 3, hegrenade: 4, flashbang: 4, smokegrenade: 4, c4: 5,
};
const SECONDARY = {
  usp: 'silencer', m4a1: 'silencer', scout: 'scope', awp: 'scope', g3sg1: 'scope', sg550: 'scope',
  sg552: 'scope', aug: 'scope', famas: 'burst', glock18: 'burst', knife: 'stab',
};
const TEAM_RESTRICT = {
  CT: ['usp', 'tmp', 'famas', 'm4a1', 'aug'],
  T: ['glock18', 'elites', 'mac10', 'galil', 'ak47', 'sg552', 'g3sg1', 'sg550', 'c4'],
};
const REQUIRED_FIELDS = [
  'id', 'name', 'slot', 'category', 'price', 'damage', 'pellets', 'magSize', 'reserveAmmo',
  'cycleTime', 'reloadTime', 'spreadDeg', 'moveSpreadDeg', 'recoil', 'rangeModifier',
  'armorPenetration', 'killReward', 'auto', 'speed', 'secondary', 'teams', 'description', 'sound',
];

for (const id of EXPECTED_IDS) {
  const d = W.WEAPONS[id];
  ok(!!d, `def exists: ${id}`);
  if (!d) continue;
  eq(d.id, id, `${id}.id`);
  for (const f of REQUIRED_FIELDS) ok(d[f] !== undefined, `${id}.${f} present`);
  ok(typeof d.name === 'string' && d.name.length > 1, `${id}.name`);
  ok(CATEGORIES.has(d.category), `${id}.category valid (${d.category})`);
  ok([1, 2, 3, 4, 5].includes(d.slot), `${id}.slot valid`);
  ok(d.price === PRICES[id], `${id}.price = ${PRICES[id]}`);
  ok(SOUNDS.has(d.sound), `${id}.sound in enum (${d.sound})`);
  ok(SECONDARIES.has(d.secondary), `${id}.secondary in enum`);
  ok(Array.isArray(d.recoil) === false && typeof d.recoil.up === 'number' && typeof d.recoil.side === 'number', `${id}.recoil shape`);
  ok(d.recoil.up >= 0 && d.recoil.side >= 0, `${id}.recoil non-negative`);
  ok(d.armorPenetration >= 0 && d.armorPenetration <= 1, `${id}.armorPenetration 0..1`);
  ok(d.rangeModifier > 0 && d.rangeModifier <= 1, `${id}.rangeModifier 0..1`);
  ok(d.speed > 0.5 && d.speed <= 1.2, `${id}.speed`);
  ok(Array.isArray(d.teams) && d.teams.length > 0 && d.teams.every((t) => t === 'T' || t === 'CT'), `${id}.teams`);
  ok(typeof d.description === 'string' && d.description.length >= 12, `${id}.description`);
  ok(typeof d.auto === 'boolean', `${id}.auto boolean`);
  ok(d.pellets >= 1 && Number.isInteger(d.pellets), `${id}.pellets integer >= 1`);
  ok(d.killReward >= 0, `${id}.killReward`);
  ok(typeof d.modelKey === 'string', `${id}.modelKey`);
  ok(d.stats && d.stats.damageLabel && d.stats.fireRateLabel && d.stats.magazineLabel, `${id}.stats labels`);

  const gun = GUN_CATS.has(d.category);
  if (gun) {
    ok(d.magSize > 0, `${id} gun magSize > 0`);
    ok(d.reserveAmmo > 0, `${id} gun reserveAmmo > 0`);
    ok(d.cycleTime > 0, `${id} cycleTime > 0`);
    ok(d.reloadTime > 0, `${id} reloadTime > 0`);
    ok(d.damage > 0, `${id} damage > 0`);
    ok(d.spreadDeg > 0, `${id} spreadDeg > 0`);
    ok(d.moveSpreadDeg > 0, `${id} moveSpreadDeg > 0`);
  } else {
    eq(d.pellets, 1, `${id} non-gun pellets = 1`);
    eq(d.recoil.up, 0, `${id} non-gun recoil up = 0`);
  }
  if (d.category === 'knife') {
    eq(d.slot, 3, 'knife slot 3');
    eq(d.price, 0, 'knife price 0');
    eq(d.killReward, 1500, 'knife killReward 1500');
    ok(d.stabDamage > d.damage, 'knife stabDamage > slash damage');
    ok(d.stabCycle > 0 && d.meleeRange > 0, 'knife melee helpers');
  }
  if (d.category === 'c4') {
    eq(d.slot, 5, 'c4 slot 5');
    eq(d.price, 0, 'c4 price 0');
    eq(d.teams.join(','), 'T', 'c4 T only');
    ok(d.plantTime === 3 && d.defuseTime === 10 && d.defuseKitTime === 5 && d.bombTimer === 35 && d.blastRadius > 0, 'c4 timers/blast helpers');
  }
  if (d.category === 'grenade') {
    ok(d.fuseTime > 0 && d.radius > 0 && d.maxCarry >= 1 && d.throwSpeed > 0, `${id} grenade helpers`);
    eq(d.price, id === 'flashbang' ? 200 : 300, `${id} price`);
  }
  if (gun) {
    if (id === 'm4a1') ok(d.defaultSuppressed === true, 'm4a1 defaultSuppressed');
    if (id === 'glock18' || id === 'famas') {
      eq(d.secondary, 'burst', `${id} burst secondary`);
      eq(d.burstCount, 3, `${id} burstCount 3`);
      ok(d.burstCycle > 0, `${id} burstCycle > 0`);
    }
    if (d.secondary === 'silencer') {
      ok(d.silencedSound === 'silenced', `${id} silencedSound`);
      eq(d.teams.length, 1, `${id} team-exclusive`);
    }
    if (d.secondary === 'scope') {
      ok(Array.isArray(d.scopeFovs) && d.scopeFovs.length >= 1 && d.scopeFovs.every((f) => f > 0 && f < 90), `${id} scopeFovs`);
      ok(d.scopeFovs[0] >= d.scopeFovs[d.scopeFovs.length - 1], `${id} scope zoom ordering`);
    } else {
      ok(!d.scopeFovs, `${id} no scopeFovs without scope`);
    }
  }
}

// Secondary mapping (exact contract).
for (const id of EXPECTED_IDS) {
  eq(W.WEAPONS[id].secondary, SECONDARY[id] ?? null, `${id}.secondary mapping`);
}
// Team restrictions (exact contract).
for (const id of EXPECTED_IDS) {
  const d = W.WEAPONS[id];
  for (const team of ['CT', 'T']) {
    const exclusive = TEAM_RESTRICT[team].includes(id);
    const otherExclusive = TEAM_RESTRICT[team === 'CT' ? 'T' : 'CT'].includes(id);
    if (exclusive) eq(d.teams.join(','), team, `${id} ${team}-only`);
    else if (otherExclusive) eq(d.teams.join(','), team === 'CT' ? 'T' : 'CT', `${id} ${team} excluded`);
    else ok(d.teams.includes('CT') && d.teams.includes('T'), `${id} available to both`);
  }
}
// Spot checks against the interface numbers.
const spot = {
  glock18: { damage: 25, magSize: 20, reserveAmmo: 120 },
  usp: { damage: 34, magSize: 12, reserveAmmo: 100 },
  p228: { damage: 32, magSize: 13, reserveAmmo: 52 },
  deagle: { damage: 54, magSize: 7, reserveAmmo: 35 },
  elites: { damage: 36, magSize: 30, reserveAmmo: 120 },
  m3: { damage: 20, pellets: 9, magSize: 8, reserveAmmo: 32 },
  xm1014: { damage: 20, pellets: 6, magSize: 7, reserveAmmo: 32 },
  mp5: { damage: 26, magSize: 30, reserveAmmo: 120 },
  tmp: { damage: 20, magSize: 30, reserveAmmo: 120 },
  p90: { damage: 21, magSize: 50, reserveAmmo: 100 },
  mac10: { damage: 29, magSize: 30, reserveAmmo: 100 },
  ump45: { damage: 30, magSize: 25, reserveAmmo: 100 },
  galil: { damage: 30, magSize: 35, reserveAmmo: 90 },
  famas: { damage: 30, magSize: 25, reserveAmmo: 90 },
  ak47: { damage: 36, magSize: 30, reserveAmmo: 90 },
  m4a1: { damage: 33, magSize: 30, reserveAmmo: 90 },
  sg552: { damage: 33, magSize: 30, reserveAmmo: 90 },
  aug: { damage: 32, magSize: 30, reserveAmmo: 90 },
  scout: { damage: 75, magSize: 10, reserveAmmo: 90 },
  awp: { damage: 115, magSize: 10, reserveAmmo: 30 },
  g3sg1: { damage: 80, magSize: 20, reserveAmmo: 90 },
  sg550: { damage: 70, magSize: 20, reserveAmmo: 90 },
  m249: { damage: 32, magSize: 100, reserveAmmo: 200 },
};
for (const [id, fields] of Object.entries(spot)) {
  for (const [k, v] of Object.entries(fields)) eq(W.WEAPONS[id][k], v, `${id}.${k} spot`);
}
// Cycle times ≈ interface RPMs.
const RPM = { glock18: 400, usp: 352, p228: 400, deagle: 267, elites: 300, m3: 85, xm1014: 171, mp5: 750, tmp: 857, p90: 857, mac10: 800, ump45: 600, galil: 666, famas: 666, ak47: 600, m4a1: 666, sg552: 727, aug: 666, scout: 75, awp: 41, g3sg1: 240, sg550: 240, m249: 750 };
for (const [id, rpm] of Object.entries(RPM)) {
  const actual = 60 / W.WEAPONS[id].cycleTime;
  ok(Math.abs(actual - rpm) / rpm < 0.025, `${id} fire rate ≈ ${rpm} rpm (got ${actual.toFixed(1)})`);
}
eq(W.WEAPONS.m3.pellets, 9, 'm3 9 pellets');
eq(W.WEAPONS.xm1014.pellets, 6, 'xm1014 6 pellets');
eq(W.WEAPONS.xm1014.auto, true, 'xm1014 auto');
eq(W.WEAPONS.m3.auto, false, 'm3 pump (not auto)');
eq(W.WEAPONS.hegrenade.damage, 98, 'HE max damage 98');
eq(W.WEAPONS.c4.price, 0, 'c4 price 0');
ok(W.WEAPONS.knife.speed >= 1.05, 'knife speed bonus');
eq(W.WEAPONS.awp.killReward, 100, 'AWP killReward 100');
eq(W.WEAPONS.knife.killReward, 1500, 'knife killReward 1500');
eq(W.WEAPONS.m3.killReward, 900, 'm3 killReward 900');
eq(W.WEAPONS.mp5.killReward, 600, 'mp5 killReward 600');
ok(W.WEAPONS.awp.speed < 0.9, 'AWP slow movement');

// Derived helpers.
eq(W.BUY_CATEGORIES.length, 7, 'BUY_CATEGORIES count');
ok(W.BUY_CATEGORIES.every((c) => c.id && c.label && c.weaponIds.length > 0), 'BUY_CATEGORIES populated');
ok(W.SCOPED_WEAPON_IDS.join(',') === 'sg552,aug,scout,awp,g3sg1,sg550', 'SCOPED_WEAPON_IDS');
ok(W.SILENCED_WEAPON_IDS.join(',') === 'usp,m4a1', 'SILENCED_WEAPON_IDS');
ok(W.BURST_WEAPON_IDS.join(',') === 'glock18,famas', 'BURST_WEAPON_IDS');
eq(W.WEAPONS_BY_SLOT[1].length, 18, 'primary slot count');
eq(W.WEAPONS_BY_SLOT[2].length, 5, 'pistol slot count');
eq(W.WEAPONS_BY_SLOT[3].join(','), 'knife', 'knife slot');
eq(W.WEAPONS_BY_SLOT[4].length, 3, 'grenade slot count');
eq(W.WEAPONS_BY_SLOT[5].join(','), 'c4', 'c4 slot');
ok(W.TEAM_WEAPON_IDS.T.length + W.TEAM_WEAPON_IDS.CT.length - W.SHARED_WEAPON_IDS.length === 28, 'team sets partition 28');
eq(W.isWeaponAvailable('ak47', 'T'), true, 'ak47 T');
eq(W.isWeaponAvailable('ak47', 'CT'), false, 'ak47 not CT');
eq(W.isWeaponAvailable('m4a1', 'CT'), true, 'm4a1 CT');
eq(W.isWeaponAvailable('m4a1', 'T'), false, 'm4a1 not T');
eq(W.isWeaponAvailable('hegrenade', 'CT'), true, 'HE both');
eq(W.getWeapon('ak').id, 'ak47', 'alias lookup');
eq(W.getWeapon('nope'), null, 'unknown lookup null');
eq(W.getShotSound('m4a1', true), 'silenced', 'silenced sound lookup');
eq(W.getShotSound('m4a1', false), 'rifle', 'unsilenced sound lookup');
eq(W.getScopeFovs('awp').length, 2, 'AWP scope fovs');
eq(W.getScopeFovs('knife').length, 0, 'knife no scope fovs');

// ---------------------------------------------------------------------------
section('2. Viewmodel geometry: all 28 models construct, budget, parts');
// ---------------------------------------------------------------------------
let totalMeshes = 0;
let totalTris = 0;
for (const id of EXPECTED_IDS) {
  let m;
  try {
    m = buildViewModelModel(id);
  } catch (err) {
    ok(false, `buildViewModelModel(${id}) threw: ${err.message}`);
    continue;
  }
  ok(m.root instanceof THREE.Group, `${id} model root group`);
  ok(m.muzzles.length >= 1, `${id} has muzzle anchor(s)`);
  ok(m.pose && m.pose.pos.length === 3 && m.pose.rot.length === 3, `${id} pose`);
  ok(m.kick && m.kick.impulse > 0, `${id} kick config`);
  ok(m.reload && m.reload.dip >= 0, `${id} reload config`);
  let meshes = 0;
  let tris = 0;
  m.root.traverse((o) => {
    if (o.isMesh) {
      meshes++;
      tris += (o.geometry.index ? o.geometry.index.count : o.geometry.attributes.position.count) / 3;
    }
  });
  totalMeshes += meshes;
  totalTris += tris;
  ok(meshes >= 1 && meshes <= 40, `${id} mesh/draw count reasonable (${meshes})`);
  ok(tris <= 20000, `${id} triangle budget (${Math.round(tris)})`);
  const gun = GUN_CATS.has(W.WEAPONS[id].category);
  ok(gun ? m.flashScale > 0 : m.flashScale === 0, `${id} flashScale (${m.flashScale})`);
  if (['usp', 'm4a1'].includes(id)) {
    ok(!!m.suppressor, `${id} has detachable suppressor mesh`);
    ok(!!m.muzzleSuppressed, `${id} has suppressed muzzle anchor`);
  } else {
    ok(!m.suppressor, `${id} has no suppressor mesh`);
  }
  if (id === 'elites') {
    eq(m.fireParts.length, 2, 'elites two fire parts');
    eq(m.muzzles.length, 2, 'elites two muzzles');
  }
  if (id === 'knife' || id === 'hegrenade' || id === 'flashbang' || id === 'smokegrenade' || id === 'c4') {
    ok(!m.bolt, `${id} no bolt`);
  }
  if (['hegrenade', 'flashbang', 'smokegrenade'].includes(id)) {
    ok(!!m.grenade, `${id} separate throwable grenade group`);
  } else {
    ok(!m.grenade, `${id} no throwable group`);
  }
  if (id === 'elites') ok(m.mags.length === 0, 'elites no separate mags');
  else if (!['knife', 'm3', 'xm1014', 'p90', 'scout', 'hegrenade', 'flashbang', 'smokegrenade', 'c4'].includes(id)) {
    ok(m.mags.length >= 1, `${id} has detachable magazine(s)`);
  }
  ok(m.mags.every((g) => g.basePos instanceof THREE.Vector3 && g.obj instanceof THREE.Group), `${id} mag records`);
}
console.log(`  models: 28 built, ${totalMeshes} meshes total (${(totalMeshes / 28).toFixed(1)} avg), ${Math.round(totalTris)} tris total (${Math.round(totalTris / 28)} avg)`);
ok(totalMeshes / 28 < 25, 'average meshes per viewmodel < 25');
ok(totalTris / 28 < 14000, 'average triangles per viewmodel < 14k');

// ---------------------------------------------------------------------------
section('2b. Framing: all viewmodels sit lower-right and keep the crosshair clear');
// ---------------------------------------------------------------------------
{
  // Project every model vertex through a 55° vertical FOV / 16:9 camera at the
  // origin, using the model's idle pose (no sway/bob). The crosshair "safe" box
  // is ±0.055 NDC horizontally / ±0.097 vertically (about ±35 px at 720p).
  const TAN_F = Math.tan((55 * Math.PI / 180) / 2);
  const ASPECT = 16 / 9;
  const SAFE_X = 0.055;
  const SAFE_Y = 0.097;
  for (const id of EXPECTED_IDS) {
    const m = buildViewModelModel(id);
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(m.pose.rot[0], m.pose.rot[1], m.pose.rot[2], 'YXZ'));
    const p = new THREE.Vector3(...m.pose.pos);
    const v = new THREE.Vector3();
    m.root.updateMatrixWorld(true);
    let closest = Infinity;
    let closestNx = 0;
    let closestNy = 0;
    m.root.traverse((o) => {
      if (!o.isMesh) return;
      o.updateWorldMatrix(true, false);
      const pos = o.geometry.attributes.position;
      for (let i = 0; i < pos.count; i += 3) {
        v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld).applyQuaternion(q).add(p);
        if (v.z > -0.12) continue; // parts at/behind the camera plane are off-screen
        const nx = (v.x / -v.z) / (TAN_F * ASPECT);
        const ny = (v.y / -v.z) / TAN_F;
        const d = Math.hypot(nx, ny);
        if (d < closest) {
          closest = d;
          closestNx = nx;
          closestNy = ny;
        }
      }
    });
    ok(Number.isFinite(closest), `${id} projects geometry`);
    const covers = Math.abs(closestNx) < SAFE_X && Math.abs(closestNy) < SAFE_Y;
    ok(!covers, `${id} keeps crosshair clear (closest NDC ${closest.toFixed(3)} at ${closestNx.toFixed(2)},${closestNy.toFixed(2)})`);
    ok(closest > 0.15, `${id} has ≥0.15 NDC margin from screen centre (${closest.toFixed(2)})`);
    const pose = m.pose;
    ok(pose.pos[0] > 0.12, `${id} sits right of centre (x=${pose.pos[0]})`);
    ok(pose.pos[1] < -0.06, `${id} sits below centre (y=${pose.pos[1]})`);
    ok(pose.pos[2] < -0.35, `${id} sits in front of camera (z=${pose.pos[2]})`);
  }
}

// ---------------------------------------------------------------------------
section('3. Builders: world flag skips hands; geometry sane');
// ---------------------------------------------------------------------------
for (const id of EXPECTED_IDS) {
  const rawWorld = WEAPON_BUILDERS[id](true);
  const rawVm = WEAPON_BUILDERS[id](false);
  ok(!!rawWorld.body, `${id} raw world body`);
  const wTris = (() => {
    let n = 0;
    rawWorld.body.buckets.forEach((geos) => geos.forEach((g) => (n += g.attributes.position.count / 3)));
    return n;
  })();
  const vTris = (() => {
    let n = 0;
    rawVm.body.buckets.forEach((geos) => geos.forEach((g) => (n += g.attributes.position.count / 3)));
    return n;
  })();
  if (!['elites'].includes(id)) {
    ok(vTris > wTris, `${id} viewmodel body includes hands (${Math.round(vTris)} > ${Math.round(wTris)})`);
  }
}

// ---------------------------------------------------------------------------
section('4. World weapons: all ids, shared assets, dimensions, no lights');
// ---------------------------------------------------------------------------
const worldInstances = new Map();
for (const id of EXPECTED_IDS) {
  let g;
  try {
    g = buildWorldWeapon(id);
  } catch (err) {
    ok(false, `buildWorldWeapon(${id}) threw: ${err.message}`);
    continue;
  }
  ok(g instanceof THREE.Group, `${id} world group`);
  ok(g.children.length >= 1, `${id} world has meshes`);
  ok(g.children.every((c) => c.isMesh), `${id} world only meshes`);
  let hasLight = false;
  g.traverse((o) => {
    if (o.isLight) hasLight = true;
  });
  ok(!hasLight, `${id} world has no lights`);
  const box = new THREE.Box3().setFromObject(g);
  const size = box.getSize(new THREE.Vector3());
  ok(Number.isFinite(size.x) && Number.isFinite(size.y) && Number.isFinite(size.z), `${id} finite bounds`);
  const cat = W.WEAPONS[id].category;
  if (GUN_CATS.has(cat)) {
    // Gun points along −Z: the barrel side should extend further than the stock side
    // for long guns; at minimum it must be longer than 0.15 m on Z.
    ok(size.z > 0.15, `${id} world length along Z (${size.z.toFixed(2)}m)`);
    ok(box.min.z < -0.08, `${id} world barrel extends to −Z (min z ${box.min.z.toFixed(2)})`);
    ok(box.max.z > 0.05, `${id} world has rear/stock toward +Z (max z ${box.max.z.toFixed(2)})`);
    ok(Math.abs(box.max.x - box.min.x) < 0.35, `${id} world compact in X (${size.x.toFixed(2)}m)`);
    ok(Math.abs(box.max.y - box.min.y) < 0.5, `${id} world compact in Y (${size.y.toFixed(2)}m)`);
    // Grip near origin: bounds contain origin or are within a few cm.
    ok(box.min.y < 0.02 && box.max.y > 0.0, `${id} world straddles trigger/bore height`);
  }
  worldInstances.set(id, g);
}
// Shared geometry/materials between instances of the same weapon.
const ak1 = buildWorldWeapon('ak47');
const ak2 = buildWorldWeapon('ak47');
ok(ak1.children[0].geometry === ak2.children[0].geometry, 'world AK shares geometry');
ok(ak1.children[0].material === ak2.children[0].material, 'world AK shares material');
ok(ak1.children[0].geometry === worldInstances.get('ak47').children[0].geometry, 'world AK cached geometry');
const fallback = buildWorldWeapon('definitely-not-a-weapon');
ok(fallback instanceof THREE.Group && fallback.children.length > 0, 'world unknown id falls back safely');
const fbNull = buildWorldWeapon(null);
ok(fbNull instanceof THREE.Group && fbNull.children.length > 0, 'world null id falls back safely');
const m4w = worldInstances.get('m4a1');
ok(m4w.children.length >= 3, 'world M4 includes suppressor materials');
const uspw = worldInstances.get('usp');
const uspBox = new THREE.Box3().setFromObject(uspw);
ok(uspBox.min.z > -0.2, `world USP is pistol-length (min z ${uspBox.min.z.toFixed(2)})`);

// ---------------------------------------------------------------------------
section('5. ViewModel: lifecycle, render contract, suppressors');
// ---------------------------------------------------------------------------
ok(VIEWMODEL_META && VIEWMODEL_META.fov === 55 && VIEWMODEL_META.modelIds.length === 28, 'VIEWMODEL_META');
const vm = new ViewModel();
ok(vm.scene instanceof THREE.Scene, 'own scene');
ok(vm.camera instanceof THREE.PerspectiveCamera, 'own camera');
eq(vm.camera.fov, 55, 'camera fov 55');
ok(vm.camera.near === 0.01 && vm.camera.far === 10, 'camera near/far');
ok(vm.scene !== null && vm.root.parent === vm.scene, 'root in own scene');
let ownLights = 0;
vm.scene.traverse((o) => {
  if (o.isLight) ownLights++;
});
ok(ownLights >= 2, `own lights present (${ownLights})`);

// renderer mock: verify clearDepth before render, exact scene/camera, no clear().
const events = [];
const mockRenderer = {
  _target: null,
  clearDepth() { events.push('clearDepth'); },
  clear() { events.push('clear'); },
  render(scene, camera) { events.push('render'); this._last = { scene, camera }; },
  getRenderTarget() { return this._target; },
  setRenderTarget(t) { this._target = t; },
  getActiveCubeFace() { return 0; },
  getActiveMipmapLevel() { return 0; },
  xr: { enabled: false },
};
vm.setWeapon('ak47');
vm._envTried = true; // skip PMREM baking (needs real WebGL); preview verifies it in-browser
vm.render(mockRenderer);
eq(events.join(','), 'clearDepth,render', 'render() calls clearDepth then render only (no clear)');
ok(mockRenderer._last.scene === vm.scene, 'render uses own scene');
ok(mockRenderer._last.camera === vm.camera, 'render uses own camera');
events.length = 0;

// setAspect
vm.setAspect(16 / 10);
ok(Math.abs(vm.camera.aspect - 1.6) < 1e-9, 'setAspect updates camera.aspect');
vm.setAspect(16 / 9);
vm.setAspect('bad');
vm.setAspect(-3);
ok(Math.abs(vm.camera.aspect - 16 / 9) < 1e-9, 'setAspect ignores invalid values');

// setWeapon for every id + unknown + null.
for (const id of EXPECTED_IDS) {
  vm.setWeapon(id);
  eq(vm._id, id, `setWeapon(${id}) active`);
  ok(vm._model.root.visible === true, `${id} visible`);
  vm.update(1 / 60, { speed: 2, moving: true, mouseDX: 3, mouseDY: -2 });
}
vm.setWeapon('unknown-id');
eq(vm._id, 'knife', 'unknown weapon falls back to knife');
vm.setWeapon(null);
eq(vm._id, 'knife', 'null weapon falls back to knife');
vm.setWeapon('ak47');
eq(vm.root.position.x > 0 && vm.root.position.y < 0 && vm.root.position.z < 0, true, 'weapon sits lower-right in front of camera');

// setVisible
vm.setVisible(false);
eq(vm.root.visible, false, 'setVisible(false) hides root');
vm.setVisible(true);
eq(vm.root.visible, true, 'setVisible(true) shows root');

// Suppressor state (m4a1 default on; usp default off; toggle; memory; non-suppressor no-op)
vm.setWeapon('m4a1');
eq(vm._suppressed, true, 'm4a1 suppressed by default');
eq(vm._model.suppressor.obj.visible, true, 'm4a1 can visible by default');
vm.setSuppressed('m4a1', false);
eq(vm._suppressed, false, 'm4a1 setSuppressed false');
eq(vm._model.suppressor.obj.visible, false, 'm4a1 can hidden');
vm.setSuppressed('m4a1', true);
eq(vm._model.suppressor.obj.visible, true, 'm4a1 can shown');
vm.setWeapon('usp');
eq(vm._suppressed, false, 'usp unsuppressed by default');
eq(vm._model.suppressor.obj.visible, false, 'usp can hidden by default');
vm.setSuppressed('usp', true);
eq(vm._suppressed, true, 'usp setSuppressed true');
eq(vm._model.suppressor.obj.visible, true, 'usp can shown');
vm.setWeapon('ak47');
vm.setSuppressed('usp', false); // remembers while not current
vm.setWeapon('usp');
eq(vm._suppressed, false, 'usp remembers suppressed=false across switches');
vm.setWeapon('usp', { suppressed: true });
eq(vm._suppressed, true, 'setWeapon opts.suppressed override');
eq(vm._model.suppressor.obj.visible, true, 'usp opts suppressed can visible');
vm.setWeapon('m4a1', { suppressed: false });
eq(vm._suppressed, false, 'setWeapon m4a1 opts.suppressed false');
eq(vm._model.suppressor.obj.visible, false, 'm4a1 opts unsuppressed can hidden');
// setSuppressed must never throw for any weapon id (including unknown / bad types)
let threw = false;
try {
  for (const id of [...EXPECTED_IDS, 'bogus', '', null, undefined, 42]) {
    vm.setSuppressed(id, true);
    vm.setSuppressed(id, false);
    vm.setSuppressed(id, 1);
  }
} catch (err) {
  threw = true;
}
ok(!threw, 'setSuppressed never throws for any input');
// Ensure non-suppressor weapons never show a can or claim suppressed.
vm.setWeapon('ak47');
vm.setSuppressed('ak47', true);
eq(vm._suppressed, false, 'ak47 cannot be suppressed');
ok(!vm._model.suppressor, 'ak47 has no suppressor');

// ---------------------------------------------------------------------------
section('6. Animations: fire, bolt/slide, dual alternation, flash, reload timing');
// ---------------------------------------------------------------------------
const step = (n, state = {}) => {
  for (let i = 0; i < n; i++) vm.update(1 / 60, state);
};

// Fire: flash for guns, none for melee/throwables; bolt/slide travel; spring settles.
vm.setWeapon('ak47');
step(30);
const akModel = vm._model;
const baseBoltZ = akModel.bolt.basePos.z;
vm.triggerFire();
step(2);
ok(vm._flashGroup.visible === true, 'AK flash visible right after fire');
ok(vm._flashLight.intensity > 0, 'AK flash light on');
ok(akModel.bolt.obj.position.z > baseBoltZ + 0.005, 'AK bolt/charging handle cycles back on fire');
const flashPos = vm._flashGroup.position.clone();
const muzzle = akModel.muzzles[0];
ok(Math.abs(flashPos.x - muzzle.x) < 1e-6 && Math.abs(flashPos.y - muzzle.y) < 1e-6 && Math.abs(flashPos.z - (muzzle.z - 0.018)) < 1e-6, 'flash anchored at AK muzzle');
step(60);
ok(vm._flashGroup.visible === false, 'AK flash expires');
eq(vm._flashLight.intensity, 0, 'AK flash light off after expiry');
ok(Math.abs(akModel.bolt.obj.position.z - baseBoltZ) < 0.004, 'AK bolt returns to battery');

// Suppressed fire is dimmer / anchored at suppressor tip.
vm.setWeapon('m4a1', { suppressed: true });
step(30);
vm.triggerFire();
step(1);
ok(vm._flashGroup.visible, 'suppressed M4 still has a small flash');
ok(vm._flashGroup.position.z < vm._model.muzzleSuppressed.z + 0.02, 'suppressed M4 flash at can tip');
const supScale = vm._flashGroup.scale.x;
step(40);
vm.setWeapon('m4a1', { suppressed: false });
step(30);
vm.triggerFire();
step(1);
ok(vm._flashGroup.position.z > vm._model.muzzleSuppressed.z + 0.1, 'unsuppressed M4 flash at flash hider');
ok(vm._flashGroup.scale.x > supScale, 'unsuppressed flash is larger than suppressed');
step(40);

// Knife/grenade/C4 fire: no flash, no throw.
for (const id of ['knife', 'hegrenade', 'flashbang', 'smokegrenade', 'c4']) {
  vm.setWeapon(id);
  step(24);
  vm.triggerFire();
  step(1);
  ok(vm._flashGroup.visible === false, `${id} triggerFire shows no muzzle flash`);
  vm.update(1 / 60, {});
}

// Dual elites alternate hands: first shot right (part 0), second left (part 1).
vm.setWeapon('elites');
step(30);
const el = vm._model;
vm.triggerFire();
step(1);
ok(el.fireParts[0].obj.position.z > el.fireParts[0].basePos.z + 0.005, 'elites shot 1 kicks right pistol');
ok(el.fireParts[1].obj.position.z < el.fireParts[1].basePos.z + 0.002, 'elites shot 1 leaves left pistol');
ok(vm._flashGroup.position.x > 0, 'elites shot 1 flash on right muzzle');
step(45);
vm.triggerFire();
step(1);
ok(el.fireParts[1].obj.position.z > el.fireParts[1].basePos.z + 0.005, 'elites shot 2 kicks left pistol');
ok(vm._flashGroup.position.x < el.fireParts[0].basePos.x + 0.05, 'elites shot 2 flash on left muzzle');
step(60);

// Reload normalisation: duration D; active until D, then reset. Test several durations.
for (const [id, dur] of [['ak47', 2.5], ['usp', 2.2], ['awp', 2.9], ['m4a1', 3.0], ['m249', 4.8], ['m3', 3.0]]) {
  vm.setWeapon(id);
  step(30);
  const model = vm._model;
  vm.triggerReload(dur);
  eq(vm._reload.active, true, `${id} reload active after trigger`);
  // Halfway: still reloading, gun dipped below idle height.
  step(Math.floor(dur * 30));
  ok(vm._reload.active === true, `${id} still reloading at ~50%`);
  ok(vm._reload.t / vm._reload.dur > 0.45 && vm._reload.t / vm._reload.dur < 0.6, `${id} reload progress ~half`);
  if (model.mags.length) {
    const mag = model.mags[0];
    const visibleOrSwapped = mag.obj.visible === false || Math.abs(mag.obj.position.y - mag.basePos.y) > 0.02;
    ok(visibleOrSwapped || id === 'usp', `${id} mag is being swapped mid-reload`);
  }
  // Advance a hair past the duration: reload must have completed exactly on time.
  step(Math.ceil((dur - vm._reload.t) * 60) + 1);
  eq(vm._reload.active, false, `${id} reload finishes at duration ${dur}s`);
  for (const m of model.mags) {
    ok(m.obj.visible === true, `${id} mag visible after reload`);
    ok(m.obj.position.distanceTo(m.basePos) < 1e-6, `${id} mag back at base`);
  }
  // One more frame: gun back up at idle pose (compare to pose y within a small epsilon).
  step(1);
  const idleY = model.pose.pos[1] * 1;
  ok(Math.abs(vm.root.position.y - idleY) < 0.045, `${id} pose returns after reload`);
}
// Reload duration fallback when called with no/invalid argument.
vm.setWeapon('mp5');
step(20);
vm.triggerReload();
ok(vm._reload.active === true && Math.abs(vm._reload.dur - 2.6) < 1e-9, 'triggerReload() falls back to def.reloadTime');
vm.triggerReload(0.5);
ok(Math.abs(vm._reload.dur - 0.5) < 1e-9, 'triggerReload(0.5) normalised to 0.5s');
step(31);
eq(vm._reload.active, false, 'short 0.5s reload completes in 0.5s');
// Reload cancels cleanly if a new weapon/equip/melee interrupts it.
vm.triggerReload(3);
step(10);
ok(vm._reload.active, 'reload running before interrupt');
vm.triggerEquip();
eq(vm._reload.active, false, 'equip cancels reload');
step(40);
vm.triggerReload(3);
step(10);
vm.triggerMelee(false);
eq(vm._reload.active, false, 'melee cancels reload');
step(40);
vm.triggerReload(3);
step(10);
vm.triggerThrow();
eq(vm._reload.active, false, 'throw cancels reload');
step(50);

// Equip duration ~0.36s: starts low, returns to idle by 0.4s.
vm.setWeapon('ak47');
step(30);
vm.triggerEquip();
step(1);
const lowY = vm.root.position.y;
step(25); // ~0.43s total
const settledY = vm.root.position.y;
ok(lowY < settledY - 0.05, 'equip starts with the weapon lowered');
ok(Math.abs(settledY - vm._model.pose.pos[1]) < 0.04, 'equip settles back to idle pose');
ok(vm._equip.active === false, 'equip finishes within ~0.4s');

// Melee: slash and stab both run their duration and restore the pose.
vm.setWeapon('knife');
step(30);
const knifeIdle = vm.root.position.clone();
vm.triggerMelee(false);
step(8);
ok(vm.root.position.distanceTo(knifeIdle) > 0.02, 'slash moves the knife');
ok(vm._melee.active, 'slash active mid-swing');
step(30);
eq(vm._melee.active, false, 'slash completes (~0.44s)');
step(2);
ok(vm.root.position.distanceTo(knifeIdle) < 0.05, 'slash returns near idle');
vm.triggerMelee(true);
step(14);
ok(vm.root.position.distanceTo(knifeIdle) > 0.02, 'stab moves the knife');
step(35);
eq(vm._melee.active, false, 'stab completes (~0.58s)');
step(2);
ok(vm.root.position.distanceTo(knifeIdle) < 0.05, 'stab returns near idle');

// Throw: wind-up, grenade leaves hand, returns/reset after completion.
vm.setWeapon('hegrenade');
step(30);
const gObj = vm._model.grenade.obj;
const gBase = vm._model.grenade.basePos.clone();
const restG = vm.root.position.clone();
vm.triggerThrow();
step(8);
ok(vm.root.position.distanceTo(restG) > 0.02, 'throw wind-up moves the model');
ok(gObj.visible === true, 'grenade in hand during wind-up');
step(16); // t≈0.4s: release
ok(gObj.visible === true, 'grenade visible while flying');
ok(gObj.position.z < gBase.z - 0.2, 'grenade flies forward during throw');
ok(gObj.visible === false || gObj.position.z < gBase.z - 0.2, 'grenade release');
step(25);
eq(vm._throw.active, false, 'throw completes (~0.62s)');
step(2);
ok(gObj.visible === true && gObj.position.distanceTo(gBase) < 1e-6, 'grenade resets after throw');
// Throw on non-grenade model is harmless.
vm.setWeapon('c4');
step(20);
vm.triggerThrow();
step(45);
eq(vm._throw.active, false, 'throw on c4 completes safely');
eq(vm._throw.active, false, 'throw finished');
// Melee on gun / reload on knife etc. never throw.
vm.setWeapon('m4a1');
step(20);
vm.triggerMelee(true);
step(45);
vm.triggerReload(1.0);
step(70);
vm.triggerThrow();
step(45);
vm.setWeapon('knife');
step(10);
vm.triggerReload(0.8);
step(60);
ok(true, 'cross-weapon animation triggers are safe');

// Update robustness: extreme/NaN state values must not produce NaN transforms.
vm.setWeapon('ak47');
step(20);
for (const bad of [
  { speed: 1e9, moving: true, onGround: true, crouch: true, mouseDX: 1e9, mouseDY: -1e9 },
  { speed: NaN, moving: true, mouseDX: NaN, mouseDY: NaN },
  { speed: undefined },
  null,
  undefined,
]) {
  vm.update(1 / 60, bad);
  ok(Number.isFinite(vm.root.position.x) && Number.isFinite(vm.root.position.y) && Number.isFinite(vm.root.position.z), 'finite position under extreme state');
  ok(Number.isFinite(vm.root.rotation.x) && Number.isFinite(vm.root.rotation.y) && Number.isFinite(vm.root.rotation.z), 'finite rotation under extreme state');
}
vm.update(5, {}); // huge dt is clamped internally
vm.update(-1, {});
vm.update(NaN, {});
ok(Number.isFinite(vm.root.position.x), 'finite after bad dt');
vm.update(1 / 60, { speed: 5.4, moving: true, onGround: true, mouseDX: 40, mouseDY: 0 });
step(30, { speed: 5.4, moving: true, onGround: true, mouseDX: 40, mouseDY: 0 });
ok(vm.root.position.x > 0.15, 'gun stays in the right half even at full strafe/sway');
ok(Math.abs(vm.root.position.y) < 0.35, 'gun stays low in view');

// Perf: update cost is tiny.
vm.setWeapon('ak47');
step(20);
const t0 = performance.now();
for (let i = 0; i < 20000; i++) vm.update(1 / 120, { speed: 4, moving: true, onGround: true, mouseDX: 2, mouseDY: 1 });
const elapsed = performance.now() - t0;
console.log(`  update() cost: ${(elapsed / 20000 * 1000).toFixed(2)} µs/frame over 20k frames`);
ok(elapsed / 20000 < 0.2, 'update() well under 0.2 ms/frame');

// Dispose is safe and idempotent.
vm.dispose();
vm.dispose();
eq(vm._models.size, 0, 'dispose clears model cache');
ok(vm.root.parent === null, 'dispose clears scene');
let disposedThrew = false;
try {
  vm.setWeapon('ak47');
  vm.triggerFire();
  vm.update(1 / 60, {});
  vm.setVisible(true);
  vm.setSuppressed('usp', true);
} catch (err) {
  disposedThrew = true;
}
ok(!disposedThrew, 'calls after dispose never throw');

// ---------------------------------------------------------------------------
section('7. Summary');
// ---------------------------------------------------------------------------
if (failures) {
  console.error(`\nFAILED: ${failures} of ${checks} checks failed.`);
  process.exit(1);
} else {
  console.log(`\nPASS: ${checks} checks across catalog, geometry, world models, viewmodel lifecycle & animation.`);
}
