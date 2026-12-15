/**
 * CS 1.6 Web — weapon catalog.
 *
 * Original, fan-made tribute data. All 28 Counter-Strike 1.6 weapon ids live in
 * `WEAPONS`; values are tuned in the spirit of the original game (prices, damage,
 * fire rates, movement speeds, kill rewards, team restrictions, secondary modes)
 * but are plain data and safe to tweak.
 *
 * Units & conventions
 * -------------------
 * - `cycleTime` / `reloadTime` / `burstCycle` are seconds.
 * - `spreadDeg` / `moveSpreadDeg` are half-angle cone values in degrees.
 * - `recoil.up` / `recoil.side` are per-shot view kick in radians-ish units
 *   (the game scales them when applying camera recoil).
 * - `rangeModifier` is the damage multiplier applied per 10 m travelled.
 * - `armorPenetration` is the fraction of damage that ignores armor (0..1).
 * - `speed` is a movement multiplier (1.0 == base run speed).
 * - `secondary` describes the right-click / alternate mode:
 *     'scope'    — toggleable scope (see `scopeFovs`, zoom level 0 is the first entry)
 *     'silencer' — attachable/detachable suppressor (USP, M4A1)
 *     'burst'    — 3-round burst mode (Glock 18, FAMAS)
 *     'stab'     — knife alternate stab attack
 *     null       — no alternate mode
 *
 * Extras beyond the interface (optional for the lead, safe to ignore):
 *   silencedSound, burstRecovery, stabDamage/stabCycle/meleeRange,
 *   grenade fuseTime/radius/maxCarry/throwSpeed/maxBlind/smokeDuration,
 *   C4 plantTime/defuseTime/defuseKitTime/bombTimer/blastRadius,
 *   dualWield, stats (derived labels for buy UI).
 */

// ---------------------------------------------------------------------------
// Catalog
// ---------------------------------------------------------------------------

/**
 * @typedef {Object} WeaponDef
 * @property {string} id
 * @property {string} name
 * @property {1|2|3|4|5} slot
 * @property {'pistol'|'shotgun'|'smg'|'rifle'|'sniper'|'mg'|'knife'|'grenade'|'c4'} category
 * @property {number} price
 * @property {number} damage
 * @property {number} pellets
 * @property {number} magSize
 * @property {number} reserveAmmo
 * @property {number} cycleTime
 * @property {number} reloadTime
 * @property {number} spreadDeg
 * @property {number} moveSpreadDeg
 * @property {{up:number, side:number}} recoil
 * @property {number} rangeModifier
 * @property {number} armorPenetration
 * @property {number} killReward
 * @property {boolean} auto
 * @property {number} speed
 * @property {null|'scope'|'silencer'|'burst'|'stab'} secondary
 * @property {number[]} [scopeFovs]
 * @property {number} [burstCount]
 * @property {number} [burstCycle]
 * @property {boolean} [defaultSuppressed]
 * @property {('T'|'CT')[]} teams
 * @property {string} description
 * @property {string} sound
 * @property {string} [modelKey]
 */

