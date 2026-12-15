/* ============================================================================
   CS 1.6 // WEB — UI layer (src/ui.js)
   Self-contained, dependency-free interface controller for the game HUD,
   menu, buy menu, pause, scoreboard, end screen and transient overlays.

   Contract: INTERFACES.md §4.  The lead owns gameplay; this module only
   renders DOM, manages its own overlays and emits callbacks. It never
   requests pointer lock and never binds gameplay keys (the only key it
   listens for is Enter while the main menu is visible).
   ========================================================================== */

/* ----------------------------------------------------------------------------
   Small utilities
   -------------------------------------------------------------------------- */
function clamp(value, min, max) {
  const n = Number(value);
  if (!Number.isFinite(n)) return min;
  return Math.min(max, Math.max(min, n));
}

function toNumber(value, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? n : fallback;
}

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&#39;';
      default: return ch;
    }
  });
}

function setText(el, text) {
  if (!el) return;
  const next = text == null ? '' : String(text);
  if (el.textContent !== next) el.textContent = next;
}

function setHidden(el, hidden) {
  if (!el) return;
  if (el.hidden !== !!hidden) el.hidden = !!hidden;
}

/** Normalise any team-ish string to 'T' | 'CT' (or fallback). */
function normalizeTeam(team, fallback = 'T') {
  if (team == null) return fallback;
  const s = String(team).trim().toLowerCase();
  if (!s) return fallback;
  if (s === 'ct' || s.startsWith('counter') || s === 'defender' || s === 'defenders') return 'CT';
  if (s === 't' || s.startsWith('terror') || s === 'attacker' || s === 'attackers' || s === 'insurgent') return 'T';
  return fallback;
}

/** CS 1.6 style money: no thousands separators. */
function formatMoney(value) {
  const n = Math.round(toNumber(value, 0));
  if (n < 0) return `-$${Math.abs(n)}`;
  return `$${n}`;
}

