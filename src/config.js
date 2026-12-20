// Central tuning constants for CS 1.6 Web.
// World scale: 1 unit = 1 metre.

export const CONFIG = {
  // Team / match
  teamSize: 5,
  roundsToWin: 8,
  // Round timing (seconds)
  freezeTime: 6,
  roundTime: 115,
  roundEndDelay: 3.6,
  bombTimer: 40,
  bombPlantTime: 3.2,
  bombDefuseTime: 10,
  bombDefuseKitTime: 5,
  buyTimeAfterFreeze: 30,
  plantReward: 800,

  // Economy
  startMoney: 800,
  maxMoney: 16000,
  winReward: 3250,
  lossBaseReward: 1400,
  lossStepReward: 500,
  maxLossReward: 3400,

  // Movement / physics
  playerRadius: 0.36,
  playerHeight: 1.8,
  crouchHeight: 1.25,
  eyeHeight: 1.62,
  crouchEyeHeight: 1.05,
  stepHeight: 0.46,
  gravity: 16.5,
  jumpSpeed: 5.15,
  runSpeed: 5.45,
  walkFactor: 0.52,
  crouchSpeedFactor: 0.48,
  airAccel: 7.0,
  groundAccel: 72.0,
  groundBrake: 100.0,
  jumpBuffer: 0.09,
  ledgeGrace: 0.065,
  friction: 10.0,

  // Camera
  baseFov: 75,
  menuFov: 52,
  botRadius: 0.34,
  botEyeHeight: 1.6,
  botStepSpeed: 0.42,

  // Head / body hit multipliers
  hitboxes: {
    headRadius: 0.19,
    headCenterY: 1.6,
    bodyHalfWidth: 0.27,
    bodyMinY: 0.38,
    bodyMaxY: 1.42,
    legHalfWidth: 0.24,
    legMaxY: 0.62,
  },
};

export const DIFFICULTIES = {
  easy: {
    id: 'easy',
    label: 'Easy',
    reaction: 0.52,
    aimError: 0.075,
    burstNoise: 0.5,
    turnSpeed: 5.0,
    moveSpeed: 3.45,
    burstPause: [0.45, 0.95],
    headshotChance: 0.06,
    strafeChance: 0.2,
    fovDeg: 75,
    visionRange: 38,
  },
  normal: {
    id: 'normal',
    label: 'Normal',
    reaction: 0.32,
    aimError: 0.048,
    burstNoise: 0.36,
    turnSpeed: 8.0,
    moveSpeed: 3.85,
    burstPause: [0.28, 0.65],
    headshotChance: 0.15,
    strafeChance: 0.45,
    fovDeg: 88,
    visionRange: 46,
  },
  hard: {
    id: 'hard',
    label: 'Hard',
    reaction: 0.19,
    aimError: 0.03,
    burstNoise: 0.24,
    turnSpeed: 12.0,
    moveSpeed: 4.15,
    burstPause: [0.16, 0.4],
    headshotChance: 0.28,
    strafeChance: 0.7,
    fovDeg: 100,
    visionRange: 54,
  },
};

export const SLOT_LABELS = {
  0: 'NONE',
  1: 'PRIMARY',
  2: 'SECONDARY',
  3: 'MELEE',
  4: 'GRENADE',
  5: 'C4',
};

export const BOT_NAMES = {
  T: ['Vitaliy', 'Rashid', 'Karim', 'Yusuf', 'Tariq', 'Omar', 'Hakim', 'Jamal', 'Farid', 'Malik'],
  CT: ['Stone', 'Reeves', 'Kowalski', 'Hayes', 'Doyle', 'Vargas', 'Mercer', 'Bishop', 'Nolan', 'Price'],
};

export const GRENADE_IDS = ['hegrenade', 'flashbang', 'smokegrenade'];

export const EQUIPMENT_ITEMS = {
  kevlar: { id: 'kevlar', name: 'Kevlar Vest', price: 650, category: 'equipment', description: 'Bullet-resistant vest. Protects the torso.' },
  assaultsuit: { id: 'assaultsuit', name: 'Kevlar + Helmet', price: 1000, category: 'equipment', description: 'Vest and helmet. Protects the torso and reduces headshot damage.' },
  defusekit: { id: 'defusekit', name: 'Defuse Kit', price: 200, category: 'equipment', description: 'Cuts bomb defusal time from 10 seconds to 5.' },
};

export const TEAM_LABEL = { T: 'Terrorists', CT: 'Counter-Terrorists' };