/** @type {Record<string, WeaponDef>} */
export const WEAPONS = {
  // ------------------------------------------------------------------ Melee
  knife: {
    id: 'knife',
    name: 'Knife',
    slot: 3,
    category: 'knife',
    price: 0,
    damage: 25, // slash
    pellets: 1,
    magSize: 0,
    reserveAmmo: 0,
    cycleTime: 0.4,
    reloadTime: 0,
    spreadDeg: 0,
    moveSpreadDeg: 0,
    recoil: { up: 0, side: 0 },
    rangeModifier: 1,
    armorPenetration: 0.9,
    killReward: 1500,
    auto: false,
    speed: 1.08,
    secondary: 'stab',
    teams: ['T', 'CT'],
    description: 'Silent, deadly, and worth a small fortune. Left-click to slash, right-click to stab.',
    sound: 'knife',
    modelKey: 'knife',
    // Extras for melee handling.
    stabDamage: 65,
    stabCycle: 1.0,
    meleeRange: 1.8,
    stabRange: 2.0,
  },

  // ----------------------------------------------------------------- Pistols
  glock18: {
    id: 'glock18',
    name: 'Glock 18',
    slot: 2,
    category: 'pistol',
    price: 400,
    damage: 25,
    pellets: 1,
    magSize: 20,
    reserveAmmo: 120,
    cycleTime: 0.15, // 400 RPM semi-auto
    reloadTime: 2.2,
    spreadDeg: 1.3,
    moveSpreadDeg: 2.4,
    recoil: { up: 0.012, side: 0.005 },
    rangeModifier: 0.9,
    armorPenetration: 0.6,
    killReward: 300,
    auto: false,
    speed: 1.0,
    secondary: 'burst',
    burstCount: 3,
    burstCycle: 0.06,
    burstRecovery: 0.32,
    teams: ['T'],
    description: 'Terrorist starter pistol. Light recoil, 20 rounds, and a 3-round burst on right-click.',
    sound: 'pistol',
    modelKey: 'glock18',
  },
  usp: {
    id: 'usp',
    name: 'USP .45',
    slot: 2,
    category: 'pistol',
    price: 500,
    damage: 34,
    pellets: 1,
    magSize: 12,
    reserveAmmo: 100,
    cycleTime: 0.17, // 352 RPM
    reloadTime: 2.2,
    spreadDeg: 1.15,
    moveSpreadDeg: 2.3,
    recoil: { up: 0.013, side: 0.004 },
    rangeModifier: 0.91,
    armorPenetration: 0.5,
    killReward: 300,
    auto: false,
    speed: 1.0,
    secondary: 'silencer',
    teams: ['CT'],
    description: 'CT starter pistol. Accurate and hard-hitting; right-click attaches a suppressor for quiet headshots.',
    sound: 'pistol',
    silencedSound: 'silenced',
    modelKey: 'usp',
  },
  p228: {
    id: 'p228',
    name: 'P228',
    slot: 2,
    category: 'pistol',
    price: 600,
    damage: 32,
    pellets: 1,
    magSize: 13,
    reserveAmmo: 52,
    cycleTime: 0.15, // 400 RPM
    reloadTime: 2.2,
    spreadDeg: 1.2,
    moveSpreadDeg: 2.4,
    recoil: { up: 0.013, side: 0.005 },
    rangeModifier: 0.9,
    armorPenetration: 0.5,
    killReward: 300,
    auto: false,
    speed: 1.0,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'Compact, dependable sidearm with a 13-round magazine. Cheap insurance for any eco round.',
    sound: 'pistol',
    modelKey: 'p228',
  },
  deagle: {
    id: 'deagle',
    name: 'Desert Eagle',
    slot: 2,
    category: 'pistol',
    price: 650,
    damage: 54,
    pellets: 1,
    magSize: 7,
    reserveAmmo: 35,
    cycleTime: 0.225, // 267 RPM
    reloadTime: 2.2,
    spreadDeg: 1.0,
    moveSpreadDeg: 3.4,
    recoil: { up: 0.05, side: 0.012 },
    rangeModifier: 0.86,
    armorPenetration: 0.7,
    killReward: 300,
    auto: false,
    speed: 0.92,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'Hand cannon. One-shot headshots and brutal stopping power — if you can control the recoil.',
    sound: 'heavy_pistol',
    modelKey: 'deagle',
  },
  elites: {
    id: 'elites',
    name: 'Dual Berettas',
    slot: 2,
    category: 'pistol',
    price: 800,
    damage: 36,
    pellets: 1,
    magSize: 30, // 15 per pistol
    reserveAmmo: 120,
    cycleTime: 0.2, // 300 RPM, alternating hands
    reloadTime: 3.8,
    spreadDeg: 1.6,
    moveSpreadDeg: 2.6,
    recoil: { up: 0.013, side: 0.006 },
    rangeModifier: 0.9,
    armorPenetration: 0.6,
    killReward: 300,
    auto: false,
    speed: 1.0,
    secondary: null,
    teams: ['T'],
    description: 'Twin Berettas for double the lead. Alternating hands, 30 rounds, and a long reload.',
    sound: 'pistol',
    modelKey: 'elites',
    dualWield: true,
  },

  // ---------------------------------------------------------------- Shotguns
  m3: {
    id: 'm3',
    name: 'M3 Super 90',
    slot: 1,
    category: 'shotgun',
    price: 1700,
    damage: 20,
    pellets: 9,
    magSize: 8,
    reserveAmmo: 32,
    cycleTime: 0.705, // 85 RPM pump action
    reloadTime: 3.0,
    spreadDeg: 5.2,
    moveSpreadDeg: 2.0,
    recoil: { up: 0.045, side: 0.01 },
    rangeModifier: 0.85,
    armorPenetration: 0.5,
    killReward: 900,
    auto: false,
    speed: 0.98,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'Pump shotgun. Nine pellets of close-range authority, one shell at a time.',
    sound: 'shotgun',
    modelKey: 'm3',
  },
  xm1014: {
    id: 'xm1014',
    name: 'XM1014',
    slot: 1,
    category: 'shotgun',
    price: 3000,
    damage: 20,
    pellets: 6,
    magSize: 7,
    reserveAmmo: 32,
    cycleTime: 0.35, // 171 RPM semi-auto
    reloadTime: 3.0,
    spreadDeg: 6.0,
    moveSpreadDeg: 2.2,
    recoil: { up: 0.024, side: 0.008 },
    rangeModifier: 0.84,
    armorPenetration: 0.5,
    killReward: 900,
    auto: true,
    speed: 0.98,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'Semi-auto shotgun. Six pellets per blast with fast follow-up — expensive but deadly up close.',
    sound: 'shotgun',
    modelKey: 'xm1014',
  },

  // -------------------------------------------------------------------- SMGs
  mp5: {
    id: 'mp5',
    name: 'MP5 Navy',
    slot: 1,
    category: 'smg',
    price: 1500,
    damage: 26,
    pellets: 1,
    magSize: 30,
    reserveAmmo: 120,
    cycleTime: 0.08, // 750 RPM
    reloadTime: 2.6,
    spreadDeg: 1.7,
    moveSpreadDeg: 2.4,
    recoil: { up: 0.01, side: 0.004 },
    rangeModifier: 0.87,
    armorPenetration: 0.55,
    killReward: 600,
    auto: true,
    speed: 0.95,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'Accurate, controllable SMG with a 30-round magazine. The classic CT workhorse.',
    sound: 'smg',
    modelKey: 'mp5',
  },
  tmp: {
    id: 'tmp',
    name: 'TMP',
    slot: 1,
    category: 'smg',
    price: 1250,
    damage: 20,
    pellets: 1,
    magSize: 30,
    reserveAmmo: 120,
    cycleTime: 0.07, // 857 RPM
    reloadTime: 2.6,
    spreadDeg: 1.9,
    moveSpreadDeg: 2.5,
    recoil: { up: 0.009, side: 0.004 },
    rangeModifier: 0.86,
    armorPenetration: 0.55,
    killReward: 600,
    auto: true,
    speed: 0.95,
    secondary: null,
    teams: ['CT'],
    description: 'CT machine pistol. Fast, cheap, and surprisingly steady while moving.',
    sound: 'smg',
    modelKey: 'tmp',
  },
  p90: {
    id: 'p90',
    name: 'P90',
    slot: 1,
    category: 'smg',
    price: 2350,
    damage: 21,
    pellets: 1,
    magSize: 50,
    reserveAmmo: 100,
    cycleTime: 0.07, // 857 RPM
    reloadTime: 3.3,
    spreadDeg: 2.0,
    moveSpreadDeg: 2.6,
    recoil: { up: 0.009, side: 0.004 },
    rangeModifier: 0.88,
    armorPenetration: 0.69,
    killReward: 600,
    auto: true,
    speed: 0.95,
    secondary: null,
    teams: ['T', 'CT'],
    description: '50-round bullpup SMG with a blistering cycle and a very controllable spray.',
    sound: 'smg',
    modelKey: 'p90',
  },
  mac10: {
    id: 'mac10',
    name: 'MAC-10',
    slot: 1,
    category: 'smg',
    price: 1400,
    damage: 29,
    pellets: 1,
    magSize: 30,
    reserveAmmo: 100,
    cycleTime: 0.075, // 800 RPM
    reloadTime: 3.3,
    spreadDeg: 2.4,
    moveSpreadDeg: 2.8,
    recoil: { up: 0.014, side: 0.006 },
    rangeModifier: 0.84,
    armorPenetration: 0.55,
    killReward: 600,
    auto: true,
    speed: 0.95,
    secondary: null,
    teams: ['T'],
    description: 'Cheap, loud, and fast. Run-and-gun Terrorist SMG with 30 rounds of spray.',
    sound: 'smg',
    modelKey: 'mac10',
  },
  ump45: {
    id: 'ump45',
    name: 'UMP45',
    slot: 1,
    category: 'smg',
    price: 1700,
    damage: 30,
    pellets: 1,
    magSize: 25,
    reserveAmmo: 100,
    cycleTime: 0.1, // 600 RPM
    reloadTime: 3.5,
    spreadDeg: 1.7,
    moveSpreadDeg: 2.4,
    recoil: { up: 0.012, side: 0.005 },
    rangeModifier: 0.86,
    armorPenetration: 0.65,
    killReward: 600,
    auto: true,
    speed: 0.95,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'Hard-hitting .45 SMG — slower fire rate, but strong mid-range damage.',
    sound: 'smg',
    modelKey: 'ump45',
  },

  // ------------------------------------------------------------------ Rifles
  galil: {
    id: 'galil',
    name: 'Galil',
    slot: 1,
    category: 'rifle',
    price: 2000,
    damage: 30,
    pellets: 1,
    magSize: 35,
    reserveAmmo: 90,
    cycleTime: 0.09, // 666 RPM
    reloadTime: 2.5,
    spreadDeg: 1.5,
    moveSpreadDeg: 3.4,
    recoil: { up: 0.019, side: 0.007 },
    rangeModifier: 0.96,
    armorPenetration: 0.775,
    killReward: 300,
    auto: true,
    speed: 1.0,
    secondary: null,
    teams: ['T'],
    description: 'Budget assault rifle. A 35-round magazine and solid damage make it a fine eco-round buy.',
    sound: 'rifle',
    modelKey: 'galil',
  },
  famas: {
    id: 'famas',
    name: 'FAMAS',
    slot: 1,
    category: 'rifle',
    price: 2250,
    damage: 30,
    pellets: 1,
    magSize: 25,
    reserveAmmo: 90,
    cycleTime: 0.09, // 666 RPM
    reloadTime: 3.3,
    spreadDeg: 1.4,
    moveSpreadDeg: 3.3,
    recoil: { up: 0.017, side: 0.006 },
    rangeModifier: 0.96,
    armorPenetration: 0.7,
    killReward: 300,
    auto: true,
    speed: 1.0,
    secondary: 'burst',
    burstCount: 3,
    burstCycle: 0.06,
    burstRecovery: 0.42,
    teams: ['CT'],
    description: 'CT bullpup rifle. Tighter spray than the M4 and a 3-round burst mode on right-click.',
    sound: 'rifle',
    modelKey: 'famas',
  },
  ak47: {
    id: 'ak47',
    name: 'AK-47',
    slot: 1,
    category: 'rifle',
    price: 2500,
    damage: 36,
    pellets: 1,
    magSize: 30,
    reserveAmmo: 90,
    cycleTime: 0.1, // 600 RPM
    reloadTime: 2.5,
    spreadDeg: 1.4,
    moveSpreadDeg: 3.6,
    recoil: { up: 0.026, side: 0.01 },
    rangeModifier: 0.98,
    armorPenetration: 0.775,
    killReward: 300,
    auto: true,
    speed: 1.0,
    secondary: null,
    teams: ['T'],
    description: 'Iconic 7.62 rifle. Massive damage and one-shot headshots, paid for with brutal recoil.',
    sound: 'ak',
    modelKey: 'ak47',
  },
  m4a1: {
    id: 'm4a1',
    name: 'M4A1',
    slot: 1,
    category: 'rifle',
    price: 3100,
    damage: 33,
    pellets: 1,
    magSize: 30,
    reserveAmmo: 90,
    cycleTime: 0.09, // 666 RPM
    reloadTime: 3.0,
    spreadDeg: 1.3,
    moveSpreadDeg: 3.4,
    recoil: { up: 0.018, side: 0.006 },
    rangeModifier: 0.97,
    armorPenetration: 0.7,
    killReward: 300,
    auto: true,
    speed: 1.0,
    secondary: 'silencer',
    defaultSuppressed: true,
    teams: ['CT'],
    description: 'CT carbine with a detachable suppressor. Accurate, controllable, and expensive for a reason.',
    sound: 'rifle',
    silencedSound: 'silenced',
    modelKey: 'm4a1',
  },
  sg552: {
    id: 'sg552',
    name: 'SG 552',
    slot: 1,
    category: 'rifle',
    price: 3500,
    damage: 33,
    pellets: 1,
    magSize: 30,
    reserveAmmo: 90,
    cycleTime: 0.0825, // 727 RPM
    reloadTime: 3.0,
    spreadDeg: 1.5,
    moveSpreadDeg: 3.5,
    recoil: { up: 0.02, side: 0.006 },
    rangeModifier: 0.96,
    armorPenetration: 0.7,
    killReward: 300,
    auto: true,
    speed: 1.0,
    secondary: 'scope',
    scopeFovs: [55],
    teams: ['T'],
    description: 'Terrorist scoped carbine. Fast fire rate with a 2x scope for mid-range picks.',
    sound: 'rifle',
    modelKey: 'sg552',
  },
  aug: {
    id: 'aug',
    name: 'AUG',
    slot: 1,
    category: 'rifle',
    price: 3500,
    damage: 32,
    pellets: 1,
    magSize: 30,
    reserveAmmo: 90,
    cycleTime: 0.09, // 666 RPM
    reloadTime: 3.3,
    spreadDeg: 1.4,
    moveSpreadDeg: 3.4,
    recoil: { up: 0.018, side: 0.006 },
    rangeModifier: 0.96,
    armorPenetration: 0.7,
    killReward: 300,
    auto: true,
    speed: 1.0,
    secondary: 'scope',
    scopeFovs: [55],
    teams: ['CT'],
    description: 'CT bullpup rifle with an integrated scope and a tight, predictable spray.',
    sound: 'rifle',
    modelKey: 'aug',
  },

  // ----------------------------------------------------------------- Snipers
  scout: {
    id: 'scout',
    name: 'Scout',
    slot: 1,
    category: 'sniper',
    price: 2750,
    damage: 75,
    pellets: 1,
    magSize: 10,
    reserveAmmo: 90,
    cycleTime: 0.8, // 75 RPM bolt action
    reloadTime: 2.2,
    spreadDeg: 1.6,
    moveSpreadDeg: 6.5,
    recoil: { up: 0.055, side: 0.012 },
    rangeModifier: 0.98,
    armorPenetration: 0.85,
    killReward: 300,
    auto: false,
    speed: 1.04,
    secondary: 'scope',
    scopeFovs: [40, 12],
    teams: ['T', 'CT'],
    description: 'Light bolt-action sniper. Fast movement, 75 damage, and an affordable scope.',
    sound: 'sniper',
    modelKey: 'scout',
  },
  awp: {
    id: 'awp',
    name: 'AWP',
    slot: 1,
    category: 'sniper',
    price: 4750,
    damage: 115,
    pellets: 1,
    magSize: 10,
    reserveAmmo: 30,
    cycleTime: 1.46, // 41 RPM bolt action
    reloadTime: 2.9,
    spreadDeg: 2.2,
    moveSpreadDeg: 8.0,
    recoil: { up: 0.085, side: 0.016 },
    rangeModifier: 0.99,
    armorPenetration: 0.975,
    killReward: 100,
    auto: false,
    speed: 0.82,
    secondary: 'scope',
    scopeFovs: [40, 10],
    teams: ['T', 'CT'],
    description: 'One-shot, one-kill bolt-action sniper. Slow, heavy, and feared across the map.',
    sound: 'sniper',
    modelKey: 'awp',
  },
  g3sg1: {
    id: 'g3sg1',
    name: 'G3SG1',
    slot: 1,
    category: 'sniper',
    price: 5000,
    damage: 80,
    pellets: 1,
    magSize: 20,
    reserveAmmo: 90,
    cycleTime: 0.25, // 240 RPM semi-auto
    reloadTime: 4.5,
    spreadDeg: 1.2,
    moveSpreadDeg: 5.5,
    recoil: { up: 0.044, side: 0.012 },
    rangeModifier: 0.98,
    armorPenetration: 0.7,
    killReward: 300,
    auto: false,
    speed: 0.9,
    secondary: 'scope',
    scopeFovs: [40, 15],
    teams: ['T'],
    description: 'Terrorist semi-auto sniper. 80 damage and 20 rounds, with heavy recoil between shots.',
    sound: 'sniper',
    modelKey: 'g3sg1',
  },
  sg550: {
    id: 'sg550',
    name: 'SG 550',
    slot: 1,
    category: 'sniper',
    price: 4200,
    damage: 70,
    pellets: 1,
    magSize: 20,
    reserveAmmo: 90,
    cycleTime: 0.25, // 240 RPM semi-auto
    reloadTime: 3.8,
    spreadDeg: 1.2,
    moveSpreadDeg: 5.5,
    recoil: { up: 0.038, side: 0.01 },
    rangeModifier: 0.98,
    armorPenetration: 0.7,
    killReward: 300,
    auto: false,
    speed: 0.9,
    secondary: 'scope',
    scopeFovs: [40, 15],
    teams: ['T'],
    description: 'Terrorist semi-auto sniper. 70 damage, lighter recoil and a lower price than the G3SG1.',
    sound: 'sniper',
    modelKey: 'sg550',
  },

  // ----------------------------------------------------------- Machine guns
  m249: {
    id: 'm249',
    name: 'M249',
    slot: 1,
    category: 'mg',
    price: 5750,
    damage: 32,
    pellets: 1,
    magSize: 100,
    reserveAmmo: 200,
    cycleTime: 0.08, // 750 RPM
    reloadTime: 4.8,
    spreadDeg: 2.0,
    moveSpreadDeg: 4.5,
    recoil: { up: 0.02, side: 0.008 },
    rangeModifier: 0.95,
    armorPenetration: 0.7,
    killReward: 300,
    auto: true,
    speed: 0.88,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'Belt-fed 100-round light machine gun. Built for suppression, not precision.',
    sound: 'machinegun',
    modelKey: 'm249',
  },

  // --------------------------------------------------------------- Grenades
  hegrenade: {
    id: 'hegrenade',
    name: 'HE Grenade',
    slot: 4,
    category: 'grenade',
    price: 300,
    damage: 98, // maximum blast damage
    pellets: 1,
    magSize: 1,
    reserveAmmo: 0,
    cycleTime: 1.0,
    reloadTime: 0,
    spreadDeg: 0,
    moveSpreadDeg: 0,
    recoil: { up: 0, side: 0 },
    rangeModifier: 1,
    armorPenetration: 0.5,
    killReward: 300,
    auto: false,
    speed: 1.0,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'High-explosive grenade. Up to 98 damage within its blast radius — cook it, or bounce it.',
    sound: 'knife',
    modelKey: 'hegrenade',
    // Extras for grenade handling.
    fuseTime: 1.8,
    radius: 6.2,
    maxCarry: 1,
    throwSpeed: 16,
  },
  flashbang: {
    id: 'flashbang',
    name: 'Flashbang',
    slot: 4,
    category: 'grenade',
    price: 200,
    damage: 0,
    pellets: 1,
    magSize: 1,
    reserveAmmo: 0,
    cycleTime: 1.0,
    reloadTime: 0,
    spreadDeg: 0,
    moveSpreadDeg: 0,
    recoil: { up: 0, side: 0 },
    rangeModifier: 1,
    armorPenetration: 0,
    killReward: 0,
    auto: false,
    speed: 1.0,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'Blinding grenade. Turns a defended room into a free-frag zone — for whoever looks away.',
    sound: 'knife',
    modelKey: 'flashbang',
    fuseTime: 1.8,
    radius: 11,
    maxCarry: 2,
    throwSpeed: 16,
    maxBlind: 4.0,
  },
  smokegrenade: {
    id: 'smokegrenade',
    name: 'Smoke Grenade',
    slot: 4,
    category: 'grenade',
    price: 300,
    damage: 0,
    pellets: 1,
    magSize: 1,
    reserveAmmo: 0,
    cycleTime: 1.0,
    reloadTime: 0,
    spreadDeg: 0,
    moveSpreadDeg: 0,
    recoil: { up: 0, side: 0 },
    rangeModifier: 1,
    armorPenetration: 0,
    killReward: 0,
    auto: false,
    speed: 1.0,
    secondary: null,
    teams: ['T', 'CT'],
    description: 'Smoke screen. Blocks vision and sniper lines for 18 seconds — use it to cross open ground.',
    sound: 'knife',
    modelKey: 'smokegrenade',
    fuseTime: 1.8,
    radius: 5.0,
    maxCarry: 1,
    throwSpeed: 16,
    smokeDuration: 18,
  },

  // --------------------------------------------------------------------- C4
  c4: {
    id: 'c4',
    name: 'C4 Explosive',
    slot: 5,
    category: 'c4',
    price: 0,
    damage: 0,
    pellets: 1,
    magSize: 0,
    reserveAmmo: 0,
    cycleTime: 0.5,
    reloadTime: 0,
    spreadDeg: 0,
    moveSpreadDeg: 0,
    recoil: { up: 0, side: 0 },
    rangeModifier: 1,
    armorPenetration: 1,
    killReward: 0,
    auto: false,
    speed: 1.0,
    secondary: null,
    teams: ['T'],
    description: 'The bomb. Plant it at a bombsite, then defend it until the timer runs out.',
    sound: 'knife',
    modelKey: 'c4',
    // Extras for bomb handling.
    plantTime: 3.0,
    defuseTime: 10.0,
    defuseKitTime: 5.0,
    bombTimer: 35.0,
    blastRadius: 12.0,
  },
};