/** mm:ss (remaining time rounded up so the clock reaches 0:00 exactly at zero). */
function formatTime(seconds) {
  const raw = Number(seconds);
  const total = Number.isFinite(raw) ? Math.max(0, Math.ceil(raw - 1e-6)) : 0;
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

/** Escape text and wrap [X] tokens in amber key styling (keeps textContent intact). */
function formatKeyTokens(text) {
  return esc(text).replace(/\[([^\[\]]{1,16})\]/g, '<span class="key-token">[$1]</span>');
}

/* Player preferences survive a reload so sensitivity, volume, side and threat
   level are not re-picked every session. Storage access is optional-guarded
   (private windows, disabled storage, file:// origins). */
const PREFS_KEY = 'cs16.web.prefs.v1';

function readPrefs() {
  try {
    const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(PREFS_KEY) : null;
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch (_) {
    return {};
  }
}

function writePrefs(prefs) {
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch (_) {
    /* preferences are best-effort */
  }
}

/** Uppercase display label from an id / key. */
function prettyLabel(key) {
  return String(key == null ? '' : key)
    .replace(/[_-]+/g, ' ')
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .trim()
    .toUpperCase();
}

/* ----------------------------------------------------------------------------
   Static display data
   -------------------------------------------------------------------------- */
const TEAM_INFO = {
  T: { short: 'T', name: 'TERRORISTS', singular: 'TERRORIST', win: 'TERRORISTS WIN' },
  CT: { short: 'CT', name: 'COUNTER-TERRORISTS', singular: 'COUNTER-TERRORIST', win: 'COUNTER-TERRORISTS WIN' },
};

const DIFFICULTY_INFO = {
  easy: 'Relaxed bot aim, slower reactions and forgiving pushes.',
  normal: 'Standard CS 1.6 bot reflexes and accuracy.',
  hard: 'Sharp aim, fast reactions and aggressive bot pushes.',
};

const PHASE_LABELS = {
  freeze: 'FREEZE TIME',
  live: 'LIVE',
  bomb: 'BOMB ARMED',
  ended: 'ROUND OVER',
};

const DEFAULT_STATE = {
  team: 'T',
  teamExplicit: false,
  difficulty: 'normal',
  sensitivity: 1.2,
  volume: 0.7,
  menuOpen: true,
  hudOpen: false,
  buyOpen: false,
  pauseOpen: false,
  scoreboardOpen: false,
  endOpen: false,
  alive: true,
  scores: { ct: 0, t: 0, round: 1, winsNeeded: 8 },
  timer: { seconds: 115, phase: 'freeze' },
  health: 100,
  armor: 0,
  helmet: false,
  money: 800,
  ammo: { mag: 30, reserve: 90 },
  weapon: { name: 'AK-47', slot: 'PRIMARY' },
  crosshair: { visible: true, spread: 6, color: '#f6efdd' },
  scope: { visible: false, opacity: 1, fovLabel: '' },
  action: null,
  buyCategory: null,
  buyHoverId: null,
  buyData: null,
  scoreboardRows: [],
  endData: null,
};

/* ----------------------------------------------------------------------------
   Buy-menu catalogue helpers (all data still comes from openBuy; these are
   only graceful fallbacks so the menu looks complete even with sparse items).
   -------------------------------------------------------------------------- */
const BASE_BUY_CATEGORIES = [
  { id: 'pistol', label: 'PISTOLS' },
  { id: 'smg', label: 'SMGS' },
  { id: 'rifle', label: 'RIFLES' },
  { id: 'sniper', label: 'SNIPERS' },
  { id: 'shotgun', label: 'SHOTGUNS' },
  { id: 'mg', label: 'MACHINE GUNS' },
  { id: 'grenade', label: 'GRENADES' },
  { id: 'equipment', label: 'EQUIPMENT' },
];

const EXTRA_CATEGORY_LABELS = { knife: 'KNIFE', c4: 'C4' };

const CATEGORY_TAGS = {
  pistol: 'PISTOL',
  smg: 'SMG',
  rifle: 'RIFLE',
  sniper: 'SNIPER',
  shotgun: 'SHOTGUN',
  mg: 'MACHINE GUN',
  grenade: 'GRENADE',
  equipment: 'EQUIPMENT',
  knife: 'MELEE',
  c4: 'PAYLOAD',
};

const SLOT_LABELS = { 1: 'PRIMARY', 2: 'SECONDARY', 3: 'MELEE', 4: 'GRENADE', 5: 'C4' };

const FALLBACK_NAMES = {
  knife: 'Knife', glock18: 'Glock-18', usp: 'USP', p228: 'P228', deagle: 'Desert Eagle',
  elites: 'Dual Elites', m3: 'M3 Super 90', xm1014: 'XM1014', mp5: 'MP5 Navy', tmp: 'TMP',
  p90: 'P90', mac10: 'MAC-10', ump45: 'UMP-45', galil: 'Galil', famas: 'FAMAS', ak47: 'AK-47',
  m4a1: 'M4A1', sg552: 'SG 552', aug: 'AUG', scout: 'Scout', awp: 'AWP', g3sg1: 'G3SG1',
  sg550: 'SG 550', m249: 'M249', hegrenade: 'HE Grenade', flashbang: 'Flashbang',
  smokegrenade: 'Smoke Grenade', c4: 'C4 Explosive', kevlar: 'Kevlar Vest',
  assaultsuit: 'Kevlar + Helmet', defusekit: 'Defuse Kit', defuse_kit: 'Defuse Kit',
};

const FALLBACK_DESCRIPTIONS = {
  knife: 'Silent last resort. Fast slashes, and a heavy stab for exposed backs.',
  glock18: 'Light, cheap and quick. Switch to burst for close-range pressure.',
  usp: 'Accurate starter pistol. Thread on the suppressor for quiet picks.',
  p228: 'Compact backup with a little more punch per shot.',
  deagle: 'Hand cannon. Brutal single-shot damage if you can tame the kick.',
  elites: 'Twin pistols for running firefights. Alternate hands, keep moving.',
  m3: 'Pump shotgun. Nine pellets of close-range punishment between slow pumps.',
  xm1014: 'Semi-auto shotgun. Six pellets per blast with rapid follow-ups.',
  mp5: 'Balanced SMG with a steady spray and forgiving movement speed.',
  tmp: 'Blistering fire rate in a tiny package. Rewards close-quarters ambushes.',
  p90: 'Fifty rounds of suppression. Built for pushing tight corridors.',
  mac10: 'Cheap, loud and fast. Made for aggressive rushes.',
  ump45: 'Hard-hitting SMG with controllable recoil and solid range.',
  galil: 'Budget assault rifle. Strong damage at a friendly price.',
  famas: 'Compact rifle with a three-round burst mode for mid-range picks.',
  ak47: 'Hard-hitting assault rifle. One-shot headshots and a heavy recoil kick.',
  m4a1: 'Accurate, controllable rifle with a detachable suppressor.',
  sg552: 'Scoped assault rifle with a fast fire rate for mid-range duels.',
  aug: 'Scoped bullpup rifle. Steady aim for holding angles.',
  scout: 'Light scoped rifle. Big headshot damage for a modest price.',
  awp: 'One shot, one pick. The most feared rifle on the map.',
  g3sg1: 'Semi-auto scoped rifle for locking down long lanes.',
  sg550: 'Scoped semi-auto rifle with a deep magazine for sustained fire.',
  m249: 'Belt-fed machine gun. A hundred rounds to hold a choke point.',
  hegrenade: 'High-explosive frag. Clears corners and softens stacked defenders.',
  flashbang: 'White-out flash. Blind defenders before you push the site.',
  smokegrenade: 'Dense smoke screen. Cross open lanes without being seen.',
  c4: 'The payload. Plant it on a bombsite and defend the timer.',
  kevlar: 'Body armor. Absorbs part of incoming bullet damage; no helmet.',
  assaultsuit: 'Full armor with helmet. Protects against headshots from most pistols and SMGs.',
  defusekit: 'Wire cutters. Cuts defuse time in half at a planted bomb.',
};

/* Fallback numbers from INTERFACES.md §2 — only used when an item arrives with
   neither item.stats nor raw weapon fields. */
const FALLBACK_STATS = {
  knife: { damage: 25, fireRate: 150 },
  glock18: { damage: 25, fireRate: 400, magSize: 20 },
  usp: { damage: 34, fireRate: 352, magSize: 12 },
  p228: { damage: 32, fireRate: 400, magSize: 13 },
  deagle: { damage: 54, fireRate: 267, magSize: 7 },
  elites: { damage: 36, fireRate: 300, magSize: 30 },
  m3: { damage: 20, fireRate: 85, magSize: 8, pellets: 9 },
  xm1014: { damage: 20, fireRate: 171, magSize: 7, pellets: 6 },
  mp5: { damage: 26, fireRate: 750, magSize: 30 },
  tmp: { damage: 20, fireRate: 857, magSize: 30 },
  p90: { damage: 21, fireRate: 857, magSize: 50 },
  mac10: { damage: 29, fireRate: 800, magSize: 30 },
  ump45: { damage: 30, fireRate: 600, magSize: 25 },
  galil: { damage: 30, fireRate: 666, magSize: 35 },
  famas: { damage: 30, fireRate: 666, magSize: 25 },
  ak47: { damage: 36, fireRate: 600, magSize: 30 },
  m4a1: { damage: 33, fireRate: 666, magSize: 30 },
  sg552: { damage: 33, fireRate: 727, magSize: 30 },
  aug: { damage: 32, fireRate: 666, magSize: 30 },
  scout: { damage: 75, fireRate: 75, magSize: 10 },
  awp: { damage: 115, fireRate: 41, magSize: 10 },
  g3sg1: { damage: 80, fireRate: 240, magSize: 20 },
  sg550: { damage: 70, fireRate: 240, magSize: 20 },
  m249: { damage: 32, fireRate: 750, magSize: 100 },
  hegrenade: { damage: 98 },
  kevlar: { armor: 100 },
  assaultsuit: { armor: 100, helmet: 100 },
};

/* ---- stat normalisation ---- */
const STAT_CANON = {
  damage: 'damage', dmg: 'damage',
  fireRate: 'fireRate', rpm: 'fireRate', rof: 'fireRate', fire_rate: 'fireRate', rateOfFire: 'fireRate',
  magazine: 'magSize', magSize: 'magSize', mag: 'magSize', ammo: 'magSize', magazineSize: 'magSize',
  armorPenetration: 'armorPenetration', armorPen: 'armorPenetration', penetration: 'armorPenetration',
  rangeModifier: 'rangeModifier', range: 'range', pellets: 'pellets',
  speed: 'speed', reloadTime: 'reloadTime', reload: 'reloadTime',
  killReward: 'killReward', reward: 'killReward', armor: 'armor', helmet: 'helmet',
  accuracy: 'accuracy', spread: 'spread', recoil: 'recoil', radius: 'radius', blastRadius: 'radius',
};

const STAT_LABELS = {
  damage: 'DMG', fireRate: 'RPM', magSize: 'MAG', armorPenetration: 'AP', rangeModifier: 'RANGE',
  range: 'RANGE', pellets: 'PELLETS', speed: 'SPEED', reloadTime: 'RELOAD', killReward: 'BONUS',
  armor: 'ARMOR', helmet: 'HELMET', accuracy: 'ACC', spread: 'SPREAD', recoil: 'RECOIL', radius: 'RADIUS',
};

const STAT_ORDER = [
  'damage', 'fireRate', 'magSize', 'pellets', 'armorPenetration', 'rangeModifier', 'range',
  'speed', 'reloadTime', 'killReward', 'armor', 'helmet', 'accuracy', 'spread', 'recoil', 'radius',
];

const STAT_RANGES = {
  damage: 120, fireRate: 900, magSize: 100, pellets: 10, armorPenetration: 1, rangeModifier: 1,
  range: 100, speed: 1.2, reloadTime: 3.5, killReward: 1500, armor: 100, helmet: 100,
  accuracy: 100, spread: 100, recoil: 100, radius: 20,
};

const RAW_ITEM_STAT_KEYS = [
  'damage', 'dmg', 'fireRate', 'rpm', 'magSize', 'magazine', 'mag', 'armorPenetration', 'speed',
  'reloadTime', 'killReward', 'pellets', 'armor', 'helmet', 'rangeModifier', 'range', 'accuracy',
  'spread', 'recoil', 'radius',
];

function canonStatKey(key) {
  if (STAT_CANON[key]) return STAT_CANON[key];
  return String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '') || 'stat';
}

function formatStatValue(key, value) {
  if (typeof value === 'string') return value;
  if (typeof value !== 'number' || !Number.isFinite(value)) return String(value == null ? '' : value);
  switch (key) {
    case 'armorPenetration':
    case 'rangeModifier':
    case 'speed':
      return `${Math.round(value * 100)}%`;
    case 'reloadTime':
      return `${Number.isInteger(value) ? value : value.toFixed(1)}s`;
    case 'fireRate':
      return value >= 20 ? `${Math.round(value)}` : `${Number.isInteger(value) ? value : value.toFixed(1)}/s`;
    case 'killReward':
      return `$${Math.round(value)}`;
    case 'range':
    case 'radius':
      return `${Math.round(value)}m`;
    default:
      return Number.isInteger(value) ? String(value) : String(+value.toFixed(2));
  }
}

/** Build ordered, display-ready stat entries for an item. */
function buildStatEntries(item) {
  if (!item || typeof item !== 'object') return [];
  const stats = item.stats && typeof item.stats === 'object' ? item.stats : {};
  const hasTop = RAW_ITEM_STAT_KEYS.some((k) => item[k] != null);
  const hasStats = Object.keys(stats).length > 0;
  const fallback = !hasTop && !hasStats ? (FALLBACK_STATS[String(item.id || '').toLowerCase()] || {}) : {};

  const map = new Map();
  let seq = 0;

  const put = (key, value) => {
    if (value == null || value === '') return;
    const canon = canonStatKey(key);
    if (!map.has(canon)) map.set(canon, { canon, value, labelOverride: null, seq: seq++ });
    else {
      const entry = map.get(canon);
      entry.value = value;
    }
  };

  for (const [k, v] of Object.entries(fallback)) put(k, v);
  for (const k of RAW_ITEM_STAT_KEYS) {
    if (item[k] != null) put(k, item[k]);
  }

  const labels = {};
  for (const [k, v] of Object.entries(stats)) {
    if (v == null || v === '') continue;
    if (/Label$/.test(k)) {
      labels[k.slice(0, -5)] = String(v);
      continue;
    }
    put(k, v);
  }
  for (const [k, label] of Object.entries(labels)) {
    const canon = canonStatKey(k);
    if (map.has(canon)) map.get(canon).labelOverride = label;
    else map.set(canon, { canon, value: null, labelOverride: label, seq: seq++ });
  }

  const entries = [...map.values()].map((entry) => {
    const { canon, value, labelOverride, seq: order } = entry;
    const label = STAT_LABELS[canon] || prettyLabel(canon).slice(0, 8);
    let numeric = null;
    if (typeof value === 'number' && Number.isFinite(value)) numeric = value;
    else if (typeof value === 'string') {
      const parsed = parseFloat(value);
      if (Number.isFinite(parsed)) numeric = parsed;
    }
    const display = labelOverride != null ? labelOverride : formatStatValue(canon, value);
    let fraction = null;
    if (numeric != null) {
      const fallbackMax = Math.abs(numeric) <= 1 ? 1 : Math.abs(numeric) <= 10 ? 10 : Math.abs(numeric) <= 100 ? 100 : Math.abs(numeric);
      const max = STAT_RANGES[canon] || fallbackMax;
      fraction = Math.max(0.06, Math.min(1, Math.abs(numeric) / max));
    }
    return { canon, label, display, fraction, order, isText: fraction == null };
  });

  entries.sort((a, b) => {
    const ai = STAT_ORDER.indexOf(a.canon);
    const bi = STAT_ORDER.indexOf(b.canon);
    const ao = ai === -1 ? 100 + a.order : ai;
    const bo = bi === -1 ? 100 + b.order : bi;
    return ao - bo;
  });

  return entries;
}

/* ---- original inline-SVG item glyphs (64×28-ish viewBox, currentColor) ---- */
const CATEGORY_GLYPHS = {
  pistol: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M8 7h45l5 2v4H34l-1 3H21l1-3H8z" fill="currentColor"/><path d="M21 16h11l-3 9h-9z" fill="currentColor"/><path d="M35 16h10v2h-8v4h-2z" fill="currentColor" opacity=".7"/><rect x="13" y="5" width="4" height="2" fill="currentColor"/></svg>',
  smg: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M2 11h3v7H2z" fill="currentColor" opacity=".7"/><path d="M4 12h10v4H4z" fill="currentColor" opacity=".85"/><path d="M13 8h27l3 2v7H13z" fill="currentColor"/><path d="M43 10h15v3H43z" fill="currentColor"/><path d="M56 7h2v5h-2z" fill="currentColor"/><path d="M24 17h7l-2 10h-7z" fill="currentColor"/><path d="M16 17h7l-2 8h-6z" fill="currentColor"/><rect x="20" y="6" width="13" height="2" fill="currentColor" opacity=".8"/></svg>',
  rifle: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M2 10l9-3h8v9h-7l-9 4z" fill="currentColor" opacity=".88"/><path d="M18 9h27v8H18z" fill="currentColor"/><path d="M45 11h22v3H45z" fill="currentColor"/><path d="M45 8h14v2H45z" fill="currentColor" opacity=".8"/><path d="M65 6h2v6h-2z" fill="currentColor"/><path d="M29 17h8l-3 10h-7z" fill="currentColor"/><path d="M20 17h7l-2 8h-6z" fill="currentColor"/></svg>',
  sniper: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M2 11l9-4h9v10h-8l-10 5z" fill="currentColor" opacity=".88"/><path d="M20 10h32v7H20z" fill="currentColor"/><path d="M52 12h18v2.6H52z" fill="currentColor"/><path d="M68 9h3v8h-3z" fill="currentColor"/><rect x="25" y="3" width="20" height="4.4" rx="1" fill="currentColor"/><rect x="22" y="4" width="4" height="3" fill="currentColor" opacity=".75"/><rect x="44" y="4" width="4" height="3" fill="currentColor" opacity=".75"/><rect x="30" y="7.2" width="2.2" height="3.2" fill="currentColor"/><rect x="38" y="7.2" width="2.2" height="3.2" fill="currentColor"/><path d="M35 17h7v5h-7z" fill="currentColor"/><path d="M23 17h6l-2 8h-5z" fill="currentColor"/></svg>',
  shotgun: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M2 10l9-3h10v9h-9l-10 4z" fill="currentColor" opacity=".88"/><path d="M21 10h16v7H21z" fill="currentColor"/><path d="M37 10h33v3H37z" fill="currentColor"/><path d="M42 14h15v4H42z" fill="currentColor" opacity=".9"/><path d="M23 17h7l-2 8h-6z" fill="currentColor"/><path d="M64 8h2v4h-2z" fill="currentColor" opacity=".8"/></svg>',
  mg: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M1 11l9-4h9v10H9L1 21z" fill="currentColor" opacity=".85"/><path d="M19 9h26v8H19z" fill="currentColor"/><path d="M45 11h23v3H45z" fill="currentColor"/><path d="M64 7h2v4h-2z" fill="currentColor"/><path d="M26 17h14v8H26z" fill="currentColor"/><path d="M23 18h4v6h-4z" fill="currentColor" opacity=".8"/><path d="M18 17h7l-2 8h-6z" fill="currentColor"/><path d="M55 14l7 11h-2l-6-9zM60 14l-5 11h2l4-9z" fill="currentColor" opacity=".8"/><rect x="27" y="6" width="12" height="2" fill="currentColor" opacity=".8"/></svg>',
  grenade: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><circle cx="36" cy="17.5" r="9" fill="currentColor"/><rect x="32" y="5" width="8" height="5" rx="1" fill="currentColor"/><path d="M40 6.5h7l3.5 4-2 2L45 9.5h-5z" fill="currentColor"/><circle cx="53" cy="9.5" r="3.4" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M28 14.5h16v2H28z" fill="currentColor" opacity=".45"/></svg>',
  knife: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M4 13h17v5H4z" fill="currentColor" opacity=".88"/><path d="M21 9h4v11h-4z" fill="currentColor"/><path d="M25 12l37-7-5 9-18 5H25z" fill="currentColor"/><path d="M8 15h9v1.5H8z" fill="currentColor" opacity=".4"/></svg>',
  c4: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><rect x="16" y="8" width="40" height="15" rx="2" fill="none" stroke="currentColor" stroke-width="2.2"/><rect x="22" y="12" width="12" height="7" rx="1" fill="currentColor" opacity=".7"/><path d="M40 13h9M40 17h9" stroke="currentColor" stroke-width="2" fill="none"/><path d="M54 8V3M50 5h8" stroke="currentColor" stroke-width="2" fill="none"/><circle cx="58" cy="12" r="1.7" fill="currentColor"/></svg>',
  kevlar: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M22 5l8-3 6 5 6-5 8 3-3 9-5-1v12H30V13l-5 1z" fill="currentColor"/><path d="M30 13h12M30 19h12" stroke="#0b0c0f" stroke-width="1.4" opacity=".5" fill="none"/></svg>',
  assaultsuit: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M29 9a7 7 0 0 1 14 0v1.6H29z" fill="currentColor"/><path d="M22 13l8-2 6 4 6-4 8 2-3 8-5-1v5H30v-5l-5 1z" fill="currentColor"/><path d="M30 13h12" stroke="#0b0c0f" stroke-width="1.4" opacity=".5" fill="none"/></svg>',
  defusekit: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><path d="M22 4l9 11-4 3-9-11z" fill="currentColor"/><path d="M50 4l-9 11 4 3 9-11z" fill="currentColor"/><circle cx="36" cy="17" r="3.2" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M27 22l-5 4M45 22l5 4" stroke="currentColor" stroke-width="2.6" fill="none"/><path d="M6 11c6-4 11 4 17 0M49 11c6-4 11 4 17 0" fill="none" stroke="currentColor" stroke-width="1.8" stroke-dasharray="3 2.4"/></svg>',
  generic: '<svg viewBox="0 0 72 28" aria-hidden="true" focusable="false"><circle cx="36" cy="14" r="8.5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="36" cy="14" r="2.4" fill="currentColor"/><path d="M36 2v6M36 20v6M22 14h6M44 14h6" stroke="currentColor" stroke-width="2" fill="none"/></svg>',
};

/* ----------------------------------------------------------------------------
   Team-table renderer (scoreboard + end screen share this markup)
   -------------------------------------------------------------------------- */
function renderTeamTable(team, rows, context) {
  const info = TEAM_INFO[team] || TEAM_INFO.T;
  const score = team === 'CT' ? context.scores.ct : context.scores.t;
  const showAlive = context.showAlive !== false;

  const rowsHtml = rows.length
    ? rows.map((row) => {
      const name = row.name == null ? 'UNKNOWN' : String(row.name);
      const kills = Math.max(0, Math.round(toNumber(row.kills, 0)));
      const deaths = Math.max(0, Math.round(toNumber(row.deaths, 0)));
      const kd = (kills / Math.max(1, deaths)).toFixed(2);
      const alive = row.alive !== false;
      const isPlayer = !!row.isPlayer;
      const flags = [];
      if (row.hasBomb) flags.push('<span class="tt-flag tt-flag--bomb">C4</span>');
      if (row.hasKit) flags.push('<span class="tt-flag tt-flag--kit">KIT</span>');
      const classes = ['tt-row'];
      if (isPlayer) classes.push('is-player');
      if (showAlive && !alive) classes.push('is-dead');
      return `<div class="${classes.join(' ')}" data-player="${esc(name)}" data-team="${team}"${isPlayer ? ' data-is-player="true"' : ''}>
        <span class="tt-player">${showAlive ? '<i class="tt-alive" aria-hidden="true"></i>' : ''}<span class="tt-pname">${esc(name)}</span>${isPlayer ? '<span class="tt-you">YOU</span>' : ''}${flags.length ? `<span class="tt-flags">${flags.join('')}</span>` : ''}</span>
        <span class="tt-k">${kills}</span>
        <span class="tt-d">${deaths}</span>
        <span class="tt-kd">${kd}</span>
        <span class="tt-money">${formatMoney(row.money)}</span>
      </div>`;
    }).join('')
    : `<div class="tt-empty">NO PLAYERS ON ${esc(info.name)}</div>`;

  return `<section class="team-table team-table--${team.toLowerCase()}" aria-label="${esc(info.name)}">
    <div class="tt-head">
      <span class="tt-badge tt-badge--${team.toLowerCase()}">${info.short}</span>
      <span class="tt-name">${esc(info.name)}</span>
      <span class="tt-score">${Math.max(0, Math.round(score))}</span>
    </div>
    <div class="tt-cols" aria-hidden="true"><span>PLAYER</span><span>K</span><span>D</span><span>K/D</span><span>$</span></div>
    ${rowsHtml}
  </section>`;
}

/** Group + sort rows into CT/T buckets (given order preserved for ties). */
function splitAndSortRows(rows, fallbackTeam) {
  const buckets = { CT: [], T: [] };
  const list = Array.isArray(rows) ? rows.filter((r) => r && typeof r === 'object') : [];
  list.forEach((row, idx) => {
    const fallback = row.isPlayer ? fallbackTeam : 'T';
    const raw = row.team != null ? row.team : fallback;
    const team = normalizeTeam(raw, fallback);
    buckets[team].push({ row, idx });
  });
  const cmp = (a, b) => {
    const kd = toNumber(b.row.kills, 0) - toNumber(a.row.kills, 0);
    if (kd !== 0) return kd;
    const dd = toNumber(a.row.deaths, 0) - toNumber(b.row.deaths, 0);
    if (dd !== 0) return dd;
    return a.idx - b.idx;
  };
  buckets.CT.sort(cmp);
  buckets.T.sort(cmp);
  return { CT: buckets.CT.map((b) => b.row), T: buckets.T.map((b) => b.row) };
}

/* ----------------------------------------------------------------------------
   GameUI
   -------------------------------------------------------------------------- */
const ATTACHED_INSTANCES = typeof WeakMap !== 'undefined' ? new WeakMap() : null;

export class GameUI {
  /**
   * @param {object} [callbacks] All callbacks are optional:
   *   onStart({team,difficulty,sensitivity,volume}), onBuy(itemId), onBuyClose(),
   *   onResume(), onRestart(), onQuitToMenu(), onSensitivity(v), onVolume(v),
   *   onPointerLockRequest() (accepted; the lead handles lock inside onStart/onResume).
   */
  constructor(callbacks = {}) {
    this.callbacks = callbacks && typeof callbacks === 'object' ? callbacks : {};
    this.root = typeof document !== 'undefined' ? document.getElementById('ui-root') : null;
    this.state = {
      ...DEFAULT_STATE,
      scores: { ...DEFAULT_STATE.scores },
      timer: { ...DEFAULT_STATE.timer },
      ammo: { ...DEFAULT_STATE.ammo },
      weapon: { ...DEFAULT_STATE.weapon },
      crosshair: { ...DEFAULT_STATE.crosshair },
      scope: { ...DEFAULT_STATE.scope },
    };
    this._restorePrefs();

    this._els = new Map();
    this._listeners = [];
    this._ready = false;
    this._renderedBuyCategory = null;
    this._hitTimer = null;
    this._bannerTimer = null;
    this._moneyTimer = null;
    this._feedTimers = new Map();
    this._crosshairStyles = '';

    if (typeof document !== 'undefined' && document.readyState === 'loading') {
      this._onReady = () => {
        document.removeEventListener('DOMContentLoaded', this._onReady);
        this._bind();
      };
      document.addEventListener('DOMContentLoaded', this._onReady);
    } else {
      this._bind();
    }
  }

  /* ==========================================================================
     Preferences (persisted across reloads)
     ======================================================================== */

  _restorePrefs() {
    const prefs = readPrefs();
    const team = normalizeTeam(prefs.team, '');
    if (team === 'T' || team === 'CT') {
      this.state.team = team;
      this.state.teamExplicit = true;
    }
    if (prefs.difficulty === 'easy' || prefs.difficulty === 'normal' || prefs.difficulty === 'hard') {
      this.state.difficulty = prefs.difficulty;
    }
    const sens = Number(prefs.sensitivity);
    if (Number.isFinite(sens)) this.state.sensitivity = Math.round(clamp(sens, 0.2, 4) * 100) / 100;
    const vol = Number(prefs.volume);
    if (Number.isFinite(vol)) this.state.volume = Math.round(clamp(vol, 0, 1) * 100) / 100;
  }

  _savePrefs() {
    writePrefs({
      team: this.state.team,
      difficulty: this.state.difficulty,
      sensitivity: Math.round(this.state.sensitivity * 100) / 100,
      volume: Math.round(this.state.volume * 100) / 100,
    });
  }

  /* ==========================================================================
     DOM + event plumbing
     ======================================================================== */

  _cssEscape(value) {
    if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(value);
    return String(value).replace(/["\\]/g, '\\$&');
  }

  _q(id) {
    if (typeof document === 'undefined') return null;
    let el = this._els.get(id);
    if (el && el.isConnected) return el;
    el = document.getElementById(id);
    if (el) this._els.set(id, el);
    return el;
  }

  _on(target, type, handler, options) {
    if (!target || typeof target.addEventListener !== 'function') return;
    target.addEventListener(type, handler, options);
    this._listeners.push([target, type, handler, options]);
  }

  _emit(name, ...args) {
    const fn = this.callbacks && this.callbacks[name];
    if (typeof fn !== 'function') return undefined;
    try {
      return fn(...args);
    } catch (err) {
      // A broken callback must never take the interface down with it.
      console.error(`[GameUI] callback "${name}" threw:`, err);
      return undefined;
    }
  }

  _focus(el) {
    if (!el || typeof el.focus !== 'function') return;
    try {
      el.focus({ preventScroll: true });
    } catch (_) {
      try { el.focus(); } catch (__) { /* ignore */ }
    }
  }

  _setOverlay(id, open) {
    const el = this._q(id);
    if (!el) return;
    el.hidden = !open;
    el.classList.toggle('is-open', !!open);
    el.setAttribute('aria-hidden', open ? 'false' : 'true');
  }

  _bind() {
    if (this._ready || typeof document === 'undefined') return;

    // If a previous GameUI instance was attached to the same DOM, detach it so
    // duplicate listeners / timers never pile up (useful for hot reload and tests).
    if (ATTACHED_INSTANCES && this.root) {
      const previous = ATTACHED_INSTANCES.get(this.root);
      if (previous && previous !== this && typeof previous.destroy === 'function') previous.destroy();
      ATTACHED_INSTANCES.set(this.root, this);
    }

    const menu = this._q('menu');
    this.state.menuOpen = !!(menu && !menu.hidden);
    if (menu) menu.classList.toggle('is-open', this.state.menuOpen);

    this._bindMenu();
    this._bindBuy();
    this._bindPause();
    this._bindScoreboard();
    this._bindEnd();
    this._bindKeys();

    this._ready = true;
    this._refreshAll();
  }

  _bindMenu() {
    const teamCards = this._q('team-cards');
    this._on(teamCards, 'click', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('.team-card') : null;
      if (!card || !teamCards.contains(card)) return;
      this._selectTeam(card.dataset.team);
    });

    const diffGroup = this._q('difficulty-group');
    this._on(diffGroup, 'click', (e) => {
      const btn = e.target && e.target.closest ? e.target.closest('[data-difficulty]') : null;
      if (!btn || !diffGroup.contains(btn)) return;
      this._selectDifficulty(btn.dataset.difficulty);
    });

    this._on(this._q('deploy-btn'), 'click', () => this._deploy());

    const sliderPairs = [
      ['menu-sensitivity', 'sensitivity'],
      ['pause-sensitivity', 'sensitivity'],
      ['menu-volume', 'volume'],
      ['pause-volume', 'volume'],
    ];
    for (const [id, kind] of sliderPairs) {
      const input = this._q(id);
      this._on(input, 'input', () => {
        const value = parseFloat(input.value);
        if (!Number.isFinite(value)) return;
        if (kind === 'sensitivity') this._setSensitivity(value, true);
        else this._setVolume(value, true);
      });
    }
  }

  _bindBuy() {
    const buyMenu = this._q('buy-menu');
    const tabWrap = this._q('buy-tabs');
    const grid = this._q('buy-grid');

    this._on(this._q('buy-close'), 'click', () => this._requestBuyClose());

    // Click on the dimmed backdrop closes the menu.
    this._on(buyMenu, 'click', (e) => {
      if (e.target === buyMenu) this._requestBuyClose();
    });

    this._on(tabWrap, 'click', (e) => {
      const tab = e.target && e.target.closest ? e.target.closest('.buy-tab') : null;
      if (!tab || !tabWrap.contains(tab)) return;
      this._selectBuyCategory(tab.dataset.category, true);
    });

    this._on(grid, 'click', (e) => this._onBuyCardClick(e));

    const quickChips = this._q('buy-quick-chips');
    this._on(quickChips, 'click', (e) => {
      const chip = e.target && e.target.closest ? e.target.closest('.quick-chip') : null;
      if (!chip || !quickChips.contains(chip)) return;
      const item = this._findBuyItem(chip.dataset.itemId);
      if (!item) return;
      const info = this._getItemInfo(item, this.state.buyData);
      if (!info.purchasable) return;
      this._emit('onBuy', String(item.id));
    });
    this._on(quickChips, 'pointerover', (e) => {
      const chip = e.target && e.target.closest ? e.target.closest('.quick-chip') : null;
      if (!chip || !quickChips.contains(chip)) return;
      const item = this._findBuyItem(chip.dataset.itemId);
      if (!item) return;
      this.state.buyHoverId = String(item.id);
      this._setBuyHighlightCard(this.state.buyHoverId);
      this._renderBuyDetail();
    });
    this._on(quickChips, 'pointerleave', () => {
      if (!this.state.buyOpen) return;
      this.state.buyHoverId = null;
      this._setBuyHighlightCard(null);
      this._renderBuyDetail();
    });

    this._on(document, 'keydown', (e) => this._onBuyKey(e));

    this._on(grid, 'pointerover', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('.buy-card') : null;
      if (card && grid.contains(card)) this._setBuyFocus(card);
    });

    this._on(grid, 'pointerleave', () => {
      const active = document.activeElement;
      if (active && grid.contains(active)) return;
      this._setBuyFocus(null);
    });

    this._on(grid, 'focusin', (e) => {
      const card = e.target && e.target.closest ? e.target.closest('.buy-card') : null;
      if (card && grid.contains(card)) this._setBuyFocus(card);
    });

    this._on(grid, 'focusout', () => {
      // Wait a tick: focus may be moving to another card, or the pointer may
      // still be resting on one.
      setTimeout(() => {
        if (!this.state.buyOpen || !grid.isConnected) return;
        const active = document.activeElement;
        const hovered = grid.querySelector('.buy-card:hover');
        if (hovered) {
          this._setBuyFocus(hovered);
          return;
        }
        if (active && grid.contains(active)) return;
        this._setBuyFocus(null);
      }, 0);
    });
  }

  _bindPause() {
    this._on(this._q('pause-resume'), 'click', () => this._emit('onResume'));
    this._on(this._q('pause-quit'), 'click', () => this._quitToMenu());
  }

  _bindScoreboard() {
    // Scoreboard is display-only (hold Tab); no click listeners needed.
  }

  _bindEnd() {
    this._on(this._q('end-play-again'), 'click', () => {
      this._resetTransient();
      this._emit('onRestart');
      this.hideEnd();
      this.hideScoreboard();
    });
    this._on(this._q('end-main-menu'), 'click', () => this._quitToMenu());
  }

  _bindKeys() {
    // Minimal key handling: Enter deploys only while the main menu is visible.
    // B / E / Tab / Escape are owned by the lead.
    this._on(document, 'keydown', (e) => {
      if (e.key !== 'Enter' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (!this.state.menuOpen) return;
      const menu = this._q('menu');
      if (!menu || menu.hidden) return;
      const target = e.target;
      if (target && target.closest && target.closest('input, textarea, select')) return;
      e.preventDefault();
      this._deploy();
    });
  }

  /** Remove every listener / timer owned by this instance. */
  destroy() {
    for (const [target, type, handler, options] of this._listeners) {
      try { target.removeEventListener(type, handler, options); } catch (_) { /* ignore */ }
    }
    this._listeners = [];
    if (this._hitTimer) clearTimeout(this._hitTimer);
    if (this._bannerTimer) clearTimeout(this._bannerTimer);
    if (this._moneyTimer) clearTimeout(this._moneyTimer);
    for (const timers of this._feedTimers.values()) {
      clearTimeout(timers.leave);
      clearTimeout(timers.remove);
    }
    this._feedTimers.clear();
    this._ready = false;
    if (typeof document !== 'undefined' && this._onReady) {
      document.removeEventListener('DOMContentLoaded', this._onReady);
    }
    if (ATTACHED_INSTANCES && this.root && ATTACHED_INSTANCES.get(this.root) === this) {
      ATTACHED_INSTANCES.delete(this.root);
    }
  }

  _refreshAll() {
    this._applyTeam();
    this._syncMenuUI();
    this._syncSliders();
    this._renderScores();
    this._renderTimer();
    this._applyHealth();
    this._applyArmor();
    this._applyMoney(false);
    this._applyAmmo();
    this._applyWeapon();
    this._applyAlive();
    this._applyScope();
    this._applyCrosshair();
    this._renderPauseScore();
  }

  _resetTransient() {
    if (this._bannerTimer) {
      clearTimeout(this._bannerTimer);
      this._bannerTimer = null;
    }
    this.hideBanner();
    this.setBombBanner(null);
    this.setAbility(null);
    this.setActionProgress(null, null);
    this.setHint(null);
    this.setBuyHint(null);
    this.setScope({ visible: false });
    this.setAlive(true);
    this.clearKillFeed();
    this._setOverlay('pause-menu', false);
    this._setOverlay('buy-menu', false);
    this.state.pauseOpen = false;
    this.state.buyOpen = false;
    this.state.buyHoverId = null;
  }

  /* ==========================================================================
     Main menu
     ======================================================================== */

  showMenu() {
    const menu = this._q('menu');
    this.state.menuOpen = true;
    this._setOverlay('menu', true);
    if (menu) {
      menu.scrollTop = 0;
      menu.classList.add('is-open');
    }
    this._syncMenuUI();
    this._syncSliders();
  }

  hideMenu() {
    this.state.menuOpen = false;
    this._setOverlay('menu', false);
  }

  _selectTeam(team) {
    const next = normalizeTeam(team, this.state.team);
    this.state.team = next;
    this.state.teamExplicit = true;
    this._savePrefs();
    this._applyTeam();
    if (this.state.buyOpen) this._renderBuy();
  }

  _selectDifficulty(difficulty) {
    const key = String(difficulty || '').toLowerCase();
    const next = key === 'easy' || key === 'hard' || key === 'normal' ? key : 'normal';
    this.state.difficulty = next;
    this._savePrefs();
    this._syncMenuUI();
  }

  _syncMenuUI() {
    const team = this.state.team;
    const cards = this.root ? this.root.querySelectorAll('.team-card') : [];
    cards.forEach((card) => {
      const on = normalizeTeam(card.dataset.team, '') === team;
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
      const stateEl = card.querySelector('.team-state');
      if (stateEl) setText(stateEl, on ? 'SELECTED' : 'SELECT');
    });

    const diff = this.state.difficulty;
    const diffBtns = this.root ? this.root.querySelectorAll('#difficulty-group [data-difficulty]') : [];
    diffBtns.forEach((btn) => {
      const on = btn.dataset.difficulty === diff;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-pressed', on ? 'true' : 'false');
    });

    setText(this._q('difficulty-note'), DIFFICULTY_INFO[diff] || DIFFICULTY_INFO.normal);
    setText(this._q('menu-team-summary'), (TEAM_INFO[team] || TEAM_INFO.T).name);
    setText(this._q('menu-difficulty-summary'), diff.toUpperCase());
  }

  _deploy() {
    if (!this.state.menuOpen) return;
    const payload = {
      team: this.state.team,
      difficulty: this.state.difficulty,
      sensitivity: Math.round(this.state.sensitivity * 100) / 100,
      volume: Math.round(this.state.volume * 100) / 100,
    };
    this._emit('onStart', payload);
    this.hideMenu();
  }

  /* ==========================================================================
     Settings (shared between menu + pause)
     ======================================================================== */

  _setSensitivity(value, emit) {
    const next = Math.round(clamp(value, 0.2, 4) * 100) / 100;
    this.state.sensitivity = next;
    this._savePrefs();
    this._syncSliders();
    if (emit) this._emit('onSensitivity', next);
  }

  _setVolume(value, emit) {
    const next = Math.round(clamp(value, 0, 1) * 100) / 100;
    this.state.volume = next;
    this._savePrefs();
    this._syncSliders();
    if (emit) this._emit('onVolume', next);
  }

  _syncSliders() {
    const pairs = [
      ['menu-sensitivity', 'menu-sensitivity-out', 'sensitivity'],
      ['pause-sensitivity', 'pause-sensitivity-out', 'sensitivity'],
      ['menu-volume', 'menu-volume-out', 'volume'],
      ['pause-volume', 'pause-volume-out', 'volume'],
    ];
    for (const [inputId, outId, kind] of pairs) {
      const input = this._q(inputId);
      const out = this._q(outId);
      if (kind === 'sensitivity') {
        const v = this.state.sensitivity;
        if (input) {
          if (parseFloat(input.value) !== v) input.value = String(v);
          input.style.setProperty('--fill', `${clamp(((v - 0.2) / (4 - 0.2)) * 100, 0, 100)}%`);
          input.setAttribute('aria-valuetext', `${v.toFixed(2)}x`);
        }
        setText(out, v.toFixed(2));
      } else {
        const v = this.state.volume;
        if (input) {
          if (parseFloat(input.value) !== v) input.value = String(v);
          input.style.setProperty('--fill', `${clamp(v * 100, 0, 100)}%`);
          input.setAttribute('aria-valuetext', `${Math.round(v * 100)} percent`);
        }
        setText(out, `${Math.round(v * 100)}%`);
      }
    }
  }

  /* ==========================================================================
     HUD visibility + team identity
     ======================================================================== */

  showHUD() {
    const hud = this._q('hud');
    if (hud) hud.hidden = false;
    this.state.hudOpen = true;
    this._applyAlive();
    this._applyScope();
    this._applyCrosshair();
  }

  hideHUD() {
    const hud = this._q('hud');
    if (hud) hud.hidden = true;
    this.state.hudOpen = false;
  }

  setTeam(team) {
    const next = normalizeTeam(team, this.state.team);
    this.state.team = next;
    this.state.teamExplicit = true;
    this._applyTeam();
    if (this.state.buyOpen) this._renderBuy();
  }

  _applyTeam() {
    const team = this.state.team;
    const info = TEAM_INFO[team] || TEAM_INFO.T;
    if (this.root) this.root.dataset.team = team;

    const cardT = this._q('team-card-t');
    const cardCT = this._q('team-card-ct');
    for (const [card, key] of [[cardT, 'T'], [cardCT, 'CT']]) {
      if (!card) continue;
      const on = key === team;
      card.classList.toggle('is-selected', on);
      card.setAttribute('aria-pressed', on ? 'true' : 'false');
      const stateEl = card.querySelector('.team-state');
      if (stateEl) setText(stateEl, on ? 'SELECTED' : 'SELECT');
    }

    const chip = this._q('hud-team-chip');
    if (chip) {
      const b = chip.querySelector('b');
      if (b) setText(b, info.short);
      chip.setAttribute('title', info.name);
    }
    setText(this._q('money-team'), info.singular);
    setText(this._q('menu-team-summary'), info.name);

    const sideCT = this._q('score-side-ct');
    const sideT = this._q('score-side-t');
    if (sideCT) sideCT.classList.toggle('is-player', team === 'CT');
    if (sideT) sideT.classList.toggle('is-player', team === 'T');
  }

  /* ==========================================================================
     Score bar / timer / bomb banner
     ======================================================================== */

  setScores(scores) {
    const s = scores && typeof scores === 'object' ? scores : {};
    const cur = this.state.scores;
    if (s.ct != null && Number.isFinite(Number(s.ct))) cur.ct = Math.max(0, Math.round(Number(s.ct)));
    if (s.t != null && Number.isFinite(Number(s.t))) cur.t = Math.max(0, Math.round(Number(s.t)));
    if (s.round != null && Number.isFinite(Number(s.round))) cur.round = Math.max(0, Math.round(Number(s.round)));
    if (s.winsNeeded != null && Number.isFinite(Number(s.winsNeeded))) cur.winsNeeded = Math.max(0, Math.round(Number(s.winsNeeded)));
    this._renderScores();
    if (this.state.scoreboardOpen) this._renderScoreboardBody();
  }

  _renderScores() {
    const { ct, t, round, winsNeeded } = this.state.scores;
    setText(this._q('score-ct'), String(ct));
    setText(this._q('score-t'), String(t));
    setText(this._q('round-label'), round > 0 ? `ROUND ${round}` : 'WARMUP');

    const target = this._q('round-target');
    if (target) {
      if (winsNeeded > 0) {
        target.hidden = false;
        setText(target, `FIRST TO ${winsNeeded}`);
      } else {
        target.hidden = true;
      }
    }

    this._renderPips('score-pips-ct', ct, winsNeeded, 'ct');
    this._renderPips('score-pips-t', t, winsNeeded, 't');
    this._renderPauseScore();

    setText(this._q('sb-score-ct'), String(ct));
    setText(this._q('sb-score-t'), String(t));
    setText(this._q('sb-round-label'), round > 0 ? `ROUND ${round}` : 'WARMUP');
    const sbTarget = this._q('sb-target');
    if (sbTarget) {
      if (winsNeeded > 0) {
        sbTarget.hidden = false;
        setText(sbTarget, `FIRST TO ${winsNeeded}`);
      } else {
        sbTarget.hidden = true;
      }
    }
  }

  _renderPips(id, won, total, side) {
    const el = this._q(id);
    if (!el) return;
    const n = Math.round(toNumber(total, 0));
    if (n < 1 || n > 10) {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    el.hidden = false;
    const w = Math.max(0, Math.min(n, Math.round(toNumber(won, 0))));
    let html = '';
    for (let i = 0; i < n; i += 1) {
      const isWon = side === 'ct' ? i >= n - w : i < w;
      html += `<span class="pip${isWon ? ' is-won' : ''}"></span>`;
    }
    el.innerHTML = html;
  }

  setTimer(seconds, phase) {
    const raw = Number(seconds);
    const safe = Number.isFinite(raw) ? Math.max(0, raw) : 0;
    const key = String(phase || '').toLowerCase();
    const p = key === 'freeze' || key === 'live' || key === 'bomb' || key === 'ended' ? key : (this.state.timer.phase || 'live');
    this.state.timer = { seconds: safe, phase: p };
    this._renderTimer();
    if (this.state.buyOpen) this._renderBuyTimer();
  }

  _renderTimer() {
    const { seconds, phase } = this.state.timer;
    const text = formatTime(seconds);
    setText(this._q('timer'), text);
    setText(this._q('timer-phase'), PHASE_LABELS[phase] || 'LIVE');
    const bar = this._q('score-bar');
    if (bar) {
      bar.dataset.phase = phase;
      const urgent = phase === 'bomb' || ((phase === 'live' || phase === 'freeze') && seconds <= 10);
      bar.classList.toggle('is-urgent', urgent);
    }
  }

  setBombBanner(text) {
    const el = this._q('bomb-banner');
    const label = this._q('bomb-banner-label');
    const clock = this._q('bomb-banner-clock');
    if (!el) return;
    if (text == null || String(text).trim() === '') {
      el.hidden = true;
      return;
    }
    const raw = String(text).trim().replace(/\s+/g, ' ');
    const parts = raw.split(/\s+[—–-]\s+/);
    const tail = parts.length > 1 ? parts.slice(1).join(' — ').trim() : '';
    const clockLike = parts.length > 1 && /^\d{1,2}:\d{2}$/.test(tail);
    if (label && clock) {
      if (clockLike) {
        setText(label, parts[0]);
        setText(clock, tail);
        clock.hidden = false;
      } else {
        setText(label, raw);
        clock.hidden = true;
      }
    } else {
      setText(label || el, raw);
    }
    el.hidden = false;
  }

  /* ==========================================================================
     Health / armor / money / ammo / weapon
     ======================================================================== */

  setHealth(n) {
    const hp = Number.isFinite(Number(n)) ? clamp(Math.round(Number(n)), 0, 100) : 0;
    this.state.health = hp;
    this._applyHealth();
  }

  _applyHealth() {
    const hp = this.state.health;
    setText(this._q('health-value'), String(hp));
    const fill = this._q('health-fill');
    if (fill) fill.style.transform = `scaleX(${clamp(hp / 100, 0, 1)})`;
    const block = this._q('health-block');
    if (block) {
      block.classList.toggle('is-mid', hp > 25 && hp <= 50);
      block.classList.toggle('is-low', hp > 0 && hp <= 25);
      block.classList.toggle('is-zero', hp <= 0);
    }
  }

  setArmor(n, hasHelmet) {
    const armor = Number.isFinite(Number(n)) ? clamp(Math.round(Number(n)), 0, 100) : 0;
    this.state.armor = armor;
    this.state.helmet = hasHelmet === true;
    this._applyArmor();
  }

  _applyArmor() {
    const armor = this.state.armor;
    const helmet = this.state.helmet;
    setText(this._q('armor-value'), String(armor));
    const fill = this._q('armor-fill');
    if (fill) fill.style.transform = `scaleX(${clamp(armor / 100, 0, 1)})`;
    const block = this._q('armor-block');
    if (block) block.classList.toggle('is-empty', armor <= 0);
    const helmetEl = this._q('armor-helmet');
    if (helmetEl) helmetEl.hidden = !helmet;
  }

  setMoney(n) {
    const next = Math.round(toNumber(n, this.state.money));
    const changed = next !== this.state.money;
    this.state.money = next;
    this._applyMoney(changed);
  }

  _applyMoney(animate) {
    const value = formatMoney(this.state.money);
    const el = this._q('money-value');
    setText(el, value);
    setText(this._q('buy-money'), value);
    if (animate && el) {
      el.classList.remove('is-bump');
      void el.offsetWidth;
      el.classList.add('is-bump');
      if (this._moneyTimer) clearTimeout(this._moneyTimer);
      this._moneyTimer = setTimeout(() => {
        el.classList.remove('is-bump');
        this._moneyTimer = null;
      }, 420);
    }
  }

  setAmmo(mag, reserve) {
    const m = mag == null || mag === '' ? null : Number(mag);
    const r = reserve == null || reserve === '' ? null : Number(reserve);
    this.state.ammo = {
      mag: m != null && Number.isFinite(m) ? Math.max(0, Math.round(m)) : null,
      reserve: r != null && Number.isFinite(r) ? Math.max(0, Math.round(r)) : null,
    };
    this._applyAmmo();
  }

  _applyAmmo() {
    const { mag, reserve } = this.state.ammo;
    setText(this._q('ammo-mag'), mag == null ? '—' : String(mag));
    setText(this._q('ammo-reserve'), reserve == null ? '—' : String(reserve));
    const panel = this._q('ammo-panel');
    if (panel) {
      panel.classList.toggle('is-low', mag != null && mag > 0 && mag <= 5);
      panel.classList.toggle('is-empty', mag != null && mag <= 0);
    }
  }

  setWeapon(name, slotLabel) {
    this.state.weapon = {
      name: name == null || String(name).trim() === '' ? '—' : String(name).trim(),
      slot: slotLabel == null || String(slotLabel).trim() === '' ? '' : String(slotLabel).trim(),
    };
    this._applyWeapon();
  }

  _applyWeapon() {
    const { name, slot } = this.state.weapon;
    setText(this._q('weapon-name'), name.toUpperCase());
    const slotEl = this._q('weapon-slot');
    if (slotEl) {
      setText(slotEl, slot.toUpperCase());
      slotEl.hidden = !slot;
    }
  }

  /* ==========================================================================
     Centre prompts, hints and combat feedback
     ======================================================================== */

  setHint(text) {
    const el = this._q('hint');
    if (!el) return;
    if (text == null || String(text).trim() === '') {
      el.hidden = true;
      setText(el, '');
      return;
    }
    // Keep textContent identical to the lead's string, but highlight [X] tokens
    // (the objective/help copy embeds keys like "[B]") and preserve newlines.
    el.innerHTML = formatKeyTokens(String(text).replace(/\r\n/g, '\n').trim());
    el.hidden = false;
  }

  setBuyHint(text, opts) {
    const el = this._q('buy-hint');
    if (!el) return;
    if (text == null || String(text).trim() === '') {
      el.hidden = true;
      el.classList.remove('is-closing');
      return;
    }
    el.innerHTML = formatKeyTokens(String(text).trim());
    el.classList.toggle('is-closing', !!(opts && opts.closing));
    el.hidden = false;
  }

  setAbility(text) {
    const el = this._q('ability-prompt');
    if (!el) return;
    if (text == null || String(text).trim() === '') {
      el.hidden = true;
      el.innerHTML = '';
      return;
    }
    el.innerHTML = formatKeyTokens(String(text).trim());
    el.hidden = false;
  }

  setCrosshair(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const s = this.state.crosshair;
    if ('visible' in o) s.visible = o.visible !== false;
    if (o.spread != null && Number.isFinite(Number(o.spread))) s.spread = clamp(Number(o.spread), 0, 80);
    if (typeof o.color === 'string' && o.color.trim()) s.color = o.color.trim();
    this._applyCrosshair();
  }

  _applyCrosshair() {
    const el = this._q('crosshair');
    if (!el) return;
    const { visible, spread, color } = this.state.crosshair;
    const signature = `${spread}|${color}`;
    if (signature !== this._crosshairStyles) {
      el.style.setProperty('--crosshair-gap', `${spread}px`);
      el.style.setProperty('--crosshair-color', color);
      this._crosshairStyles = signature;
    }
    // Scope/death hide the crosshair via attributes too, so the state is exact
    // even mid-transition (or in a headless frame that has not ticked CSS yet).
    const show = visible && this.state.alive && !this.state.scope.visible;
    el.hidden = !show;
  }

  hitMarker(headshot = false) {
    const el = this._q('hitmarker');
    if (!el) return;
    el.classList.remove('is-active', 'is-headshot');
    // Force a reflow so the short confirmation animation can retrigger.
    void el.offsetWidth;
    const hs = headshot === true;
    el.classList.toggle('is-headshot', hs);
    el.classList.add('is-active');
    if (this._hitTimer) clearTimeout(this._hitTimer);
    this._hitTimer = setTimeout(() => {
      el.classList.remove('is-active', 'is-headshot');
      this._hitTimer = null;
    }, hs ? 420 : 330);
  }

  _pulse(el, keyframes, options) {
    if (!el) return;
    if (typeof el.animate === 'function') {
      if (el._uiPulse) {
        try { el._uiPulse.cancel(); } catch (_) { /* ignore */ }
      }
      try {
        el._uiPulse = el.animate(keyframes, options);
        return;
      } catch (_) { /* fall through to CSS fallback */ }
    }
    try {
      el.style.transition = `opacity ${options.duration}ms ${options.easing || 'ease-out'}`;
      el.style.opacity = String(keyframes[0].opacity);
      requestAnimationFrame(() => requestAnimationFrame(() => { el.style.opacity = '0'; }));
    } catch (_) { /* ignore */ }
  }

  damageFlash(strength = 1) {
    const s = clamp(strength, 0, 1);
    if (s <= 0) return;
    const peak = Math.min(1, 0.92 * s);
    this._pulse(
      this._q('damage-vignette'),
      [{ opacity: peak }, { opacity: peak, offset: 0.12 }, { opacity: 0 }],
      { duration: 640, easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' },
    );
  }

  flashScreen(strength = 1) {
    const s = clamp(strength, 0, 1);
    if (s <= 0) return;
    const peak = Math.min(1, 0.35 + 0.65 * s);
    this._pulse(
      this._q('flash-overlay'),
      [{ opacity: peak }, { opacity: peak, offset: 0.08 }, { opacity: 0 }],
      { duration: 560 + 620 * s, easing: 'cubic-bezier(0.15, 0.6, 0.25, 1)' },
    );
  }

  setScope(opts) {
    const o = opts && typeof opts === 'object' ? opts : {};
    const s = this.state.scope;
    if ('visible' in o) s.visible = o.visible === true || o.visible === 1;
    if (s.visible) {
      s.opacity = o.opacity != null && Number.isFinite(Number(o.opacity)) ? clamp(Number(o.opacity), 0, 1) : 1;
    }
    if ('fovLabel' in o) s.fovLabel = o.fovLabel == null ? '' : String(o.fovLabel);
    this._applyScope();
  }

  _applyScope() {
    const s = this.state.scope;
    const el = this._q('scope-overlay');
    const hud = this._q('hud');
    const fov = this._q('scope-fov');
    if (el) {
      el.hidden = !s.visible;
      el.style.opacity = String(s.opacity);
    }
    if (hud) hud.classList.toggle('is-scoped', s.visible);
    if (fov) {
      setText(fov, s.fovLabel || '');
      fov.hidden = !s.fovLabel;
    }
    this._applyCrosshair();
  }

  setActionProgress(label, value) {
    const el = this._q('action-progress');
    if (!el) return;
    if (label == null || String(label).trim() === '' || value == null || !Number.isFinite(Number(value))) {
      el.hidden = true;
      this.state.action = null;
      return;
    }
    const v = clamp(Number(value), 0, 1);
    this.state.action = { label: String(label), value: v };
    setText(this._q('action-label'), String(label).toUpperCase());
    const pct = Math.round(v * 100);
    setText(this._q('action-pct'), `${pct}%`);
    const fill = this._q('action-fill');
    if (fill) fill.style.transform = `scaleX(${v})`;
    el.setAttribute('aria-valuenow', String(pct));
    el.setAttribute('aria-label', `${String(label)} progress`);
    el.hidden = false;
  }

  setAlive(isAlive, message) {
    const alive = isAlive !== false;
    this.state.alive = alive;
    this.state.deathMessage = message == null ? '' : String(message);
    this._applyAlive();
  }

  _applyAlive() {
    const alive = this.state.alive;
    const overlay = this._q('death-overlay');
    const msg = this._q('death-message');
    const hud = this._q('hud');
    if (hud) hud.classList.toggle('is-dead', !alive);
    if (alive) {
      setHidden(overlay, true);
      setHidden(msg, true);
      this._applyCrosshair();
      return;
    }

    const raw = String(this.state.deathMessage || '').trim();
    let title = 'ELIMINATED';
    let sub = 'SPECTATING — STAND BY FOR NEXT ROUND';
    if (raw) {
      const parts = raw.split(/\s+[—–-]\s+/);
      if (parts.length > 1) {
        title = parts[0].trim() || title;
        sub = parts.slice(1).join(' — ').trim() || sub;
      } else if (/eliminated/i.test(raw)) {
        title = raw;
      } else {
        sub = raw;
      }
    }
    setText(this._q('death-title'), title.toUpperCase());
    setText(this._q('death-message-text'), sub.toUpperCase());
    setHidden(overlay, false);
    setHidden(msg, false);
    this._applyCrosshair();
  }

  killFeed(entry) {
    const feed = this._q('kill-feed');
    if (!feed || !entry || typeof entry !== 'object') return;

    const killer = entry.killer == null ? '' : String(entry.killer);
    const victim = entry.victim == null ? '' : String(entry.victim);
    const weapon = entry.weaponName == null ? '' : String(entry.weaponName);
    const headshot = entry.headshot === true;
    const kTeam = entry.killerTeam != null ? normalizeTeam(entry.killerTeam, '') : '';
    const vTeam = entry.victimTeam != null ? normalizeTeam(entry.victimTeam, '') : '';
    const isSuicide = entry.suicide === true || (killer !== '' && victim !== '' && killer === victim) || (!killer && victim !== '');

    const teamClass = (t) => (t === 'T' ? 'team-t' : t === 'CT' ? 'team-ct' : 'team-neutral');
    const hsTag = headshot ? '<span class="kf-hs">HS</span>' : '';

    let body;
    if (isSuicide) {
      const pill = weapon ? `${weapon} · SUICIDE` : 'SUICIDE';
      body = `<span class="kf-name ${teamClass(vTeam || kTeam)}">${esc(victim || killer)}</span>`
        + `<span class="kf-weapon kf-suicide">${esc(pill)}${headshot ? hsTag : ''}</span>`;
    } else {
      const pill = weapon || (headshot ? 'HEADSHOT' : '');
      body = `<span class="kf-name ${teamClass(kTeam)}">${esc(killer)}</span>`
        + (pill ? `<span class="kf-weapon">${esc(pill)}${headshot && weapon ? hsTag : ''}</span>` : (hsTag ? `<span class="kf-weapon">${hsTag}</span>` : ''))
        + `<span class="kf-name ${teamClass(vTeam)}">${esc(victim)}</span>`;
    }

    const el = document.createElement('div');
    el.className = `kill-entry${entry.playerInvolved ? ' is-involved' : ''}${isSuicide ? ' is-suicide' : ''}`;
    el.setAttribute('role', 'listitem');
    el.innerHTML = body;
    el.setAttribute('title', isSuicide ? `${victim || killer} — ${weapon || 'suicide'}` : `${killer} eliminated ${victim}${weapon ? ` (${weapon})` : ''}`);

    feed.insertBefore(el, feed.firstChild);
    while (feed.children.length > 5) {
      const last = feed.lastElementChild;
      if (!last) break;
      this._dropFeedEntry(last);
    }

    const feedSign = (el._kf = { leave: null, remove: null });
    feedSign.leave = setTimeout(() => {
      el.classList.add('is-leaving');
    }, 4800);
    feedSign.remove = setTimeout(() => {
      this._dropFeedEntry(el);
    }, 5120);
    this._feedTimers.set(el, feedSign);
  }

  _dropFeedEntry(el) {
    if (!el) return;
    const timers = this._feedTimers.get(el);
    if (timers) {
      clearTimeout(timers.leave);
      clearTimeout(timers.remove);
      this._feedTimers.delete(el);
    }
    if (el.parentNode) el.parentNode.removeChild(el);
  }

  clearKillFeed() {
    for (const timers of this._feedTimers.values()) {
      clearTimeout(timers.leave);
      clearTimeout(timers.remove);
    }
    this._feedTimers.clear();
    const feed = this._q('kill-feed');
    if (feed) feed.innerHTML = '';
  }

  /* ==========================================================================
     Banner
     ======================================================================== */

  _bannerTone(kind) {
    const k = String(kind || '').toLowerCase();
    if (/lose|defeat|danger|alert|fail|dead/.test(k)) return 'danger';
    if (/bomb|plant|explode|detonat/.test(k)) return 'bomb';
    if (/freeze/.test(k)) return 'freeze';
    if (/win|victory|success|defus|secure/.test(k)) return 'win';
    return 'info';
  }

  _bannerKicker(kind) {
    const k = String(kind || '').toLowerCase();
    if (/match|final/.test(k)) return 'MATCH UPDATE';
    if (/round/.test(k)) return 'ROUND UPDATE';
    if (/bomb|plant|defus|explode/.test(k)) return 'OBJECTIVE';
    if (/freeze/.test(k)) return 'FREEZE TIME';
    if (/win|victory|success/.test(k)) return 'ROUND RESULT';
    if (/lose|defeat|fail/.test(k)) return 'ROUND RESULT';
    return '// FIELD REPORT';
  }

  showBanner(title, subtitle, kind, durationMs = 2500) {
    const el = this._q('banner');
    if (!el) return;
    const rawKind = kind == null || kind === '' ? 'info' : String(kind).toLowerCase();
    const tone = this._bannerTone(rawKind);
    el.dataset.kind = rawKind;
    el.dataset.tone = tone;
    setText(this._q('banner-kicker'), this._bannerKicker(rawKind));
    setText(this._q('banner-title'), title == null ? '' : String(title));
    const sub = subtitle == null ? '' : String(subtitle);
    const subEl = this._q('banner-subtitle');
    if (subEl) {
      setText(subEl, sub);
      subEl.hidden = !sub;
    }

    el.hidden = false;
    // Restart the entry animation even if a banner is already on screen.
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';

    if (this._bannerTimer) {
      clearTimeout(this._bannerTimer);
      this._bannerTimer = null;
    }
    const dur = Number(durationMs);
    if (Number.isFinite(dur) && dur > 0) {
      this._bannerTimer = setTimeout(() => {
        this._bannerTimer = null;
        this.hideBanner();
      }, dur);
    }
  }

  hideBanner() {
    if (this._bannerTimer) {
      clearTimeout(this._bannerTimer);
      this._bannerTimer = null;
    }
    const el = this._q('banner');
    if (el) el.hidden = true;
  }

  /* ==========================================================================
     Buy menu
     ======================================================================== */

  _itemCategory(item) {
    const raw = String((item && item.category) || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
    const map = {
      pistol: 'pistol', pistols: 'pistol',
      smg: 'smg', smgs: 'smg',
      rifle: 'rifle', rifles: 'rifle',
      sniper: 'sniper', snipers: 'sniper',
      shotgun: 'shotgun', shotguns: 'shotgun',
      mg: 'mg', machinegun: 'mg', machineguns: 'mg',
      grenade: 'grenade', grenades: 'grenade',
      equipment: 'equipment', gear: 'equipment',
      knife: 'knife', knives: 'knife',
      c4: 'c4', bomb: 'c4',
    };
    return map[raw] || raw || 'equipment';
  }

  _itemName(item) {
    if (item.name != null && String(item.name).trim() !== '') return String(item.name).trim();
    const id = String(item.id || '').toLowerCase();
    return FALLBACK_NAMES[id] || prettyLabel(id) || 'UNKNOWN ITEM';
  }

  _itemDescription(item) {
    if (item.description != null && String(item.description).trim() !== '') return String(item.description).trim();
    const id = String(item.id || '').toLowerCase();
    return FALLBACK_DESCRIPTIONS[id] || '';
  }

  _itemPrice(item) {
    return Math.max(0, Math.round(toNumber(item.price, 0)));
  }

  _itemGlyph(item) {
    const cat = this._itemCategory(item);
    const id = String((item && item.id) || '').toLowerCase();
    if (cat === 'equipment') {
      if (id === 'assaultsuit' || id === 'assault_suit' || id === 'kevlarhelmet') return CATEGORY_GLYPHS.assaultsuit;
      if (id === 'defusekit' || id === 'defuse_kit' || id === 'kit') return CATEGORY_GLYPHS.defusekit;
      return CATEGORY_GLYPHS.kevlar;
    }
    return CATEGORY_GLYPHS[cat] || CATEGORY_GLYPHS.generic;
  }

  _slotLabel(item) {
    const cat = this._itemCategory(item);
    if (item.slot != null) {
      const mapped = SLOT_LABELS[item.slot];
      if (mapped) return mapped;
      if (typeof item.slot === 'string') {
        const raw = item.slot.trim().toLowerCase();
        if (raw === 'gear' || raw === 'equipment') return 'EQUIPMENT';
        if (raw) return raw.toUpperCase();
      }
    }
    return CATEGORY_TAGS[cat] || 'EQUIPMENT';
  }

  _normalizeOwnedSet(ownedSource) {
    const set = new Set();
    if (!ownedSource) return set;
    if (Array.isArray(ownedSource)) {
      for (const v of ownedSource) {
        if (typeof v === 'string' || typeof v === 'number') set.add(String(v));
        else if (v && typeof v === 'object' && v.id != null) set.add(String(v.id));
      }
    } else if (ownedSource instanceof Set) {
      for (const v of ownedSource) set.add(String(v));
    } else if (typeof ownedSource === 'object') {
      for (const [k, v] of Object.entries(ownedSource)) {
        if (v) set.add(String(k));
      }
    }
    return set;
  }

  _normalizeBuyData(data) {
    const d = data && typeof data === 'object' ? data : {};
    const items = Array.isArray(d.items) ? d.items.filter((it) => it && typeof it === 'object') : [];
    return {
      team: normalizeTeam(d.team, this.state.team),
      money: Math.round(toNumber(d.money, 0)),
      items,
      ownedSet: this._normalizeOwnedSet(d.owned),
      armor: clamp(Math.round(toNumber(d.armor, 0)), 0, 100),
      helmet: d.helmet === true,
      kit: d.kit === true,
      slotsLeft: d.slotsLeft != null && Number.isFinite(Number(d.slotsLeft)) ? Number(d.slotsLeft) : null,
      grenadeCount: d.grenadeCount != null && Number.isFinite(Number(d.grenadeCount)) ? Number(d.grenadeCount) : null,
    };
  }

  _isOwned(item, data) {
    const id = String(item.id == null ? '' : item.id);
    if (item.owned != null) return item.owned === true;
    if (data.ownedSet.has(id)) return true;
    const low = id.toLowerCase();
    if (low === 'kevlar') return data.armor > 0;
    if (low === 'assaultsuit' || low === 'assault_suit') return data.armor > 0 && data.helmet;
    if (low === 'defusekit' || low === 'defuse_kit') return data.kit;
    return false;
  }

  _getItemInfo(item, data) {
    const id = String(item.id == null ? '' : item.id);
    const cat = this._itemCategory(item);
    const price = this._itemPrice(item);
    const owned = this._isOwned(item, data);
    const available = item.available !== false;
    const affordable = typeof item.affordable === 'boolean' ? item.affordable : price <= data.money;
    let state = 'available';
    if (!available) state = 'unavailable';
    else if (owned) state = 'owned';
    else if (!affordable) state = 'unaffordable';
    const purchasable = available && affordable && (!owned || cat === 'grenade');
    const missing = Math.max(0, price - data.money);
    let reason = item.reason != null ? item.reason : item.note != null ? item.note : item.restriction != null ? item.restriction : '';
    if (!reason && !available) reason = 'UNAVAILABLE';
    return {
      id, cat, price, owned, available, affordable, purchasable, state, missing,
      reason: reason == null ? '' : String(reason),
    };
  }

  _buyCategories(items) {
    const cats = BASE_BUY_CATEGORIES.map((c) => ({ ...c }));
    const known = new Set(cats.map((c) => c.id));
    for (const item of items) {
      const cat = this._itemCategory(item);
      if (!known.has(cat)) {
        known.add(cat);
        cats.push({ id: cat, label: EXTRA_CATEGORY_LABELS[cat] || prettyLabel(cat) || 'OTHER' });
      }
    }
    return cats;
  }

  _defaultBuyCategory(categories, items, money) {
    const budget = money == null ? this.state.buyData?.money ?? 0 : toNumber(money, 0);
    const present = new Set(items.map((it) => this._itemCategory(it)));
    // Prefer the most impactful category that actually contains something the
    // player can buy right now (e.g. $800 → pistols, $2500 → rifles).
    const preferred = ['rifle', 'smg', 'pistol', 'sniper', 'shotgun', 'mg', 'grenade', 'equipment'];
    for (const id of preferred) {
      const hasBuyable = items.some((it) => {
        if (this._itemCategory(it) !== id) return false;
        const info = this._getItemInfo(it, { money: budget, ownedSet: new Set(), armor: 0, helmet: false, kit: false });
        return info.available && info.affordable && !(info.owned && info.cat !== 'grenade');
      });
      if (hasBuyable) return id;
    }
    // Nothing affordable: just show the first stocked category.
    for (const id of preferred) {
      if (present.has(id)) return id;
    }
    const first = categories.find((c) => present.has(c.id));
    return first ? first.id : (categories[0] ? categories[0].id : 'rifle');
  }

  openBuy(details = {}) {
    const prevOpen = this.state.buyOpen;
    const data = this._normalizeBuyData(details);
    this.state.buyData = data;
    this.state.buyOpen = true;
    if (!prevOpen) this.state.buyHoverId = null;

    const categories = this._buyCategories(data.items);
    const validIds = new Set(categories.map((c) => c.id));
    // Fresh opens land on the best stocked category; re-renders while already
    // open preserve whatever tab the player is looking at.
    let cat = this.state.buyCategory;
    if (!prevOpen || !cat || !validIds.has(cat)) {
      cat = this._defaultBuyCategory(categories, data.items, data.money);
    }
    this.state.buyCategory = cat;

    this._renderBuy();
    this._setOverlay('buy-menu', true);
    if (!prevOpen) {
      this._focus(this._q('buy-shell'));
    }
  }

  closeBuy() {
    this.state.buyOpen = false;
    this.state.buyHoverId = null;
    this._setOverlay('buy-menu', false);
  }

  _requestBuyClose() {
    this.closeBuy();
    this._emit('onBuyClose');
  }

  updateBuy(patch = {}) {
    const p = patch && typeof patch === 'object' ? patch : {};
    if (!this.state.buyData) {
      // Nothing was opened yet — adopt the patch as an initial payload if items exist.
      if (Array.isArray(p.items)) this.state.buyData = this._normalizeBuyData(p);
      return;
    }
    const data = this.state.buyData;
    if ('money' in p) data.money = Math.round(toNumber(p.money, data.money));
    if ('items' in p && Array.isArray(p.items)) data.items = p.items.filter((it) => it && typeof it === 'object');
    if ('owned' in p) data.ownedSet = this._normalizeOwnedSet(p.owned);
    if ('armor' in p) data.armor = clamp(Math.round(toNumber(p.armor, data.armor)), 0, 100);
    if ('helmet' in p) data.helmet = p.helmet === true;
    if ('kit' in p) data.kit = p.kit === true;
    if ('slotsLeft' in p) data.slotsLeft = p.slotsLeft != null && Number.isFinite(Number(p.slotsLeft)) ? Number(p.slotsLeft) : null;
    if ('grenadeCount' in p) data.grenadeCount = p.grenadeCount != null && Number.isFinite(Number(p.grenadeCount)) ? Number(p.grenadeCount) : null;
    if (data.team) {
      // Team is set by openBuy; updateBuy never changes identity.
    }
    if (this.state.buyOpen) this._renderBuy();
  }

  _renderBuyTimer() {
    const el = this._q('buy-timer');
    if (!el) return;
    const phase = this.state.timer.phase;
    let label = 'BUY WINDOW';
    if (phase === 'freeze') label = `BUY WINDOW · ${formatTime(this.state.timer.seconds)}`;
    else if (phase === 'bomb') label = 'BOMB ACTIVE';
    else if (phase === 'ended') label = 'BUY WINDOW';
    const dotClass = phase === 'bomb' ? 'live-dot live-dot--red' : 'live-dot';
    const html = `<i class="${dotClass}"></i><span>${esc(label)}</span>`;
    if (el.dataset.signature !== label) {
      el.innerHTML = html;
      el.dataset.signature = label;
    }
  }

  _renderBuy() {
    const data = this.state.buyData;
    if (!data) return;
    const team = data.team || this.state.team;
    const info = TEAM_INFO[team] || TEAM_INFO.T;
    const buyMenu = this._q('buy-menu');
    if (buyMenu) buyMenu.dataset.team = team;

    const emblem = this._q('buy-emblem');
    if (emblem) setText(emblem, info.short);
    setText(this._q('buy-team-name'), info.singular);
    setText(this._q('buy-money'), formatMoney(data.money));
    this._renderBuyTimer();

    const categories = this._buyCategories(data.items);
    const validIds = new Set(categories.map((c) => c.id));
    if (!this.state.buyCategory || !validIds.has(this.state.buyCategory)) {
      this.state.buyCategory = this._defaultBuyCategory(categories, data.items, data.money);
    }
    const active = this.state.buyCategory;

    // Tabs (number badges double as the 1-8 keyboard shortcuts)
    const tabsEl = this._q('buy-tabs');
    if (tabsEl) {
      tabsEl.innerHTML = categories.map((cat, i) => {
        const count = data.items.filter((it) => this._itemCategory(it) === cat.id).length;
        const on = cat.id === active;
        const key = i < 9 ? `<span class="buy-tab-key" aria-hidden="true">${i + 1}</span>` : '';
        return `<button class="buy-tab${on ? ' is-active' : ''}" type="button" role="tab" aria-selected="${on ? 'true' : 'false'}" data-category="${esc(cat.id)}">${key}${esc(cat.label)}<span class="buy-tab-count">${count}</span></button>`;
      }).join('');
    }

    // Cards
    const grid = this._q('buy-grid');
    const wrap = this._q('buy-grid-wrap');
    const prevScroll = wrap ? wrap.scrollTop : 0;
    const prevActive = typeof document !== 'undefined' ? document.activeElement : null;
    const prevCardId = prevActive && prevActive.classList && prevActive.classList.contains('buy-card')
      ? prevActive.dataset.itemId
      : null;
    const catChanged = this._renderedBuyCategory !== active;
    if (grid) {
      const items = data.items.filter((it) => this._itemCategory(it) === active);
      grid.innerHTML = items.length
        ? items.map((item) => this._buyCardHtml(item, data, team)).join('')
        : `<div class="buy-empty"><svg aria-hidden="true"><use href="#i-info"></use></svg><b>NO ITEMS IN THIS CATEGORY</b><span>Try another tab — your armory may be limited this round.</span></div>`;
    }
    if (wrap) wrap.scrollTop = catChanged ? 0 : prevScroll;
    this._renderedBuyCategory = active;

    // Re-apply hover/focus state if the item is still in this category.
    const hoverId = this.state.buyHoverId;
    if (hoverId) {
      const stillThere = data.items.some((it) => String(it.id) === String(hoverId) && this._itemCategory(it) === active);
      if (!stillThere) this.state.buyHoverId = null;
    }
    const focusedCard = this.state.buyHoverId && grid
      ? grid.querySelector(`.buy-card[data-item-id="${this._cssEscape(String(this.state.buyHoverId))}"]`)
      : null;
    if (focusedCard) focusedCard.classList.add('is-focused');
    // Cards are rebuilt on every purchase (and on every price refresh), so put
    // keyboard focus back on the card it was on, even when the pointer had moved
    // the highlight elsewhere in the meantime.
    if (prevCardId && grid) {
      const restore = grid.querySelector(`.buy-card[data-item-id="${this._cssEscape(String(prevCardId))}"]`);
      if (restore) restore.focus({ preventScroll: true });
    }

    this._renderBuyDetail();
    this._renderBuyQuick();
    this._renderBuyKit();
  }

  _buyCardHtml(item, data, team) {
    const info = this._getItemInfo(item, data);
    const name = this._itemName(item);
    const priceText = formatMoney(info.price);
    const catTag = CATEGORY_TAGS[info.cat] || prettyLabel(info.cat).slice(0, 14);
    let badge = '';
    if (info.state === 'owned') badge = 'OWNED';
    else if (info.state === 'unaffordable') badge = info.missing > 0 ? `NEED ${formatMoney(info.missing)}` : 'UNAFFORDABLE';
    else if (info.state === 'unavailable') badge = info.reason || 'UNAVAILABLE';
    badge = badge.slice(0, 18).toUpperCase();

    const stats = buildStatEntries(item).slice(0, 3);
    const desc = this._itemDescription(item);
    const descHtml = desc ? `<span class="buy-card-desc">${esc(desc)}</span>` : '';
    const statsHtml = stats.length
      ? `<span class="buy-card-stats">${stats.map((s) => {
        if (s.isText) {
          return `<span class="stat-row stat-row--text"><span class="stat-label">${esc(s.label)}</span><span class="stat-val">${esc(s.display)}</span></span>`;
        }
        return `<span class="stat-row"><span class="stat-label">${esc(s.label)}</span><span class="stat-bar" aria-hidden="true"><i style="--v:${s.fraction.toFixed(2)}"></i></span><span class="stat-val">${esc(s.display)}</span></span>`;
      }).join('')}</span>`
      : '';

    const stateNote = info.state === 'owned' ? ' (owned)'
      : info.state === 'unaffordable' ? ' (cannot afford)'
        : info.state === 'unavailable' ? ' (unavailable)' : '';
    const aria = `${name} — ${priceText}${stateNote}`;

    // NOTE: intentionally no `disabled`/`aria-disabled` attribute — unavailable cards stay
    // hoverable (for intel) and clickable (for a deny shake + feedback), but never emit onBuy.
    return `<button class="buy-card" type="button" data-item-id="${esc(info.id)}" data-state="${info.state}" aria-label="${esc(aria)}" data-purchasable="${info.purchasable ? 'true' : 'false'}">
      <span class="buy-card-top">
        <span class="buy-card-glyph" aria-hidden="true">${this._itemGlyph(item)}</span>
        <span class="buy-card-cat">${esc(catTag)}</span>
        ${badge ? `<span class="buy-card-badge">${esc(badge)}</span>` : ''}
      </span>
      <span class="buy-card-main">
        <span class="buy-card-name">${esc(name)}</span>
        <span class="buy-card-price">${esc(priceText)}</span>
      </span>
      ${descHtml}
      ${statsHtml}
    </button>`;
  }

  _findBuyItem(id) {
    const data = this.state.buyData;
    if (!data || id == null) return null;
    return data.items.find((it) => String(it.id) === String(id)) || null;
  }

  _selectBuyCategory(cat, fromPointer) {
    if (!cat || cat === this.state.buyCategory) return;
    this.state.buyCategory = cat;
    this.state.buyHoverId = null;
    this._renderBuy();
    const tabWrap = this._q('buy-tabs');
    const active = tabWrap ? tabWrap.querySelector('.buy-tab.is-active') : null;
    if (fromPointer) this._focus(active);
  }

  _onBuyKey(e) {
    if (!this.state.buyOpen) return;
    if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
    const tabs = this.root ? Array.from(this.root.querySelectorAll('#buy-tabs .buy-tab')) : [];
    if (/^Digit[1-9]$/.test(e.code)) {
      const tab = tabs[Number(e.code.slice(5)) - 1];
      if (!tab) return;
      e.preventDefault();
      this._selectBuyCategory(tab.dataset.category);
      return;
    }
    const onCard = !!(document.activeElement && document.activeElement.classList && document.activeElement.classList.contains('buy-card'));
    if (e.code === 'ArrowLeft' || e.code === 'ArrowRight') {
      const dir = e.code === 'ArrowRight' ? 'right' : 'left';
      if (onCard) {
        e.preventDefault();
        this._moveBuyFocus(dir);
        return;
      }
      if (!tabs.length) return;
      e.preventDefault();
      const current = tabs.findIndex((tab) => tab.dataset.category === this.state.buyCategory);
      const step = dir === 'right' ? 1 : -1;
      const next = tabs[(Math.max(0, current) + step + tabs.length) % tabs.length];
      if (next) this._selectBuyCategory(next.dataset.category);
      return;
    }
    if (e.code === 'ArrowUp' || e.code === 'ArrowDown') {
      e.preventDefault();
      this._moveBuyFocus(e.code === 'ArrowDown' ? 'down' : 'up');
      return;
    }
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
      // Keyboard activation stays inside the grid: Close and the quick-buy chips
      // keep their native behaviour. While a card does hold focus, the purchase
      // follows the highlighted card (the one the detail panel describes), which
      // pointer hover can move independently of DOM focus.
      const active = document.activeElement;
      if (!active || !active.classList || !active.classList.contains('buy-card')) return;
      const card = this._highlightedBuyCard() || active;
      e.preventDefault();
      if (card !== active) card.focus({ preventScroll: true });
      this._activateBuyCard(card);
    }
  }

  _highlightedBuyCard() {
    const grid = this._q('buy-grid');
    if (!grid || !this.state.buyHoverId) return null;
    return grid.querySelector(`.buy-card[data-item-id="${this._cssEscape(String(this.state.buyHoverId))}"]`);
  }

  _buyColumns(cards) {
    if (!cards.length) return 1;
    const top = cards[0].offsetTop;
    let count = 0;
    for (const card of cards) {
      if (Math.abs(card.offsetTop - top) > 2) break;
      count++;
    }
    return Math.max(1, count);
  }

  _moveBuyFocus(dir) {
    const grid = this._q('buy-grid');
    if (!grid) return;
    const cards = Array.from(grid.querySelectorAll('.buy-card'));
    if (!cards.length) return;
    let index = cards.findIndex((card) => card.dataset.itemId === String(this.state.buyHoverId));
    const columns = this._buyColumns(cards);
    let next;
    if (index < 0) {
      next = 0;
    } else if (dir === 'right') {
      next = Math.min(cards.length - 1, index + 1);
    } else if (dir === 'left') {
      next = Math.max(0, index - 1);
    } else if (dir === 'down') {
      next = Math.min(cards.length - 1, index + columns);
    } else {
      next = index - columns;
      if (next < 0) next = index % columns;
    }
    const card = cards[next];
    if (!card) return;
    card.focus({ preventScroll: true });
    this._setBuyFocus(card);
    if (typeof card.scrollIntoView === 'function') card.scrollIntoView({ block: 'nearest' });
  }

  _setBuyFocus(card) {
    const nextId = card && card.dataset ? card.dataset.itemId : null;
    if (nextId === this.state.buyHoverId) return;
    this.state.buyHoverId = nextId == null ? null : String(nextId);
    this._setBuyHighlightCard(this.state.buyHoverId);
    this._renderBuyDetail();
  }

  /** Move the amber row highlight; the highlight, the dossier and the Enter
      target all derive from `buyHoverId`, so they can never disagree. */
  _setBuyHighlightCard(id) {
    const grid = this._q('buy-grid');
    if (!grid) return null;
    const card = id == null
      ? null
      : grid.querySelector(`.buy-card[data-item-id="${this._cssEscape(String(id))}"]`);
    grid.querySelectorAll('.buy-card.is-focused').forEach((c) => c.classList.remove('is-focused'));
    if (card) card.classList.add('is-focused');
    return card;
  }

  _onBuyCardClick(e) {
    const grid = this._q('buy-grid');
    if (!grid) return;
    const card = e.target && e.target.closest ? e.target.closest('.buy-card') : null;
    if (!card || !grid.contains(card)) return;
    this._activateBuyCard(card);
  }

  _activateBuyCard(card) {
    const data = this.state.buyData;
    if (!data || !card) return;
    const item = this._findBuyItem(card.dataset.itemId);
    if (!item) return;
    const info = this._getItemInfo(item, data);

    if (!info.purchasable) {
      card.classList.remove('is-denied');
      void card.offsetWidth;
      card.classList.add('is-denied');
      setTimeout(() => card.classList.remove('is-denied'), 340);
      if (info.available && !info.affordable) this.notify('Not enough money', 'error');
      else if (!info.available) this.notify(info.reason || 'Item unavailable', 'info');
      else if (info.owned) {
        this.notify(info.cat === 'grenade' ? 'Utility slots full' : 'Already issued — one per slot', 'info');
      }
      return;
    }

    this._emit('onBuy', String(item.id));
  }

  /* Quick buy: one-click picks for the best affordable item in each role, so a
     short category list still leaves the player with an obvious next move. */
  _quickGroup(item) {
    const cat = this._itemCategory(item);
    if (cat === 'rifle' || cat === 'sniper' || cat === 'smg' || cat === 'shotgun' || cat === 'mg') return 'primary';
    if (cat === 'equipment') return 'armor';
    if (cat === 'grenade') return 'utility';
    if (cat === 'pistol') return 'sidearm';
    return 'other';
  }

  _suggestBuy(data) {
    const pools = data.items
      .map((item) => ({ item, info: this._getItemInfo(item, data) }))
      .filter((entry) => entry.info.available && entry.info.purchasable);
    const priority = { rifle: 5, smg: 4, shotgun: 3, sniper: 2, mg: 1, pistol: 1, grenade: 1, equipment: 1 };
    const picks = [];
    for (const group of ['primary', 'armor', 'utility', 'sidearm']) {
      const best = pools
        .filter((entry) => this._quickGroup(entry.item) === group)
        .sort((a, b) => {
          const pa = priority[this._itemCategory(a.item)] || 0;
          const pb = priority[this._itemCategory(b.item)] || 0;
          if (pa !== pb) return pb - pa;
          return b.info.price - a.info.price;
        })[0];
      if (best) picks.push(best);
    }
    return picks;
  }

  _renderBuyQuick() {
    const data = this.state.buyData;
    const chips = this._q('buy-quick-chips');
    if (!data || !chips) return;
    const picks = this._suggestBuy(data);
    setText(
      this._q('buy-quick-note'),
      picks.length
        ? `${picks.length} RECOMMENDED · FUNDS ${formatMoney(data.money)}`
        : `NOTHING AFFORDABLE · FUNDS ${formatMoney(data.money)}`,
    );
    chips.innerHTML = picks.length
      ? picks.map(({ item, info }) => {
        const tag = CATEGORY_TAGS[info.cat] || 'ITEM';
        const name = this._itemName(item);
        return `<button class="quick-chip" type="button" data-item-id="${esc(info.id)}" aria-label="Buy ${esc(name)} for ${esc(formatMoney(info.price))}"><span class="quick-chip-tag">${esc(tag)}</span><span>${esc(name)}</span><span class="quick-chip-price">${esc(formatMoney(info.price))}</span></button>`;
      }).join('')
      : '<span class="quick-empty"><svg aria-hidden="true"><use href="#i-info"></use></svg>SAVE THIS ROUND — RE-EQUIP NEXT BUY PHASE</span>';
  }

  _renderBuyKit() {
    const data = this.state.buyData;
    const el = this._q('buy-kit');
    if (!data || !el) return;
    const owned = data.items.filter((it) => this._isOwned(it, data));
    const primary = owned.find((it) => this._quickGroup(it) === 'primary');
    const secondary = owned.find((it) => this._quickGroup(it) === 'sidearm');
    const grenadeLabels = { hegrenade: 'HE', flashbang: 'FLASH', smokegrenade: 'SMOKE' };
    const grenades = owned
      .filter((it) => this._quickGroup(it) === 'utility')
      .map((it) => grenadeLabels[String(it.id).toLowerCase()] || this._itemName(it));
    const armorText = data.armor >= 100
      ? (data.helmet ? 'KEVLAR + HELMET' : 'KEVLAR')
      : data.armor > 0 ? `KEVLAR ${data.armor}%` : 'NONE';
    const slot = (label, value) => `<div class="kit-slot"><i>${label}</i><b class="${value ? '' : 'is-empty'}">${esc(value || 'NONE')}</b></div>`;
    el.innerHTML = `
      <div class="kit-head">YOUR KIT <span>${esc((TEAM_INFO[data.team || this.state.team] || TEAM_INFO.T).singular)}</span></div>
      <div class="kit-grid">
        ${slot('PRIMARY', primary ? this._itemName(primary) : '')}
        ${slot('SECONDARY', secondary ? this._itemName(secondary) : '')}
        ${slot('ARMOR', data.armor > 0 ? armorText : '')}
        ${slot('UTILITY', grenades.join(' · '))}
      </div>
    `;
  }

  _renderBuyDetail() {
    const detail = this._q('buy-detail');
    if (!detail) return;
    const data = this.state.buyData;
    if (!data) {
      detail.innerHTML = '';
      return;
    }
    const team = data.team || this.state.team;
    const info = TEAM_INFO[team] || TEAM_INFO.T;
    const hoverId = this.state.buyHoverId;
    const item = hoverId ? this._findBuyItem(hoverId) : null;

    if (!item) {
      detail.innerHTML = this._loadoutHtml(data, info);
      return;
    }

    const itemInfo = this._getItemInfo(item, data);
    const name = this._itemName(item);
    const desc = this._itemDescription(item) || 'No field intel available for this item.';
    const catTag = CATEGORY_TAGS[itemInfo.cat] || prettyLabel(itemInfo.cat);
    const stats = buildStatEntries(item);
    const priceText = formatMoney(itemInfo.price);

    let stateLabel = 'READY TO BUY';
    let stateClass = 'is-ready';
    let note = '';
    let cta = 'CLICK CARD TO PURCHASE';

    if (!itemInfo.available) {
      stateLabel = 'UNAVAILABLE';
      stateClass = 'is-unavailable';
      note = itemInfo.reason && itemInfo.reason !== 'UNAVAILABLE'
        ? itemInfo.reason
        : 'This item cannot be purchased right now.';
      cta = 'NOT AVAILABLE';
    } else if (itemInfo.owned && itemInfo.cat !== 'grenade') {
      stateLabel = 'OWNED';
      stateClass = 'is-owned';
      note = 'Already issued to your loadout. One per slot.';
      cta = 'EQUIPPED';
    } else if (!itemInfo.affordable) {
      stateLabel = `NEED ${formatMoney(itemInfo.missing)} MORE`;
      stateClass = 'is-unaffordable';
      note = `You are ${formatMoney(itemInfo.missing)} short for this purchase.`;
      cta = 'INSUFFICIENT FUNDS';
    } else if (itemInfo.owned) {
      stateLabel = 'OWNED';
      stateClass = 'is-owned';
      note = 'One already in your kit. Buy another if utility slots remain.';
      cta = 'CLICK CARD TO BUY ANOTHER';
    }

    const statsHtml = stats.length
      ? `<div class="detail-stats">${stats.map((s) => {
        if (s.isText) {
          return `<div class="detail-stat detail-stat--text"><span class="stat-label">${esc(s.label)}</span><span class="stat-val">${esc(s.display)}</span></div>`;
        }
        return `<div class="detail-stat"><span class="stat-label">${esc(s.label)}</span><span class="stat-bar" aria-hidden="true"><i style="--v:${s.fraction.toFixed(2)}"></i></span><span class="stat-val">${esc(s.display)}</span></div>`;
      }).join('')}</div>`
      : '';

    detail.innerHTML = `
      <div class="detail-kicker">ITEM INTEL <span>${esc(catTag)}</span></div>
      <div class="detail-glyph" aria-hidden="true">${this._itemGlyph(item)}</div>
      <h3 class="detail-name">${esc(name)}</h3>
      <div class="detail-sub"><b>${esc(info.singular)} ISSUE</b><i>//</i><span>${esc(this._slotLabel(item))}</span></div>
      <p class="detail-desc">${esc(desc)}</p>
      ${statsHtml}
      <div class="detail-price-row">
        <span class="detail-price">${esc(priceText)}</span>
        <span class="detail-state ${stateClass}">${esc(stateLabel)}</span>
      </div>
      ${note ? `<p class="detail-note">${esc(note)}</p>` : ''}
      <div class="detail-cta"><span class="key-token">[LMB]</span> <b>${esc(cta)}</b></div>
    `;
  }

  _loadoutHtml(data, teamInfo) {
    const ownedNames = data.items
      .filter((it) => this._isOwned(it, data))
      .map((it) => this._itemName(it));
    const ownedSummary = ownedNames.length
      ? `${ownedNames.slice(0, 4).join(' · ')}${ownedNames.length > 4 ? ` +${ownedNames.length - 4}` : ''}`
      : 'NOTHING ISSUED';

    const armorText = data.armor >= 100
      ? (data.helmet ? 'KEVLAR + HELMET' : 'KEVLAR')
      : data.armor > 0 ? `KEVLAR ${data.armor}%` : 'NONE';

    return `
      <div class="detail-kicker">MISSION LOADOUT <span>${esc(teamInfo.singular)}</span></div>
      <h3 class="loadout-title">READY CHECK</h3>
      <div class="loadout-team"><i class="live-dot"></i> DEPLOYING AS ${esc(teamInfo.name)}</div>
      <div class="loadout-rows">
        <div class="loadout-row"><span>FUNDS</span><b>${esc(formatMoney(data.money))}</b></div>
        <div class="loadout-row"><span>ARMOR</span><b class="${data.armor > 0 ? 'is-on' : 'is-off'}">${esc(armorText)}</b></div>
        <div class="loadout-row"><span>HELMET</span><b class="${data.helmet ? 'is-on' : 'is-off'}">${data.helmet ? 'EQUIPPED' : 'NONE'}</b></div>
        ${(data.team || this.state.team) === 'CT' ? `<div class="loadout-row"><span>DEFUSE KIT</span><b class="${data.kit ? 'is-on' : 'is-off'}">${data.kit ? 'EQUIPPED' : 'NONE'}</b></div>` : ''}
        ${data.slotsLeft != null ? `<div class="loadout-row"><span>SLOTS LEFT</span><b>${esc(data.slotsLeft)}</b></div>` : ''}
        ${data.grenadeCount != null ? `<div class="loadout-row"><span>GRENADES</span><b>${esc(data.grenadeCount)}</b></div>` : ''}
        <div class="loadout-row"><span>OWNED</span><b>${esc(ownedSummary)}</b></div>
      </div>
      <div class="loadout-hint">
        <span><b>HOVER</b> AN ITEM FOR INTEL</span>
        <span><b>CLICK</b> A CARD TO PURCHASE</span>
        <span><b class="key-token">[B]</b> CLOSE MENU</span>
      </div>
    `;
  }

  /* ==========================================================================
     Pause menu
     ======================================================================== */

  openPause() {
    this.state.pauseOpen = true;
    this._syncSliders();
    this._renderPauseScore();
    this._setOverlay('pause-menu', true);
    this._focus(this._q('pause-resume'));
  }

  closePause() {
    this.state.pauseOpen = false;
    this._setOverlay('pause-menu', false);
  }

  _renderPauseScore() {
    const { ct, t, round } = this.state.scores;
    setText(this._q('pause-score'), `CT ${ct} — ${t} T · ROUND ${Math.max(1, round)}`);
  }

  _quitToMenu() {
    this._resetTransient();
    this._emit('onQuitToMenu');
    this.hideEnd();
    this.closePause();
    this.closeBuy();
    this.hideScoreboard();
    this.showMenu();
  }

  /* ==========================================================================
     Scoreboard
     ======================================================================== */

  showScoreboard(rows) {
    this.state.scoreboardRows = Array.isArray(rows) ? rows.filter((r) => r && typeof r === 'object') : [];
    this.state.scoreboardOpen = true;
    this._renderScoreboard();
    this._setOverlay('scoreboard', true);
  }

  hideScoreboard() {
    this.state.scoreboardOpen = false;
    this._setOverlay('scoreboard', false);
  }

  _renderScoreboard() {
    const { ct, t, round, winsNeeded } = this.state.scores;
    setText(this._q('sb-score-ct'), String(ct));
    setText(this._q('sb-score-t'), String(t));
    setText(this._q('sb-round-label'), round > 0 ? `ROUND ${round}` : 'WARMUP');
    const target = this._q('sb-target');
    if (target) {
      if (winsNeeded > 0) {
        target.hidden = false;
        setText(target, `FIRST TO ${winsNeeded}`);
      } else {
        target.hidden = true;
      }
    }
    this._renderScoreboardBody();
  }

  _renderScoreboardBody() {
    const body = this._q('scoreboard-body');
    if (!body) return;
    const buckets = splitAndSortRows(this.state.scoreboardRows, this.state.team);
    const ctx = { scores: this.state.scores, showAlive: true };
    body.innerHTML = renderTeamTable('CT', buckets.CT, ctx) + renderTeamTable('T', buckets.T, ctx);
  }

  /* ==========================================================================
     End screen
     ======================================================================== */

  _winnerTeam(winner, scoreCT, scoreT, playerTeam) {
    if (winner != null) {
      const s = String(winner).trim().toLowerCase();
      if (s) {
        if (s === 'player' || s === 'you' || s === 'self') return playerTeam;
        if (s === 'ct' || s.startsWith('counter')) return 'CT';
        if (s === 't' || s.startsWith('terror')) return 'T';
      }
    }
    const ct = toNumber(scoreCT, this.state.scores.ct);
    const t = toNumber(scoreT, this.state.scores.t);
    if (ct > t) return 'CT';
    if (t > ct) return 'T';
    return null;
  }

  showEnd(data = {}) {
    const d = data && typeof data === 'object' ? data : {};
    const rows = Array.isArray(d.rows) ? d.rows.filter((r) => r && typeof r === 'object') : [];
    const playerRow = rows.find((r) => r && r.isPlayer);

    // Rows are authoritative for the player's side if present, so the result
    // colours and "VICTORY / DEFEAT" headline can never disagree with the table.
    if (playerRow) {
      const rowTeam = normalizeTeam(playerRow.team, this.state.team);
      if (rowTeam !== this.state.team) {
        this.state.team = rowTeam;
        this._applyTeam();
      }
    }
    const playerTeam = normalizeTeam(playerRow ? playerRow.team : this.state.team, this.state.team);

    const scoreCT = d.scoreCT != null && Number.isFinite(Number(d.scoreCT))
      ? Math.max(0, Math.round(Number(d.scoreCT))) : this.state.scores.ct;
    const scoreT = d.scoreT != null && Number.isFinite(Number(d.scoreT))
      ? Math.max(0, Math.round(Number(d.scoreT))) : this.state.scores.t;
    this.state.scores.ct = scoreCT;
    this.state.scores.t = scoreT;

    const winTeam = this._winnerTeam(d.winner, scoreCT, scoreT, playerTeam);
    let result = 'draw';
    if (winTeam) result = winTeam === playerTeam ? 'victory' : 'defeat';

    const screen = this._q('end-screen');
    if (screen) screen.dataset.result = result;
    setText(this._q('end-title'), result === 'victory' ? 'VICTORY' : result === 'defeat' ? 'DEFEAT' : 'DRAW');
    setText(this._q('end-subtitle'), winTeam ? (TEAM_INFO[winTeam] || TEAM_INFO.T).win : 'MATCH COMPLETE');
    setText(this._q('end-score-ct'), String(scoreCT));
    setText(this._q('end-score-t'), String(scoreT));
    const difficulty = String(d.difficulty || this.state.difficulty || 'normal').toUpperCase();
    setText(this._q('end-difficulty'), `DIFFICULTY · ${difficulty}`);

    const ctBlock = this._q('end-team-ct');
    const tBlock = this._q('end-team-t');
    if (ctBlock) ctBlock.classList.toggle('is-winner', winTeam === 'CT');
    if (tBlock) tBlock.classList.toggle('is-winner', winTeam === 'T');

    const playerStats = this._q('end-player-stats');
    if (playerStats) {
      if (playerRow) {
        const kills = Math.max(0, Math.round(toNumber(playerRow.kills, 0)));
        const deaths = Math.max(0, Math.round(toNumber(playerRow.deaths, 0)));
        const kd = (kills / Math.max(1, deaths)).toFixed(2);
        playerStats.innerHTML = `<span>YOUR MATCH</span> <b>${kills}</b> KILLS <i>·</i> <b>${deaths}</b> DEATHS <i>·</i> <b>${kd}</b> K/D`;
        playerStats.hidden = false;
      } else {
        playerStats.hidden = true;
        playerStats.innerHTML = '';
      }
    }

    const rowsEl = this._q('end-rows');
    if (rowsEl) {
      const buckets = splitAndSortRows(rows, playerTeam);
      const ctx = { scores: this.state.scores, showAlive: false };
      rowsEl.innerHTML = renderTeamTable('CT', buckets.CT, ctx) + renderTeamTable('T', buckets.T, ctx);
    }

    // Keep the scoreboard header in sync too.
    setText(this._q('sb-score-ct'), String(scoreCT));
    setText(this._q('sb-score-t'), String(scoreT));

    this.state.endData = { winner: winTeam, result, scoreCT, scoreT, rows, difficulty };
    this.state.endOpen = true;
    this._setOverlay('end-screen', true);
    this._focus(this._q('end-play-again'));
  }

  hideEnd() {
    this.state.endOpen = false;
    this._setOverlay('end-screen', false);
  }

  /* ==========================================================================
     Toasts
     ======================================================================== */

  notify(text, kind = 'info') {
    const raw = text == null ? '' : String(text).trim();
    if (!raw) return;
    const container = this._q('toasts');
    if (!container) return;
    const k = String(kind || 'info').toLowerCase();
    const tone = /err|danger|fail|denied|warn/.test(k) ? 'error'
      : /succ|ok|done|win|bought|complete/.test(k) ? 'success' : 'info';
    const icon = tone === 'error' ? 'i-alert' : tone === 'success' ? 'i-check' : 'i-info';

    const el = document.createElement('div');
    el.className = `toast toast--${tone}`;
    el.setAttribute('role', 'status');
    el.innerHTML = `<span class="toast-icon" aria-hidden="true"><svg><use href="#${icon}"></use></svg></span><span class="toast-text"></span>`;
    const textEl = el.querySelector('.toast-text');
    if (textEl) textEl.textContent = raw;
    container.appendChild(el);
    while (container.children.length > 4) container.removeChild(container.firstElementChild);

    setTimeout(() => { el.classList.add('is-leaving'); }, 2600);
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 2920);
  }
}

export default GameUI;