// ---------------------------------------------------------------------------
// Derived helpers
// ---------------------------------------------------------------------------

/** All weapon ids in catalog order. */
export const WEAPON_IDS = Object.keys(WEAPONS);

/** Alias map for tolerant lookups (not used internally, handy for dev/console). */
const ID_ALIASES = {
  ak: 'ak47',
  m4: 'm4a1',
  deagle: 'deagle',
  eagle: 'deagle',
  dual: 'elites',
  dualies: 'elites',
  berettas: 'elites',
  he: 'hegrenade',
  grenade: 'hegrenade',
  flash: 'flashbang',
  smoke: 'smokegrenade',
  bomb: 'c4',
  famas: 'famas',
  scout: 'scout',
  awp: 'awp',
};

/** Look up a weapon definition by id (or common alias). Returns null if unknown. */
export function getWeapon(id) {
  if (typeof id !== 'string') return null;
  const key = id.toLowerCase();
  return WEAPONS[key] || WEAPONS[ID_ALIASES[key]] || null;
}

/** True when `team` ('T' | 'CT') is allowed to buy/use `weaponId`. */
export function isWeaponAvailable(weaponId, team) {
  const def = getWeapon(weaponId);
  if (!def || !team) return false;
  return def.teams.includes(team);
}

/**
 * Group helpers. `BUY_CATEGORIES` follows the classic buy-menu tab order and
 * omits the C4 (given to Terrorists, not purchased).
 */
const CATEGORY_DEFS = [
  { id: 'pistol', label: 'Pistols' },
  { id: 'smg', label: 'SMGs' },
  { id: 'rifle', label: 'Rifles' },
  { id: 'sniper', label: 'Snipers' },
  { id: 'shotgun', label: 'Shotguns' },
  { id: 'mg', label: 'Machine Guns' },
  { id: 'grenade', label: 'Grenades' },
];

/** Ordered buy-menu categories with their purchasable weapon ids. */
export const BUY_CATEGORIES = CATEGORY_DEFS.map(({ id, label }) => ({
  id,
  label,
  weaponIds: WEAPON_IDS.filter((wid) => WEAPONS[wid].category === id),
}));

/** All weapons grouped by category (includes knife and c4). */
export const WEAPONS_BY_CATEGORY = (() => {
  const out = {};
  for (const id of WEAPON_IDS) {
    const cat = WEAPONS[id].category;
    (out[cat] ||= []).push(id);
  }
  return out;
})();

/** All weapons grouped by inventory slot: { 1:[...], 2:[...], 3:[...], 4:[...], 5:[...] }. */
export const WEAPONS_BY_SLOT = (() => {
  const out = { 1: [], 2: [], 3: [], 4: [], 5: [] };
  for (const id of WEAPON_IDS) out[WEAPONS[id].slot].push(id);
  return out;
})();

/** Team-exclusive ids (the rest are available to both sides). */
export const TEAM_EXCLUSIVE = {
  CT: ['usp', 'tmp', 'famas', 'm4a1', 'aug'],
  T: ['glock18', 'elites', 'mac10', 'galil', 'ak47', 'sg552', 'g3sg1', 'sg550', 'c4'],
};

/** Full availability lists per team (includes shared weapons). */
export const TEAM_WEAPON_IDS = {
  T: WEAPON_IDS.filter((id) => WEAPONS[id].teams.includes('T')),
  CT: WEAPON_IDS.filter((id) => WEAPONS[id].teams.includes('CT')),
};

/** Weapons available to both teams. */
export const SHARED_WEAPON_IDS = WEAPON_IDS.filter((id) => WEAPONS[id].teams.length > 1);

/** Convenience id lists. */
export const PRIMARY_WEAPON_IDS = WEAPONS_BY_SLOT[1];
export const PISTOL_WEAPON_IDS = WEAPONS_BY_SLOT[2];
export const GRENADE_IDS = WEAPONS_BY_SLOT[4];
export const SCOPED_WEAPON_IDS = WEAPON_IDS.filter((id) => WEAPONS[id].secondary === 'scope');
export const SILENCED_WEAPON_IDS = WEAPON_IDS.filter((id) => WEAPONS[id].secondary === 'silencer');
export const BURST_WEAPON_IDS = WEAPON_IDS.filter((id) => WEAPONS[id].secondary === 'burst');
export const PISTOL_CALIBER_IDS = ['glock18', 'usp', 'p228', 'deagle', 'elites'];

/** Resolve the sound profile for a shot, honouring suppressors where supported. */
export function getShotSound(weaponId, suppressed = false) {
  const def = getWeapon(weaponId);
  if (!def) return 'pistol';
  if (suppressed && def.silencedSound) return def.silencedSound;
  return def.sound;
}

/** FOV list for a scoped weapon (empty array when the weapon has no scope). */
export function getScopeFovs(weaponId) {
  const def = getWeapon(weaponId);
  return def && Array.isArray(def.scopeFovs) ? def.scopeFovs.slice() : [];
}

// ---------------------------------------------------------------------------
// Buy-menu stat labels (derived, optional for the lead)
// ---------------------------------------------------------------------------

function rangeWord(def) {
  switch (def.category) {
    case 'knife':
      return 'Melee';
    case 'grenade':
      return 'Thrown';
    case 'c4':
      return 'Objective';
    case 'shotgun':
      return 'Close';
    case 'smg':
      return 'Medium';
    case 'sniper':
      return 'Long';
    case 'rifle':
      return def.rangeModifier >= 0.97 ? 'Long' : 'Medium';
    case 'mg':
      return 'Medium';
    case 'pistol':
      return def.rangeModifier >= 0.9 ? 'Medium' : 'Close';
    default:
      return '—';
  }
}

function recoilWord(def) {
  const up = def.recoil?.up || 0;
  if (up <= 0) return '—';
  if (up >= 0.035) return 'Very High';
  if (up >= 0.016) return 'High';
  if (up >= 0.009) return 'Medium';
  return 'Low';
}

function fireRateLabel(def) {
  switch (def.category) {
    case 'knife':
      return 'Slash / Stab';
    case 'grenade':
      return 'Throw';
    case 'c4':
      return 'Plant';
    default: {
      const rpm = Math.round(60 / def.cycleTime);
      return `${rpm} RPM`;
    }
  }
}

function damageLabel(def) {
  if (def.category === 'grenade') {
    return def.damage > 0 ? `${def.damage} max` : 'Utility';
  }
  if (def.category === 'c4') return 'Objective';
  if (def.pellets > 1) return `${def.damage}×${def.pellets}`;
  if (def.id === 'knife') return `${def.damage} / ${def.stabDamage ?? 65}`;
  return `${def.damage}`;
}

function magazineLabel(def) {
  if (def.category === 'knife' || def.category === 'c4') return '—';
  if (def.category === 'grenade') return `${def.maxCarry ?? 1}`;
  return `${def.magSize} / ${def.reserveAmmo}`;
}

for (const id of WEAPON_IDS) {
  const def = WEAPONS[id];
  def.stats = {
    damageLabel: damageLabel(def),
    fireRateLabel: fireRateLabel(def),
    magazineLabel: magazineLabel(def),
    mobilityLabel: `${Math.round(def.speed * 100)}%`,
    rangeLabel: rangeWord(def),
    recoilLabel: recoilWord(def),
  };
}

export default WEAPONS;
