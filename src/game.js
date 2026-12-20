import * as THREE from 'three';
import {
  CONFIG,
  DIFFICULTIES,
  BOT_NAMES,
  SLOT_LABELS,
  GRENADE_IDS as CONFIG_GRENADE_IDS,
  EQUIPMENT_ITEMS,
} from './config.js';
import { WEAPONS, WEAPON_IDS, GRENADE_IDS } from './weapons.js';
import { Bot } from './bots.js';
import {
  clamp,
  rand,
  randInt,
  lerp,
  damp,
  gaussian,
  directionFromYawPitch,
  yawPitchFromDirection,
  flatForward,
  rightFromYaw,
  formatTime,
  choose,
  wrapAngle,
  angleDelta,
  rayAABB,
} from './utils.js';

const DEG2RAD = Math.PI / 180;
const TAU = Math.PI * 2;
const BOMB_DEF = { name: 'C4', armorPenetration: 0.4, killReward: 0, id: 'c4' };
const DEFUSE_START_RANGE = 2.45;
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _e = new THREE.Vector3();

function shuffle(arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function raySphere(origin, dir, center, radius, maxT) {
  const ox = origin.x - center.x;
  const oy = origin.y - center.y;
  const oz = origin.z - center.z;
  const b = ox * dir.x + oy * dir.y + oz * dir.z;
  const c = ox * ox + oy * oy + oz * oz - radius * radius;
  const disc = b * b - c;
  if (disc < 0) return -1;
  const sq = Math.sqrt(disc);
  let t = -b - sq;
  if (t < 0) t = -b + sq;
  if (t < 0 || t > maxT) return -1;
  return t;
}

/**
 * Core game: match flow, human controller, combat, economy, C4, buy menu.
 * Rendering setup and pointer-lock flow live in main.js.
 */
export class Game {
  constructor({ scene, camera, renderer, world, fx, ui, audio, input, viewModel, canvas }) {
    this.scene = scene;
    this.camera = camera;
    this.renderer = renderer;
    this.world = world;
    this.fx = fx;
    this.ui = ui;
    this.audio = audio;
    this.input = input;
    this.vm = viewModel;
    this.canvas = canvas;
    this.mapName = world.name;

    this.settings = { team: 'T', difficulty: 'normal', sensitivity: 1.2, volume: 0.7 };
    this.baseFov = CONFIG.baseFov;
    this.winsNeeded = CONFIG.roundsToWin;
    this.phase = 'menu';
    this.paused = true;
    this.buyOpen = false;
    this.scoreboardOpen = false;

    this.time = 0;
    this.round = 0;
    this.score = { T: 0, CT: 0 };
    this.freezeRemaining = 0;
    this.roundRemaining = 0;
    this.roundEndRemaining = 0;
    this.buyTimeRemaining = 0;
    this.lastFreezeTick = 0;

    this.bombPlanted = false;
    this.bombPlantedThisRound = false;
    this.bombTimeLeft = 0;
    this.bombSite = null;
    this.bombPos = null;
    this.bombDroppedPos = null;
    this.bombCarrier = null;
    this.bombBeepAt = 0;
    this.bombBlink = 0;
    this._suppressEvaluation = false;

    this.tsPlan = { site: 'A', carrierId: null };
    this.humanSurvived = true;
    this.lossStreak = 0;

    this.recoil = { yaw: 0, pitch: 0 };
    this.lastGunFireAt = -99;
    this.grenadesLive = [];
    this.lastBounceSoundAt = -99;
    this.pendingSwitch = null;
    this.action = null;
    this.spectateIndex = 0;
    this.deathCamYaw = 0;
    this.deathCamPitch = 0;

    this.hooks = {};
    this._uiCache = {};
    this._buyCache = null;
    this._scoreboardRefreshAt = 0;

    this.human = this._createHuman();
    this.entities = [this.human];
    this.bots = [];
    this.ws = null;
    this.inv = null;
    this.prevSelection = null;
    this.nextSwitchAt = 0;
    this.burstModes = {};
    this.suppressorState = {};
    this._freshInventory();

    this.menuAngle = 0.65;
    this.bombMesh = null;
    this._buildBombMesh();

    if (this.camera.rotation.order !== 'YXZ') this.camera.rotation.order = 'YXZ';
    this._setMenuCamera(0);

    if (this.vm) {
      this.vm.setVisible(false);
    }
    if (this.input) this.input.enabled = false;

    // Debug/testing hooks (safe to leave in; they only expose already-public methods).
    this.debug = {
      skipFreeze: () => {
        this.freezeRemaining = 0;
      },
      addMoney: (n) => this._addMoney(n),
    };
  }

  _createHuman() {
    return {
      id: 0,
      name: 'You',
      isHuman: true,
      team: this.settings.team,
      alive: false,
      health: 100,
      armor: 0,
      helmet: false,
      kit: false,
      pos: new THREE.Vector3(0, 0, 30),
      vel: new THREE.Vector3(0, 0, 0),
      yaw: 0,
      pitch: 0,
      crouchAmount: 0,
      eyeHeightCurrent: CONFIG.eyeHeight,
      onGround: true,
      jumpUntil: -1,
      groundedUntil: -1,
      kills: 0,
      deaths: 0,
      money: CONFIG.startMoney,
      hasBomb: false,
      stepMeter: 0,
      stepTimer: 0,
      bobPhase: 0,
      moveSpeed: 0,
    };
  }

  // ======================================================================
  //  Inventory / match lifecycle
  // ======================================================================

  _makeGunSlot(id) {
    const def = WEAPONS[id] || WEAPONS.glock18;
    return { id: def.id, mag: def.magSize, reserve: def.reserveAmmo };
  }

  _defaultSidearmId() {
    return this.human.team === 'T' ? 'glock18' : 'usp';
  }

  _freshInventory() {
    const side = this._defaultSidearmId();
    this.inv = {
      primary: null,
      secondary: this._makeGunSlot(side),
      grenades: { hegrenade: 0, flashbang: 0, smokegrenade: 0 },
      c4: false,
      armor: 0,
      helmet: false,
      kit: false,
      money: CONFIG.startMoney,
    };
    this._syncHumanFromInv();
  }

  _syncHumanFromInv() {
    if (!this.inv) return;
    const h = this.human;
    h.armor = this.inv.armor;
    h.helmet = this.inv.helmet;
    h.kit = this.inv.kit;
    h.money = this.inv.money;
  }

  _resetInventoryAfterDeath() {
    this.inv.primary = null;
    this.inv.secondary = this._makeGunSlot(this._defaultSidearmId());
    this.inv.grenades = { hegrenade: 0, flashbang: 0, smokegrenade: 0 };
    this.inv.c4 = false;
    this.inv.armor = 0;
    this.inv.helmet = false;
    this.inv.kit = false;
    this._syncHumanFromInv();
  }

  _refillAmmoForRound() {
    if (!this.inv.secondary) this.inv.secondary = this._makeGunSlot(this._defaultSidearmId());
    for (const slot of [this.inv.primary, this.inv.secondary]) {
      if (!slot) continue;
      const def = WEAPONS[slot.id];
      if (def) {
        slot.mag = def.magSize;
        slot.reserve = def.reserveAmmo;
      }
    }
  }

  _totalGrenades() {
    return CONFIG_GRENADE_IDS.reduce((n, id) => n + (this.inv.grenades[id] || 0), 0);
  }

  _addMoney(amount) {
    if (!this.inv) return;
    this.inv.money = clamp(this.inv.money + amount, 0, CONFIG.maxMoney);
    this.human.money = this.inv.money;
  }

  setPaused(value) {
    this.paused = !!value;
  }

  startMatch(settings = {}) {
    if (settings.team === 'T' || settings.team === 'CT') this.settings.team = settings.team;
    if (settings.difficulty && DIFFICULTIES[settings.difficulty]) {
      this.settings.difficulty = settings.difficulty;
    }
    if (Number.isFinite(settings.sensitivity)) {
      this.settings.sensitivity = clamp(settings.sensitivity, 0.2, 4);
    }
    if (Number.isFinite(settings.volume)) {
      this.settings.volume = clamp(settings.volume, 0, 1);
    }

    // Clean up any previous match.
    this._disposeBots();
    this._clearGrenades();
    this.fx.reset();
    this._hideBombMesh();
    this._cancelAction();
    this._resetBombState();

    this.time = 0;
    this.round = 0;
    this.score = { T: 0, CT: 0 };
    this.lossStreak = 0;
    this.humanSurvived = true;
    this.freezeRemaining = 0;
    this.roundRemaining = 0;
    this.roundEndRemaining = 0;
    this.buyTimeRemaining = 0;
    this.recoil.yaw = 0;
    this.recoil.pitch = 0;
    this.prevSelection = null;
    this.ws = null;
    this.burstModes = {};
    this.suppressorState = {};
    this.human.team = this.settings.team;
    this.human.name = 'You';
    this.human.kills = 0;
    this.human.deaths = 0;
    this.human.alive = false;
    this.human.health = 100;
    this.human.hasBomb = false;
    this.human.pos.set(0, 0, 0);
    this.human.vel.set(0, 0, 0);
    this.human.pitch = 0;
    this.human.crouchAmount = 0;
    this.human.eyeHeightCurrent = CONFIG.eyeHeight;
    this.human.onGround = true;
    this.human.jumpUntil = this.human.groundedUntil = -1;
    this._freshInventory();

    this._uiCache = {};
    this.scoreboardOpen = false;
    this.buyOpen = false;
    this.paused = true; // main.js unlocks simulation when pointer lock succeeds
    this.phase = 'freeze';
    this.spectateIndex = 0;

    this._createBots();
    this.ui.hideMenu();
    this.ui.hideEnd();
    this.ui.closePause();
    this.ui.closeBuy();
    this.ui.hideScoreboard();
    this.ui.setTeam(this.settings.team);
    this.ui.showHUD();
    this.ui.clearKillFeed();
    this.ui.setScope({ visible: false });
    this.ui.setActionProgress(null, null);
    this.ui.setBombBanner(null);

    this.audio.unlock();
    this.audio.ambientStart();

    this._startRound();
  }

  toMenu() {
    this._disposeBots();
    this._clearGrenades();
    this.fx.reset();
    this._hideBombMesh();
    this._cancelAction();
    this._resetBombState();
    this.phase = 'menu';
    this.paused = false;
    this.buyOpen = false;
    this.scoreboardOpen = false;
    this.human.alive = false;
    this.human.health = 0;
    this.ws = null;
    this.recoil.yaw = 0;
    this.recoil.pitch = 0;
    this._setBaseFov();
    if (this.vm) this.vm.setVisible(false);
    this.ui.closeBuy();
    this.ui.closePause();
    this.ui.hideEnd();
    this.ui.hideScoreboard();
    this.ui.hideBanner();
    this.ui.setScope({ visible: false });
    this.ui.setActionProgress(null, null);
    this.ui.setBombBanner(null);
    this.ui.hideHUD();
    this.ui.clearKillFeed();
    this.ui.showMenu();
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch (err) {
        /* ignore */
      }
    }
    this._setMenuCamera(0);
  }

  _setMenuCamera(dt) {
    this.menuAngle += dt * 0.045;
    const r = 34;
    const x = Math.sin(this.menuAngle) * r;
    const z = Math.cos(this.menuAngle) * r;
    const y = 19 + Math.sin(this.menuAngle * 0.7) * 2.6;
    this.camera.position.set(x, y, z);
    this.camera.lookAt(0, 1.2, 0);
    if (this.camera.fov !== CONFIG.menuFov) {
      this.camera.fov = CONFIG.menuFov;
      this.camera.updateProjectionMatrix();
    }
    if (this.vm) this.vm.setVisible(false);
  }

  _updateMenuCamera(dt) {
    this._setMenuCamera(dt);
  }

  _resetBombState() {
    this.bombPlanted = false;
    this.bombPlantedThisRound = false;
    this.bombTimeLeft = 0;
    this.bombSite = null;
    this.bombPos = null;
    this.bombDroppedPos = null;
    this.bombCarrier = null;
    this.bombBeepAt = 0;
    this.bombBlink = 0;
  }

  _createBots() {
    const humanTeam = this.human.team;
    const enemyTeam = humanTeam === 'T' ? 'CT' : 'T';
    const namesT = shuffle(BOT_NAMES.T);
    const namesCT = shuffle(BOT_NAMES.CT);
    const counts = { T: humanTeam === 'T' ? 4 : 5, CT: humanTeam === 'CT' ? 4 : 5 };
    let id = 1;
    for (const team of ['T', 'CT']) {
      const names = team === 'T' ? namesT : namesCT;
      for (let i = 0; i < counts[team]; i++) {
        const bot = new Bot(this, {
          id: id++,
          name: names[i % names.length],
          team,
          difficulty: this.settings.difficulty,
          index: i,
        });
        // Human takes the centered rear slot 5. Keep the lane directly ahead
        // and the immediate shoulders clear by placing teammate bots along
        // the two side lanes of the spawn.
        bot.spawnSlot = team === humanTeam ? ([0, 1, 8, 9, 6, 7, 2, 3, 4][i] ?? i) : i;
        bot.isTeammate = team === humanTeam;
        this.bots.push(bot);
      }
    }
    this.entities = [this.human, ...this.bots];
    void enemyTeam;
  }

  _disposeBots() {
    for (const bot of this.bots) {
      bot.remove();
    }
    this.bots = [];
    this.entities = [this.human];
  }

  _startRound() {
    this.round++;
    this.phase = 'freeze';
    this.freezeRemaining = CONFIG.freezeTime;
    this.roundRemaining = CONFIG.roundTime;
    this.roundEndRemaining = 0;
    this.buyTimeRemaining = CONFIG.buyTimeAfterFreeze;
    this.lastFreezeTick = Math.ceil(this.freezeRemaining) + 1;
    this.bombPlanted = false;
    this.bombPlantedThisRound = false;
    this.bombTimeLeft = 0;
    this.bombSite = null;
    this.bombPos = null;
    this.bombDroppedPos = null;
    this.bombCarrier = null;
    this.bombBeepAt = 0;
    this._hideBombMesh();
    this._clearGrenades();
    this.fx.reset();
    this._clearPendingSwitch();
    this._cancelAction();

    // Inventory: survivors keep their gear, dead players respawn with a sidearm.
    if (this.round > 1 && !this.humanSurvived) {
      this._resetInventoryAfterDeath();
    } else {
      this._refillAmmoForRound();
    }
    if (!this.inv.secondary) this.inv.secondary = this._makeGunSlot(this._defaultSidearmId());
    this.inv.c4 = this.human.team === 'T';
    this._syncHumanFromInv();

    const h = this.human;
    // Slot 5 is the centered rear spawn — a clear view down the lane ahead.
    // Teammate bots use slots 1..4 and enemy bots 0..4, so this avoids overlap.
    const spawnList = this.world.spawns[h.team] || [];
    const sp = spawnList[5] || spawnList[0] || { x: 0, z: 30, yaw: h.team === 'T' ? 0 : Math.PI };
    h.alive = true;
    h.health = 100;
    h.pos.set(sp.x, 0, sp.z);
    h.vel.set(0, 0, 0);
    h.yaw = sp.yaw;
    h.pitch = 0;
    h.crouchAmount = 0;
    h.eyeHeightCurrent = CONFIG.eyeHeight;
    h.onGround = true;
    h.jumpUntil = h.groundedUntil = -1;
    h.hasBomb = h.team === 'T';
    h.stepMeter = 0;
    h.stepTimer = 0;
    h.bobPhase = 0;
    h.moveSpeed = 0;
    this.recoil.yaw = 0;
    this.recoil.pitch = 0;
    this.spectateIndex = 0;
    this.scoreboardOpen = false;

    this._setBaseFov();
    if (this.vm) this.vm.setVisible(true);

    // Round plan + bot spawns/loadouts.
    this.tsPlan = { site: Math.random() < 0.5 ? 'A' : 'B', carrierId: null };
    this._spawnBotsForRound();
    this._assignRoles();
    this._selectInitialWeapon(true);

    // UI state for the new round.
    this.ui.hideBanner();
    this.ui.clearKillFeed();
    this.ui.setScope({ visible: false });
    this.ui.setActionProgress(null, null);
    this.ui.setBombBanner(null);
    this.ui.setAlive(true, '');
    this.ui.setHealth(100);
    this.ui.setArmor(Math.round(h.armor), h.helmet);
    this.ui.setMoney(this.inv.money);
    this.ui.setScores({ ct: this.score.CT, t: this.score.T, round: this.round, winsNeeded: this.winsNeeded });
    this.ui.hideScoreboard();
    this._pushWeaponHud(true);
    this._uiCache = {};
    this._updateUI();
    const subtitle =
      h.team === 'T'
        ? `Squad plan: hit ${this.tsPlan.site} site — you have the C4`
        : 'Defend A and B — stop the Terrorists from planting';
    this.ui.showBanner(`ROUND ${this.round}`, subtitle, 'round', 2700);
    this.audio.roundStart();
  }

  _spawnBotsForRound() {
    const counts = new Map();
    for (const bot of this.bots) {
      const spawnList = this.world.spawns[bot.team] || [];
      const sp = spawnList[bot.spawnSlot % spawnList.length] || { x: 0, z: bot.team === 'T' ? 32 : -32, yaw: bot.team === 'T' ? 0 : Math.PI };
      const loadout = this._botLoadoutForRound(bot, this.round, counts);
      bot.spawn(sp, loadout);
      bot.hasBomb = false;
      bot.kills = bot.kills || 0;
      bot.deaths = bot.deaths || 0;
      bot.money = bot.money || CONFIG.startMoney;
    }
  }

  _botLoadoutForRound(bot, round, counts) {
    const isCT = bot.team === 'CT';
    const pistol = isCT ? 'usp' : 'glock18';
    const smgPool = isCT
      ? ['mp5', 'tmp', 'ump45', 'p90']
      : ['mp5', 'mac10', 'ump45', 'p90'];
    const shotgunPool = ['m3', 'xm1014'];
    const riflePool = isCT ? ['m4a1', 'm4a1', 'famas', 'aug'] : ['ak47', 'ak47', 'galil', 'sg552'];
    const sniperPool = isCT ? ['awp', 'awp', 'scout'] : ['awp', 'awp', 'sg550', 'g3sg1'];
    const heavyPool = ['m249'];
    let weapon = pistol;

    const roll = Math.random();
    if (round <= 1) {
      weapon = pistol;
    } else if (round === 2) {
      if (roll < 0.45) weapon = pistol;
      else if (roll < 0.8) weapon = choose(smgPool);
      else weapon = choose(shotgunPool);
    } else if (round === 3) {
      if (roll < 0.22) weapon = pistol;
      else if (roll < 0.64) weapon = choose([...smgPool, ...shotgunPool]);
      else weapon = choose(riflePool);
    } else {
      if (roll < 0.05) weapon = pistol;
      else if (roll < 0.2) weapon = choose([...smgPool, ...shotgunPool]);
      else if (roll < 0.33) {
        weapon = choose(sniperPool);
        // At most one of each sniper per team.
        if ((counts.get(bot.team + ':' + weapon) || 0) >= 1) weapon = choose(riflePool);
      } else if (roll < 0.36) {
        weapon = choose(heavyPool);
        if ((counts.get(bot.team + ':' + weapon) || 0) >= 1) weapon = choose(riflePool);
      } else {
        weapon = choose(riflePool);
      }
    }

    const def = WEAPONS[weapon] || WEAPONS[pistol];
    if (!def.teams.includes(bot.team)) weapon = pistol;
    counts.set(bot.team + ':' + weapon, (counts.get(bot.team + ':' + weapon) || 0) + 1);

    const armor = round >= 3 ? 100 : round === 2 && Math.random() < 0.35 ? 100 : 0;
    const helmet = armor > 0 && (round >= 5 || (round === 4 && Math.random() < 0.5));
    const kit = isCT && round >= 3 && (round >= 4 || Math.random() < 0.5);
    return { weapon, armor, helmet, kit };
  }

  _assignRoles() {
    const planSite = this.tsPlan.site;
    const ctBots = shuffle(this.bots.filter((b) => b.team === 'CT'));
    ctBots.forEach((bot, i) => {
      bot.setRole(i % 2 === 0 ? 'A' : 'B', 'defend');
    });
    const tBots = this.bots.filter((b) => b.team === 'T');
    for (const bot of tBots) {
      bot.setRole(planSite, 'attack');
      bot.hasBomb = false;
    }
    if (this.human.team === 'CT') {
      const carrier = tBots.length > 0 ? choose(tBots) : null;
      if (carrier) {
        carrier.hasBomb = true;
        carrier.setRole(planSite, 'attack');
        this.tsPlan.carrierId = carrier.id;
      }
    } else {
      this.tsPlan.carrierId = this.human.id;
    }
  }

  _beginLive() {
    if (this.phase !== 'freeze') return;
    this.phase = 'live';
    this.freezeRemaining = 0;
    this.roundRemaining = CONFIG.roundTime;
    this.buyTimeRemaining = CONFIG.buyTimeAfterFreeze;
    this.lastFreezeTick = 0;
    this.audio.roundStart();
    this.ui.showBanner('GO GO GO', 'Round live — take the sites', 'info', 1300);
    this._uiCache = {};
  }

  // ======================================================================
  //  Round flow
  // ======================================================================

  endRound(winner, reason) {
    if (this.phase !== 'live') return;
    if (winner !== 'T' && winner !== 'CT') return;
    this.phase = 'roundEnd';
    this.roundEndRemaining = CONFIG.roundEndDelay;
    this.roundRemaining = Math.min(this.roundRemaining, 0);
    this.humanSurvived = !!this.human.alive;
    this._cancelAction();
    this._clearPendingSwitch();
    this._setScopeLevel(0, true);
    this._hideBombMesh();
    this.scoreboardOpen = false;
    this.ui.hideScoreboard();
    this.ui.setScope({ visible: false });
    this.ui.setActionProgress(null, null);
    this.ui.setBombBanner(null);
    this.ui.closeBuy();
    this.buyOpen = false;

    const humanWon = this.human.team === winner;
    this.score[winner]++;

    if (humanWon) {
      this._addMoney(CONFIG.winReward);
      this.lossStreak = 0;
      this.audio.roundWin();
    } else {
      this.lossStreak++;
      const reward = Math.min(
        CONFIG.lossBaseReward + (this.lossStreak - 1) * CONFIG.lossStepReward,
        CONFIG.maxLossReward,
      );
      this._addMoney(reward);
      this.audio.roundLose();
    }
    // Terrorists get the plant bonus even in a lost round.
    if (this.human.team === 'T' && this.bombPlantedThisRound) {
      this._addMoney(CONFIG.plantReward);
    }

    // Book-keeping for bot pocket money (used only by the scoreboard).
    for (const bot of this.bots) {
      if (bot.team === winner) {
        bot.money = clamp((bot.money || 0) + CONFIG.winReward, 0, CONFIG.maxMoney);
      } else {
        bot.money = clamp((bot.money || 0) + CONFIG.lossBaseReward, 0, CONFIG.maxMoney);
      }
    }

    this.human.money = this.inv.money;
    this.ui.setMoney(this.inv.money);
    this.ui.setArmor(Math.round(this.human.armor), this.human.helmet);
    this.ui.setScores({ ct: this.score.CT, t: this.score.T, round: this.round, winsNeeded: this.winsNeeded });
    if (!this.human.alive) {
      this.ui.setAlive(false, 'You were eliminated');
    }
    this.ui.setHealth(Math.max(0, Math.ceil(this.human.health)));
    const title = winner === 'T' ? 'TERRORISTS WIN' : 'COUNTER-TERRORISTS WIN';
    const subtitle = `${reason}  ·  ${humanWon ? 'Round won' : 'Round lost'}`;
    this.ui.showBanner(title, subtitle, humanWon ? 'win' : 'lose', 3200);
    this._refreshViewModelVisibility();
  }

  _endMatch() {
    if (this.phase === 'matchEnd') return;
    this.phase = 'matchEnd';
    this.paused = true;
    this.buyOpen = false;
    this._cancelAction();
    this._clearPendingSwitch();
    this._hideBombMesh();
    this.ui.closeBuy();
    this.ui.closePause();
    this.ui.hideScoreboard();
    this.ui.hideBanner();
    this.ui.setScope({ visible: false });
    this.ui.setActionProgress(null, null);
    this.scoreboardOpen = false;
    if (this.vm) this.vm.setVisible(false);

    const winner = this.score.T > this.score.CT ? 'T' : 'CT';
    const humanWon = winner === this.human.team;
    this.audio.matchWin && (humanWon ? this.audio.matchWin() : this.audio.matchLose());
    this.ui.showEnd({
      winner,
      scoreCT: this.score.CT,
      scoreT: this.score.T,
      rows: this._getScoreboardRows(),
      difficulty: this.settings.difficulty,
    });
    this.ui.hideHUD();
    if (document.pointerLockElement) {
      try {
        document.exitPointerLock();
      } catch (err) {
        /* ignore */
      }
    }
  }

  _getScoreboardRows() {
    return this.entities
      .map((e) => ({
        name: e.name,
        team: e.team,
        kills: e.kills || 0,
        deaths: e.isHuman ? e.deaths : e.deaths,
        alive: !!e.alive,
        money: Math.round(e.money || 0),
        isPlayer: !!e.isHuman,
        hasBomb: !!e.hasBomb,
        hasKit: e.isHuman ? !!this.inv?.kit : !!e.kit,
      }))
      .sort((a, b) => {
        if (a.team !== b.team) return a.team === 'CT' ? -1 : 1;
        return b.kills - a.kills || a.deaths - b.deaths;
      });
  }

  // ======================================================================
  //  Bot objective helpers
  // ======================================================================

  getPlantSpot(site, bot) {
    const s = this.world.bombsites[site] || this.world.bombsites.A;
    const list = [
      [0.4, 0.2],
      [1.9, 1.2],
      [-1.9, 1.3],
      [1.7, -1.6],
      [-1.7, -1.5],
      [0.2, 2.4],
    ];
    const idx = Math.abs((bot?.id ?? 0) + (site === 'B' ? 2 : 0)) % list.length;
    const off = list[idx];
    const px = clamp(s.center.x + off[0], s.minX + 1.2, s.maxX - 1.2);
    const pz = clamp(s.center.z + off[1], s.minZ + 1.2, s.maxZ - 1.2);
    return (
      this.world.nearestFreePoint(px, pz, 3.5) ||
      this.world.nearestFreePoint(s.center.x, s.center.z, 4) ||
      { x: s.center.x, z: s.center.z }
    );
  }

  getDefendSpot(site, bot, mode = 'defend') {
    const s = this.world.bombsites[site] || this.world.bombsites.A;
    const isCT = bot?.team === 'CT';
    let list;
    if (mode === 'postplant' && !isCT) {
      list = [
        [-3.0, -2.4],
        [3.0, -2.4],
        [-3.0, 1.4],
        [3.0, 1.4],
        [0.0, 3.2],
        [0.0, -3.4],
      ];
    } else if (mode === 'escort') {
      list = [
        [2.4, 2.3],
        [-2.4, 2.3],
        [2.7, -1.7],
        [-2.7, -1.7],
        [0.0, 3.3],
        [0.0, -0.5],
      ];
    } else if (mode === 'attack') {
      list = [
        [1.9, 1.2],
        [-1.9, 1.2],
        [1.9, -1.5],
        [-1.9, -1.5],
        [0.0, 2.6],
        [0.0, -2.7],
      ];
    } else {
      // CT pre-plant defense / any generic defend.
      list = [
        [-2.8, 2.3],
        [2.8, 2.3],
        [-3.2, -1.5],
        [3.2, -1.5],
        [0.0, -3.2],
        [0.0, 3.6],
      ];
    }
    const seed = Math.abs((bot?.id ?? 1) + (bot?.team === 'CT' ? 1 : 0) + (mode === 'postplant' ? 2 : 0));
    const off = list[seed % list.length];
    const px = clamp(s.center.x + off[0], s.minX + 1.1, s.maxX - 1.1);
    const pz = clamp(s.center.z + off[1], s.minZ + 1.1, s.maxZ - 1.1);
    return (
      this.world.nearestFreePoint(px, pz, 3.2) ||
      this.world.nearestFreePoint(s.center.x, s.center.z, 4) ||
      { x: s.center.x, z: s.center.z }
    );
  }

  getEscortSpot(bot) {
    const h = this.human;
    if (!h || !h.alive) return null;
    const fwd = flatForward(h.yaw, _a);
    const right = rightFromYaw(h.yaw, _b);
    const offsets = [
      [1.9, 1.15],
      [1.9, -1.15],
      [3.0, 0.0],
      [1.25, 1.85],
      [1.25, -1.85],
    ];
    const idx = Math.abs(bot?.id ?? 0) % offsets.length;
    const behind = offsets[idx][0];
    const side = offsets[idx][1];
    const px = h.pos.x - fwd.x * behind + right.x * side;
    const pz = h.pos.z - fwd.z * behind + right.z * side;
    return (
      this.world.nearestFreePoint(px, pz, 4.0) ||
      this.world.nearestFreePoint(h.pos.x, h.pos.z, 3.0) || { x: h.pos.x, z: h.pos.z }
    );
  }

  getBombRetrieverBot() {
    if (!this.bombDroppedPos) return null;
    let best = null;
    let bestD = Infinity;
    for (const bot of this.bots) {
      if (!bot.alive || bot.team !== 'T' || bot.hasBomb) continue;
      const d = Math.hypot(bot.pos.x - this.bombDroppedPos.x, bot.pos.z - this.bombDroppedPos.z);
      if (d < bestD) {
        bestD = d;
        best = bot;
      }
    }
    return best;
  }

  // ======================================================================
  //  Bomb (C4)
  // ======================================================================

  _buildBombMesh() {
    if (this.bombMesh) return;
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x3d3b2b, roughness: 0.88 });
    const strapMat = new THREE.MeshStandardMaterial({ color: 0x1c1c19, roughness: 0.95 });
    const plateMat = new THREE.MeshStandardMaterial({ color: 0x1b2a36, roughness: 0.6, metalness: 0.25 });
    const keyMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a2, roughness: 0.5, metalness: 0.4 });
    const wireRed = new THREE.MeshStandardMaterial({ color: 0xa42b22, roughness: 0.7 });
    const wireYellow = new THREE.MeshStandardMaterial({ color: 0xc9a63c, roughness: 0.7 });
    const add = (geo, mat, x, y, z, rx = 0, ry = 0, rz = 0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.rotation.set(rx, ry, rz);
      m.castShadow = true;
      group.add(m);
      return m;
    };
    add(new THREE.BoxGeometry(0.46, 0.16, 0.3), bodyMat, 0, 0.12, 0);
    add(new THREE.BoxGeometry(0.5, 0.035, 0.035), strapMat, 0, 0.2, -0.1);
    add(new THREE.BoxGeometry(0.5, 0.035, 0.035), strapMat, 0, 0.2, 0.1);
    add(new THREE.BoxGeometry(0.22, 0.035, 0.17), plateMat, 0.08, 0.215, 0.02);
    add(new THREE.BoxGeometry(0.07, 0.02, 0.11), keyMat, 0.02, 0.24, 0.02);
    this.bombLedMat = new THREE.MeshStandardMaterial({
      color: 0x2a0505,
      emissive: 0xff1a12,
      emissiveIntensity: 0,
      roughness: 0.35,
    });
    this.bombLed = add(new THREE.SphereGeometry(0.028, 10, 8), this.bombLedMat, 0.15, 0.25, 0.02);
    add(new THREE.CylinderGeometry(0.008, 0.008, 0.2, 5), strapMat, -0.15, 0.26, -0.08, 0, 0, 0.25);
    add(new THREE.BoxGeometry(0.02, 0.02, 0.18), wireRed, -0.07, 0.24, 0.02);
    add(new THREE.BoxGeometry(0.02, 0.02, 0.16), wireYellow, -0.03, 0.235, 0.02);
    group.visible = false;
    group.rotation.order = 'YXZ';
    this.bombMesh = group;
    this.scene.add(group);
  }

  _placeBombMesh(pos) {
    if (!this.bombMesh) this._buildBombMesh();
    this.bombMesh.position.set(pos.x, 0, pos.z);
    this.bombMesh.rotation.y = Math.random() * TAU;
    this.bombMesh.visible = true;
    if (this.bombLedMat) this.bombLedMat.emissiveIntensity = 0;
  }

  _hideBombMesh() {
    if (this.bombMesh) this.bombMesh.visible = false;
    if (this.bombLedMat) this.bombLedMat.emissiveIntensity = 0;
  }

  _dropBombAt(pos) {
    if (this.bombDroppedPos) return;
    if (this.human.hasBomb) {
      this.human.hasBomb = false;
      this.inv.c4 = false;
    }
    this.bombDroppedPos = new THREE.Vector3(pos.x, 0, pos.z);
    this.bombCarrier = null;
    this._placeBombMesh(this.bombDroppedPos);
    if (this.human.team === 'T' && this.human.alive) {
      this.ui.notify('The C4 has been dropped — recover it!', 'error');
    }
    this._uiCache.ability = null;
  }

  _humanAutoPickup() {
    if (this.phase !== 'live' || !this.human.alive) return;
    if (this.human.team !== 'T' || this.human.hasBomb || !this.bombDroppedPos) return;
    const d = Math.hypot(
      this.human.pos.x - this.bombDroppedPos.x,
      this.human.pos.z - this.bombDroppedPos.z,
    );
    if (d > 1.5) return;
    this.inv.c4 = true;
    this.human.hasBomb = true;
    this.bombDroppedPos = null;
    this.bombCarrier = this.human;
    this._hideBombMesh();
    this.audio.actionDone();
    this.ui.notify('C4 recovered — take it to a bombsite', 'success');
  }

  botPickupBomb(bot) {
    if (this.phase !== 'live' || !bot || !bot.alive || bot.team !== 'T' || bot.hasBomb) return;
    if (!this.bombDroppedPos) return;
    const d = Math.hypot(bot.pos.x - this.bombDroppedPos.x, bot.pos.z - this.bombDroppedPos.z);
    if (d > 1.8) return;
    bot.hasBomb = true;
    bot.plantProgress = 0;
    bot.goalKind = null;
    this.bombCarrier = bot;
    this.bombDroppedPos = null;
    this._hideBombMesh();
    if (!this.human.alive && this.human.team === 'T') {
      this.ui.notify(`${bot.name} recovered the C4`, 'info');
    }
  }

  _completePlant(planter, site) {
    if (this.phase !== 'live') return;
    if (this.bombPlanted) return;
    const c4 = WEAPONS.c4;
    const timer = c4?.bombTimer || CONFIG.bombTimer;
    if (!site) site = this.world.bombsiteAt(planter.pos) || this.tsPlan.site || 'A';
    planter.hasBomb = false;
    if (planter.isHuman) {
      this.inv.c4 = false;
      this.human.hasBomb = false;
      this._cancelAction();
    }
    this.bombDroppedPos = null;
    this.bombCarrier = null;
    this.bombPlanted = true;
    this.bombPlantedThisRound = true;
    this.bombSite = site;
    this.bombPos = new THREE.Vector3(planter.pos.x, 0, planter.pos.z);
    this.bombTimeLeft = timer;
    this.bombBeepAt = this.time + 0.35;
    this.bombBlink = 0;
    this._placeBombMesh(this.bombPos);
    this.tsPlan.site = site;
    for (const bot of this.bots) {
      if (bot.alive && bot.team === 'T') bot.roleSite = site;
    }
    if (this.bombLedMat) this.bombLedMat.emissiveIntensity = 0;
    this.audio.bombPlanted();
    if (planter.isHuman) {
      this._equipBestWeapon(true);
    }
    this.ui.showBanner('BOMB PLANTED', `Bombsite ${site} — ${formatTime(timer)} until detonation`, 'bomb', 2300);
    this._uiCache.bombBanner = null;
    this._uiCache.ability = null;
    this._evaluateRoundState();
  }

  completePlantFromBot(bot, site) {
    this._completePlant(bot, site);
  }

  completePlantFromHuman() {
    const site = this.world.bombsiteAt(this.human.pos) || this.tsPlan.site;
    this._completePlant(this.human, site);
  }

  _completeDefuse(defuser) {
    if (this.phase !== 'live' || !this.bombPlanted) return;
    this.bombPlanted = false;
    this.bombTimeLeft = 0;
    this._hideBombMesh();
    if (defuser && defuser.isHuman) this._cancelAction();
    this.audio.defused();
    this.endRound('CT', 'The bomb has been defused');
  }

  completeDefuseFromBot(bot) {
    this._completeDefuse(bot);
  }

  _detonateBomb() {
    if (!this.bombPlanted) return;
    const pos = this.bombPos ? this.bombPos.clone() : this.human.pos.clone();
    const c4 = WEAPONS.c4;
    const radius = c4?.blastRadius || 12;
    const placement = this.placementFor(pos);
    this.fx.explosion(new THREE.Vector3(pos.x, 0.2, pos.z), { scale: 1.9 });
    this.audio.bombExploded({ distance: placement.distance, pan: placement.pan });
    this._suppressEvaluation = true;
    // The blast wipes out Counter-Terrorists near the site (Terrorists win regardless).
    for (const e of this.entities) {
      if (!e.alive || e.team !== 'CT') continue;
      const dx = e.pos.x - pos.x;
      const dz = e.pos.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const dmg = 600 * Math.pow(1 - d / radius, 1.15);
      this.applyDamage(e, dmg, null, BOMB_DEF, 'chest', { explosion: true });
    }
    this._suppressEvaluation = false;
    this.bombPlanted = false;
    this.bombTimeLeft = 0;
    this._hideBombMesh();
    this._cancelAction();
    this.ui.setAlive(this.human.alive, this.human.alive ? '' : 'You were eliminated');
    this.endRound('T', 'The bomb detonated');
  }

  _updateBombTimers(dt) {
    if (!this.bombPlanted) return;
    this.bombTimeLeft = Math.max(0, this.bombTimeLeft - dt);
    this.bombBlink = Math.max(0, this.bombBlink - dt);
    if (this.bombLedMat) {
      this.bombLedMat.emissiveIntensity = this.bombBlink > 0 ? 2.4 : 0;
    }
    if (this.time >= this.bombBeepAt) {
      const rem = this.bombTimeLeft;
      const interval = rem > 20 ? 1.0 : rem > 10 ? 0.6 : rem > 5 ? 0.34 : 0.17;
      this.bombBeepAt = this.time + interval;
      this.bombBlink = 0.13;
      if (this.bombLedMat) this.bombLedMat.emissiveIntensity = 2.4;
      const pl = this.placementFor(this.bombPos);
      this.audio.bombTick(rem < 10, { distance: pl.distance, pan: pl.pan });
    }
    if (this.bombTimeLeft <= 0) {
      this._detonateBomb();
    }
  }

  // ======================================================================
  //  Main update loop
  // ======================================================================

  update(dt) {
    if (this.phase === 'menu') {
      this._updateMenuCamera(dt);
      return;
    }
    if (this.phase === 'matchEnd') return;
    if (this.paused || this.buyOpen) return;
    dt = clamp(dt, 0, 0.05);
    if (dt <= 0) return;
    this.time += dt;
    this.fx.update(dt);
    this._handleScoreboard();
    if (this.phase === 'freeze' || this.phase === 'live') {
      this._handleGlobalKeys();
      if (this.buyOpen) {
        this._updateUI();
        return;
      }
    }

    if (this.phase === 'freeze') this._updateFreeze(dt);
    else if (this.phase === 'live') this._updateLive(dt);
    else if (this.phase === 'roundEnd') this._updateRoundEnd(dt);

    if (this.phase === 'matchEnd') return;
    this._updateCamera(dt);
    if (this.vm) {
      const h = this.human;
      const speed = h.alive ? Math.hypot(h.vel.x, h.vel.z) : 0;
      this.vm.update(dt, {
        speed,
        onGround: h.onGround,
        crouch: h.crouchAmount > 0.5,
        moving: speed > 0.35,
        mouseDX: this._frameMouseDX || 0,
        mouseDY: this._frameMouseDY || 0,
        reloading: !!(this.ws && this.ws.reloading),
      });
    }
    this._updateUI();
    this._drawRadar();
  }

  _handleScoreboard() {
    const want =
      this.input.isDown('Tab') &&
      !this.buyOpen &&
      this.phase !== 'menu' &&
      this.phase !== 'matchEnd';
    if (want) {
      if (!this.scoreboardOpen) {
        this.scoreboardOpen = true;
        this.ui.showScoreboard(this._getScoreboardRows());
        this._scoreboardRefreshAt = this.time + 0.25;
      } else if (this.time >= this._scoreboardRefreshAt) {
        this.ui.showScoreboard(this._getScoreboardRows());
        this._scoreboardRefreshAt = this.time + 0.3;
      }
    } else if (this.scoreboardOpen) {
      this.scoreboardOpen = false;
      this.ui.hideScoreboard();
    }
  }

  _handleGlobalKeys() {
    if (this.input.wasPressed('KeyB') && !this.buyOpen) {
      const can = this.canBuyNow();
      if (can.ok) this.openBuy();
      else if (can.reason) this.ui.notify(can.reason, 'info');
    }
  }

  onInputSuspended() {
    if (this.scoreboardOpen) {
      this.scoreboardOpen = false;
      this.ui.hideScoreboard();
    }
    if (this.input) this.input.clear();
  }

  _updateFreeze(dt) {
    this._updateHumanPosture(dt);
    if (this.human.alive) {
      this._updateHumanLook();
      this._processWeaponKeys();
      this._processAltFire();
    }
    if (this.freezeRemaining > 0) {
      this.freezeRemaining = Math.max(0, this.freezeRemaining - dt);
      const sec = Math.ceil(this.freezeRemaining);
      if (sec !== this.lastFreezeTick) {
        this.lastFreezeTick = sec;
        if (sec > 0 && sec <= 5) this.audio.freezeTick(sec);
      }
    }
    for (const bot of this.bots) bot.update(dt);
    if (this.freezeRemaining <= 0) this._beginLive();
  }

  _updateLive(dt) {
    if (this.buyTimeRemaining > 0) this.buyTimeRemaining = Math.max(0, this.buyTimeRemaining - dt);
    if (this.roundRemaining > 0) this.roundRemaining = Math.max(0, this.roundRemaining - dt);

    this._updateHumanPosture(dt);
    if (this.human.alive) {
      this._updateHumanLook();
      this._processWeaponKeys();
      this._processAltFire();
      this._updateHumanActions(dt);
      if (this.phase === 'live') {
        this._processPendingSwitch();
        this._updateHumanMovement(dt);
        this._updateRecoilRecovery(dt);
        this._handleTrigger(dt);
        this._humanAutoPickup();
      }
    } else {
      this._handleSpectatorInput();
    }

    // Let the squad adapt when the human C4 carrier picks a site.
    if (
      this.phase === 'live' &&
      this.human.alive &&
      this.human.team === 'T' &&
      this.human.hasBomb &&
      !this.bombPlanted
    ) {
      const site = this.world.bombsiteAt(this.human.pos);
      if (site && site !== this.tsPlan.site) {
        this.tsPlan.site = site;
        for (const bot of this.bots) {
          if (bot.alive && bot.team === 'T' && !bot.hasBomb) bot.roleSite = site;
        }
      }
    }

    for (const bot of this.bots) bot.update(dt);

    if (this.phase === 'live') {
      this._updateGrenades(dt);
      if (this.phase === 'live') this._updateBombTimers(dt);
      if (this.phase === 'live' && this.roundRemaining <= 0 && !this.bombPlanted) {
        this.endRound('CT', 'Time ran out');
      }
    }
  }

  _updateRoundEnd(dt) {
    this._updateHumanPosture(dt);
    if (this.human.alive) this._updateHumanLook();
    for (const bot of this.bots) bot.update(dt);
    this.roundEndRemaining -= dt;
    if (this.roundEndRemaining <= 0) {
      if (this.score.T >= this.winsNeeded || this.score.CT >= this.winsNeeded) {
        this._endMatch();
      } else {
        this._startRound();
      }
    }
  }

  // ======================================================================
  //  Human movement & actions
  // ======================================================================

  _updateHumanPosture(dt) {
    const h = this.human;
    if (!h.alive) {
      h.crouchAmount = damp(h.crouchAmount, 0, 14, dt);
      h.eyeHeightCurrent = lerp(CONFIG.eyeHeight, CONFIG.crouchEyeHeight, h.crouchAmount);
      return;
    }
    const held =
      this.input.isDown('ControlLeft') ||
      this.input.isDown('ControlRight') ||
      this.input.isDown('KeyC');
    const allowed = this.phase === 'freeze' || this.phase === 'live';
    const target = allowed && held ? 1 : 0;
    h.crouchAmount = damp(h.crouchAmount, target, 16, dt);
    if (Math.abs(h.crouchAmount - target) < 0.002) h.crouchAmount = target;
    h.eyeHeightCurrent = lerp(CONFIG.eyeHeight, CONFIG.crouchEyeHeight, h.crouchAmount);
  }

  _updateHumanLook() {
    const h = this.human;
    if (!h.alive) return;
    const dx = this.input.mouseDX || 0;
    const dy = this.input.mouseDY || 0;
    this._frameMouseDX = dx;
    this._frameMouseDY = dy;
    let sens = 0.0022 * this.settings.sensitivity;
    if (this.ws && this.ws.scoped) sens *= clamp(this.camera.fov / this.baseFov, 0.12, 1);
    h.yaw = wrapAngle(h.yaw - dx * sens);
    h.pitch = clamp(h.pitch - dy * sens, -1.48, 1.48);
  }

  _updateRecoilRecovery(dt) {
    const since = this.time - this.lastGunFireAt;
    const rate = since > 0.13 ? (this.ws && this.ws.scoped ? 10 : 9) : 0;
    if (rate > 0) {
      this.recoil.pitch = damp(this.recoil.pitch, 0, rate, dt);
      this.recoil.yaw = damp(this.recoil.yaw, 0, rate, dt);
      if (Math.abs(this.recoil.pitch) < 0.0004) this.recoil.pitch = 0;
      if (Math.abs(this.recoil.yaw) < 0.0004) this.recoil.yaw = 0;
    }
    if (this.ws && this.ws.kind === 'gun' && this.time - (this.ws.lastShotAt || -99) > 0.34) {
      this.ws.shotsInSpray = 0;
    }
  }

  _handleSpectatorInput() {
    const wheel = this.input.consumeWheel();
    const cycle =
      this.input.mouseWasPressed(0) ||
      this.input.wasPressed('ArrowRight') ||
      this.input.wasPressed('ArrowLeft') ||
      wheel !== 0;
    if (!cycle) return;
    const list = this._aliveTeammates();
    if (list.length === 0) return;
    this.spectateIndex = (this.spectateIndex + (wheel < 0 || this.input.wasPressed('ArrowLeft') ? -1 : 1) + list.length) % list.length;
    this.ui.setAlive(false, this._spectateMessage());
  }

  _aliveTeammates() {
    return this.bots.filter((b) => b.alive && b.team === this.human.team);
  }

  _getSpectateTarget() {
    const list = this._aliveTeammates();
    if (list.length === 0) return null;
    return list[this.spectateIndex % list.length];
  }

  _spectateMessage() {
    const t = this._getSpectateTarget();
    if (!t) return 'You were eliminated';
    return `Spectating ${t.name}  ·  click or scroll to switch`;
  }

  _defuseDuration() {
    return this.human.kit
      ? WEAPONS.c4?.defuseKitTime || CONFIG.bombDefuseKitTime
      : WEAPONS.c4?.defuseTime || CONFIG.bombDefuseTime;
  }

  _updateHumanActions(dt) {
    const h = this.human;
    const inp = this.input;
    const c4 = WEAPONS.c4;
    const plantTime = c4?.plantTime || CONFIG.bombPlantTime;
    const now = this.time;
    if (!h.alive || this.phase !== 'live') {
      if (this.action) this._cancelAction();
      return;
    }
    const eDown = inp.isDown('KeyE');

    if (this.action) {
      if (!eDown || inp.wasPressed('Space')) {
        this._cancelAction();
        return;
      }
      if (this.action.type === 'plant') {
        const site = this.world.bombsiteAt(h.pos);
        if (!this.inv.c4 || !this.ws || this.ws.kind !== 'c4' || !site) {
          this._cancelAction();
          return;
        }
        this.action.progress += dt;
        if (this.action.progress >= this.action.duration) {
          const pr = this.action.progress;
          this.action.progress = pr;
          this.completePlantFromHuman();
        }
      } else if (this.action.type === 'defuse') {
        const d = this.bombPos
          ? Math.hypot(h.pos.x - this.bombPos.x, h.pos.z - this.bombPos.z)
          : Infinity;
        if (!this.bombPlanted || d > 2.7) {
          this._cancelAction();
          return;
        }
        this.action.progress += dt;
        if (this.action.progress >= this.action.duration) {
          this._completeDefuse(h);
        }
      }
      return;
    }

    if (!eDown) return;
    if (!h.onGround) return;

    // Counter-Terrorist: defuse has priority when near the bomb.
    if (h.team === 'CT' && this.bombPlanted && this.bombPos) {
      const d = Math.hypot(h.pos.x - this.bombPos.x, h.pos.z - this.bombPos.z);
      if (d <= DEFUSE_START_RANGE) {
        if (this.ws && this.ws.kind === 'gun' && this.ws.reloading) {
          this.ws.reloading = false;
          this.ws.reloadEndAt = 0;
        }
        this._setScopeLevel(0, true);
        this.action = { type: 'defuse', progress: 0, duration: this._defuseDuration() };
        this.audio.defuseStart();
        return;
      }
    }

    const site = this.world.bombsiteAt(h.pos);
    if (h.team === 'T' && site && this.inv.c4 && this.ws && this.ws.kind === 'c4') {
      if (this.ws.kind === 'gun' && this.ws.reloading) {
        this.ws.reloading = false;
        this.ws.reloadEndAt = 0;
      }
      this.action = { type: 'plant', progress: 0, duration: plantTime };
      this._uiCache.ability = null;
    }
    void now;
  }

  _cancelAction() {
    if (!this.action) return;
    this.action = null;
    if (this.ui) this.ui.setActionProgress(null, null);
    this._uiCache.actionKey = null;
  }

  _updateHumanMovement(dt) {
    const h = this.human;
    const inp = this.input;
    let f = 0;
    let r = 0;
    if (h.alive && this.phase === 'live' && !this.action) {
      if (inp.isDown('KeyW')) f += 1;
      if (inp.isDown('KeyS')) f -= 1;
      if (inp.isDown('KeyD')) r += 1;
      if (inp.isDown('KeyA')) r -= 1;
    }
    const flatF = flatForward(h.yaw, _a);
    const flatR = rightFromYaw(h.yaw, _b);
    const wish = _c.set(0, 0, 0).addScaledVector(flatF, f).addScaledVector(flatR, r);
    if (wish.lengthSq() > 0) wish.normalize();
    const moving = wish.lengthSq() > 0;
    const walking = inp.isDown('ShiftLeft') || inp.isDown('ShiftRight');
    const defSpeed = this.ws?.def?.speed ?? 1;
    const maxSpeed =
      CONFIG.runSpeed *
      defSpeed *
      (walking ? CONFIG.walkFactor : 1) *
      lerp(1, CONFIG.crouchSpeedFactor, h.crouchAmount);

    if (h.onGround) {
      const vx = wish.x * maxSpeed - h.vel.x;
      const vz = wish.z * maxSpeed - h.vel.z;
      const braking = !moving || h.vel.x * wish.x + h.vel.z * wish.z < 0;
      const delta = (braking ? CONFIG.groundBrake : CONFIG.groundAccel) * dt;
      const fraction = delta / Math.max(delta, Math.hypot(vx, vz), Number.EPSILON);
      h.vel.x += vx * fraction;
      h.vel.z += vz * fraction;
    } else if (moving) {
      // Limited air control, preserving jump momentum.
      const add = CONFIG.airAccel * dt;
      const current = h.vel.x * wish.x + h.vel.z * wish.z;
      const cap = maxSpeed * 0.92;
      if (current < cap) {
        const inc = Math.min(add, Math.max(0, cap - current));
        h.vel.x += wish.x * inc;
        h.vel.z += wish.z * inc;
      }
    }

    const hsBefore = Math.hypot(h.vel.x, h.vel.z);
    if (hsBefore > 18) {
      h.vel.x *= 18 / hsBefore;
      h.vel.z *= 18 / hsBefore;
    }

    // Jump.
    if (h.onGround) h.groundedUntil = this.time + CONFIG.ledgeGrace;
    if (!h.alive || this.phase !== 'live' || this.action) {
      h.jumpUntil = -1;
    } else if (inp.wasPressed('Space')) {
      h.jumpUntil = this.time + CONFIG.jumpBuffer;
    }
    if (this.time <= h.jumpUntil && this.time <= h.groundedUntil) {
      h.jumpUntil = h.groundedUntil = -1;
      h.vel.y = CONFIG.jumpSpeed;
      h.onGround = false;
    }

    const height = lerp(CONFIG.playerHeight, CONFIG.crouchHeight, h.crouchAmount);
    const stepH = h.onGround ? CONFIG.stepHeight : 0.04;
    const dx = h.vel.x * dt;
    const dz = h.vel.z * dt;
    if (dx !== 0) {
      if (this._canHumanOccupy(h.pos.x + dx, h.pos.z, h.pos.y, height, CONFIG.playerRadius, stepH)) {
        h.pos.x += dx;
      } else {
        h.vel.x = 0;
      }
    }
    if (dz !== 0) {
      if (this._canHumanOccupy(h.pos.x, h.pos.z + dz, h.pos.y, height, CONFIG.playerRadius, stepH)) {
        h.pos.z += dz;
      } else {
        h.vel.z = 0;
      }
    }

    // Vertical physics and standing on low props.
    const support = this._supportHeightAt(
      h.pos.x,
      h.pos.z,
      h.pos.y,
      h.onGround,
      CONFIG.playerRadius,
    );
    const deltaV = CONFIG.gravity * dt;
    const newY = h.pos.y + (h.vel.y - deltaV * 0.5) * dt;
    h.vel.y -= deltaV;
    if (newY <= support + 0.0001 && h.vel.y <= 0) {
      const impactSpeedSq = h.vel.y ** 2 - 2 * CONFIG.gravity * (support - newY);
      if (!h.onGround && impactSpeedSq > 3 ** 2) this._onHumanLand();
      h.pos.y = support;
      h.vel.y = 0;
      h.onGround = true;
    } else if (
      h.onGround &&
      support < h.pos.y &&
      h.pos.y - support <= CONFIG.stepHeight + 0.04 &&
      h.vel.y <= 0
    ) {
      h.pos.y = support;
      h.vel.y = 0;
      h.onGround = true;
    } else {
      h.pos.y = newY;
      h.onGround = false;
    }

    h.moveSpeed = Math.hypot(h.vel.x, h.vel.z);
    const quiet = walking || h.crouchAmount > 0.55 || !!this.action;
    if (h.onGround && h.moveSpeed > 1.3 && !quiet && this.phase === 'live') {
      h.stepMeter += h.moveSpeed * dt;
      if (h.stepMeter >= 2.0) {
        h.stepMeter = 0;
        this.audio.footstep({ isLocal: true, surface: 'sand', volume: 0.55, distance: 0, pan: 0 });
      }
    } else if (h.moveSpeed < 0.2) {
      h.stepMeter = Math.min(h.stepMeter, 1.3);
    }
    h.bobPhase += dt * (h.moveSpeed * 1.85 + (h.onGround ? 0.15 : 0));
  }

  _canHumanOccupy(x, z, feetY, height, radius, stepHeight) {
    const list = this.world.moveColliders;
    const r2 = radius * radius - 1e-7;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.maxY <= feetY + stepHeight + 0.0001) continue;
      if (c.minY >= feetY + height - 0.0001) continue;
      const nx = clamp(x, c.minX, c.maxX);
      const nz = clamp(z, c.minZ, c.maxZ);
      const ddx = x - nx;
      const ddz = z - nz;
      if (ddx * ddx + ddz * ddz < r2) return false;
    }
    return true;
  }

  _supportHeightAt(x, z, feetY, onGround, radius) {
    let support = 0;
    const threshold = feetY + (onGround ? CONFIG.stepHeight : 0.04) + 0.002;
    const r2 = radius * radius - 1e-7;
    const list = this.world.moveColliders;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      if (c.maxY <= 0.05 || c.maxY > threshold) continue;
      const nx = clamp(x, c.minX, c.maxX);
      const nz = clamp(z, c.minZ, c.maxZ);
      const dx = x - nx;
      const dz = z - nz;
      if (dx * dx + dz * dz < r2) {
        if (c.maxY > support) support = c.maxY;
      }
    }
    return support;
  }

  _onHumanLand() {
    this.audio.footstep({ isLocal: true, surface: 'sand', volume: 0.8, distance: 0, pan: 0 });
  }

  // ======================================================================
  //  Weapons: selection, scopes, firing
  // ======================================================================

  _setBaseFov() {
    if (this.camera.fov !== this.baseFov) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
  }

  _refreshViewModelVisibility() {
    if (!this.vm) return;
    const scoped = !!(this.ws && this.ws.scoped);
    const visible =
      this.human.alive &&
      this.phase !== 'menu' &&
      this.phase !== 'matchEnd' &&
      !scoped;
    this.vm.setVisible(visible);
  }

  _setScopeLevel(level, silent = false) {
    const ws = this.ws;
    if (!ws) {
      this._setBaseFov();
      this.ui.setScope({ visible: false });
      return;
    }
    const def = ws.def;
    const max = def.secondary === 'scope' && Array.isArray(def.scopeFovs) ? def.scopeFovs.length : 0;
    if (max === 0) level = 0;
    level = clamp(level, 0, max);
    ws.scopeLevel = level;
    ws.scoped = level > 0;
    this.camera.fov = level > 0 ? def.scopeFovs[level - 1] : this.baseFov;
    this.camera.updateProjectionMatrix();
    this.ui.setScope({
      visible: level > 0,
      fovLabel: level > 0 ? (level === max ? 'MAX' : 'ZOOM') : undefined,
    });
    this._refreshViewModelVisibility();
    this._uiCache.crossVisible = null;
    if (!silent) this.audio.uiClick();
  }

  _saveCurrentWeapon() {
    const ws = this.ws;
    if (!ws) return;
    if (ws.kind === 'gun') {
      const slot = ws.slot === 1 ? this.inv.primary : this.inv.secondary;
      if (slot && slot.id === ws.id) {
        slot.mag = ws.mag;
        slot.reserve = ws.reserve;
      }
    } else if (ws.kind === 'grenade') {
      if (this.inv.grenades[ws.id] != null) {
        this.inv.grenades[ws.id] = Math.max(0, ws.mag);
      }
    }
  }

  _equipSelection(kind, id, slot, opts = {}) {
    const def = WEAPONS[id];
    if (!def) return false;
    if (kind === 'gun') {
      const slotObj = slot === 1 ? this.inv.primary : this.inv.secondary;
      if (!slotObj || slotObj.id !== id) return false;
    }
    this._setScopeLevel(0, true);
    this._setBaseFov();
    const now = this.time;
    const instant = !!opts.instant;
    const ws = {
      kind,
      id,
      slot,
      def,
      mag: 0,
      reserve: 0,
      reloading: false,
      reloadEndAt: 0,
      nextFire: instant ? now : now + 0.34,
      equipEndAt: instant ? now : now + 0.34,
      burstLeft: 0,
      burstNextAt: 0,
      burstMode: false,
      suppressed: false,
      scopeLevel: 0,
      scoped: false,
      lastShotAt: -99,
      shotsInSpray: 0,
      autoReloadAt: 0,
      semiQueuedUntil: 0,
      emptyClickAt: 0,
    };
    if (kind === 'gun') {
      const slotObj = slot === 1 ? this.inv.primary : this.inv.secondary;
      ws.mag = slotObj.mag;
      ws.reserve = slotObj.reserve;
      if (def.secondary === 'silencer') {
        if (this.suppressorState[id] == null) this.suppressorState[id] = !!def.defaultSuppressed;
        ws.suppressed = this.suppressorState[id];
      }
      if (def.secondary === 'burst') ws.burstMode = !!this.burstModes[id];
    } else if (kind === 'grenade') {
      ws.mag = this.inv.grenades[id] || 0;
    }

    this.ws = ws;
    this.nextSwitchAt = now + 0.14;
    if (this.vm) {
      this.vm.setWeapon(id, { suppressed: ws.suppressed });
      if (!instant) this.vm.triggerEquip();
    }
    if (!opts.silent && !instant) this.audio.equip();
    this._refreshViewModelVisibility();
    this._pushWeaponHud(true);
    this._uiCache.ability = null;
    this._uiCache.crossVisible = null;
    return true;
  }

  _selectInitialWeapon(instant = true) {
    let kind = 'knife';
    let id = 'knife';
    let slot = 3;
    if (this.inv.primary) {
      kind = 'gun';
      id = this.inv.primary.id;
      slot = 1;
    } else if (this.inv.secondary) {
      kind = 'gun';
      id = this.inv.secondary.id;
      slot = 2;
    }
    this.prevSelection = { kind: 'knife', id: 'knife', slot: 3 };
    this.ws = null;
    this._equipSelection(kind, id, slot, { silent: true, instant });
    this.nextSwitchAt = 0;
  }

  _selectSlot(slot, opts = {}) {
    if (!this.human.alive) return false;
    if (this.phase !== 'freeze' && this.phase !== 'live') return false;
    if (this.action) return false;
    if (this.buyOpen) return false;
    const now = this.time;
    if (now < this.nextSwitchAt) return false;
    const ws = this.ws;
    let kind = null;
    let id = null;
    if (slot === 1) {
      if (!this.inv.primary) return false;
      kind = 'gun';
      id = this.inv.primary.id;
    } else if (slot === 2) {
      if (!this.inv.secondary) return false;
      kind = 'gun';
      id = this.inv.secondary.id;
    } else if (slot === 3) {
      kind = 'knife';
      id = 'knife';
    } else if (slot === 4) {
      const available = GRENADE_IDS.filter((g) => (this.inv.grenades[g] || 0) > 0);
      if (available.length === 0) return false;
      let idx = 0;
      if (ws && ws.kind === 'grenade') {
        idx = (available.indexOf(ws.id) + 1) % available.length;
      }
      id = available[idx];
      kind = 'grenade';
    } else if (slot === 5) {
      if (this.human.team !== 'T' || !this.inv.c4) return false;
      kind = 'c4';
      id = 'c4';
    } else {
      return false;
    }
    if (ws && ws.kind === kind && ws.id === id) return false;
    if (ws) this.prevSelection = { kind: ws.kind, id: ws.id, slot: ws.slot };
    this._saveCurrentWeapon();
    this._clearPendingSwitch();
    return this._equipSelection(kind, id, slot, opts);
  }

  _selectPrevious() {
    if (!this.human.alive) return;
    if (this.phase !== 'freeze' && this.phase !== 'live') return;
    if (this.action) return;
    if (this.buyOpen) return;
    const now = this.time;
    if (now < this.nextSwitchAt) return;
    const p = this.prevSelection;
    if (!p) return;
    const ws = this.ws;
    let valid = false;
    if (p.kind === 'gun') {
      const slotObj = p.slot === 1 ? this.inv.primary : this.inv.secondary;
      valid = !!(slotObj && slotObj.id === p.id);
    } else if (p.kind === 'knife') {
      valid = true;
    } else if (p.kind === 'grenade') {
      valid = (this.inv.grenades[p.id] || 0) > 0;
    } else if (p.kind === 'c4') {
      valid = this.human.team === 'T' && this.inv.c4;
    }
    if (!valid) return;
    if (ws && ws.kind === p.kind && ws.id === p.id) return;
    this.prevSelection = ws ? { kind: ws.kind, id: ws.id, slot: ws.slot } : null;
    this._saveCurrentWeapon();
    this._clearPendingSwitch();
    this._equipSelection(p.kind, p.id, p.slot);
  }

  _weaponSlots() {
    const slots = [];
    if (this.inv.primary) slots.push(1);
    if (this.inv.secondary) slots.push(2);
    slots.push(3);
    if (this._totalGrenades() > 0) slots.push(4);
    if (this.human.team === 'T' && this.inv.c4) slots.push(5);
    return slots;
  }

  _cycleWeapon(dir) {
    if (!this.human.alive) return;
    if (this.phase !== 'freeze' && this.phase !== 'live') return;
    if (this.action) return;
    if (this.time < this.nextSwitchAt) return;
    const slots = this._weaponSlots();
    if (slots.length === 0) return;
    const ws = this.ws;
    const curSlot = ws ? (ws.kind === 'c4' ? 5 : ws.slot) : 3;
    let idx = slots.indexOf(curSlot);
    if (idx < 0) idx = dir > 0 ? -1 : 0;
    idx = (idx + (dir > 0 ? 1 : -1) + slots.length) % slots.length;
    this._selectSlot(slots[idx]);
  }

  _equipBestWeapon(instant = false, silent = false) {
    if (!this.inv) return;
    let kind = 'knife';
    let id = 'knife';
    let slot = 3;
    if (this.inv.primary) {
      kind = 'gun';
      id = this.inv.primary.id;
      slot = 1;
    } else if (this.inv.secondary) {
      kind = 'gun';
      id = this.inv.secondary.id;
      slot = 2;
    }
    const old = this.ws;
    if (old && old.kind !== 'c4') {
      this.prevSelection = { kind: old.kind, id: old.id, slot: old.slot };
    } else {
      this.prevSelection = { kind: 'knife', id: 'knife', slot: 3 };
    }
    this._clearPendingSwitch();
    return this._equipSelection(kind, id, slot, { instant, silent });
  }

  _processWeaponKeys() {
    const inp = this.input;
    const wheel = inp.consumeWheel();
    if (!this.human.alive) return;
    if (this.action) return;
    if (inp.wasPressed('Digit1')) this._selectSlot(1);
    else if (inp.wasPressed('Digit2')) this._selectSlot(2);
    else if (inp.wasPressed('Digit3')) this._selectSlot(3);
    else if (inp.wasPressed('Digit4')) this._selectSlot(4);
    else if (inp.wasPressed('Digit5')) this._selectSlot(5);
    if (inp.wasPressed('KeyQ')) this._selectPrevious();
    if (wheel !== 0) this._cycleWeapon(wheel > 0 ? 1 : -1);
    if (inp.wasPressed('KeyR') && this.phase === 'live') {
      if (this.ws && this.ws.kind === 'gun') this._startReload(this.time, true);
    }
  }

  _processAltFire() {
    if (!this.human.alive) return;
    if (!this.input.mouseWasPressed(2)) return;
    if (this.action) return;
    const ws = this.ws;
    if (!ws || ws.kind !== 'gun') return;
    const def = ws.def;
    if (ws.reloading) return;
    if (def.secondary === 'scope') {
      const max = Array.isArray(def.scopeFovs) ? def.scopeFovs.length : 0;
      if (max <= 0) return;
      this._setScopeLevel((ws.scopeLevel || 0) + 1 > max ? 0 : (ws.scopeLevel || 0) + 1);
    } else if (def.secondary === 'silencer') {
      this.suppressorState[ws.id] = !ws.suppressed;
      ws.suppressed = !ws.suppressed;
      if (this.vm) this.vm.setSuppressed(ws.id, ws.suppressed);
      ws.equipEndAt = Math.max(ws.equipEndAt, this.time + 0.32);
      ws.nextFire = Math.max(ws.nextFire, this.time + 0.32);
      if (this.vm) this.vm.triggerEquip();
      this.audio.equip();
      this.ui.notify(ws.suppressed ? 'Suppressor attached' : 'Suppressor removed', 'info');
    } else if (def.secondary === 'burst') {
      this.burstModes[ws.id] = !ws.burstMode;
      ws.burstMode = !ws.burstMode;
      ws.burstLeft = 0;
      this.audio.uiClick();
      this.ui.notify(ws.burstMode ? 'Burst-fire mode ON' : 'Burst-fire mode OFF', 'info');
    }
  }

  _startReload(now, manual = false) {
    const ws = this.ws;
    if (!ws || ws.kind !== 'gun') return;
    if (this.action) return;
    if (ws.reloading) return;
    const def = ws.def;
    if (ws.mag >= def.magSize) return;
    if (ws.reserve <= 0) return;
    if (ws.scoped) this._setScopeLevel(0, true);
    ws.reloading = true;
    ws.reloadEndAt = now + def.reloadTime;
    ws.burstLeft = 0;
    ws.nextFire = Math.max(ws.nextFire, now + def.reloadTime);
    ws.semiQueuedUntil = 0;
    if (this.vm) this.vm.triggerReload(def.reloadTime);
    this.audio.reload(def.id);
    void manual;
  }

  _updateReloadState(now) {
    const ws = this.ws;
    if (!ws || ws.kind !== 'gun') return;
    if (ws.reloading && now >= ws.reloadEndAt) {
      const def = ws.def;
      const need = def.magSize - ws.mag;
      const take = Math.min(need, ws.reserve);
      ws.mag += take;
      ws.reserve -= take;
      ws.reloading = false;
      ws.reloadEndAt = 0;
      ws.autoReloadAt = 0;
      this._pushAmmoHud();
    }
  }

  _handleTrigger(dt) {
    if (this.phase !== 'live' || !this.human.alive) return;
    const ws = this.ws;
    if (!ws) return;
    const now = this.time;
    const inp = this.input;

    if (ws.kind === 'gun') {
      this._updateReloadState(now);
      if (this.action) return;
      const def = ws.def;
      if (ws.reloading) return;
      const lmbPressed = inp.mouseWasPressed(0);
      const lmbDown = inp.isMouseDown(0);

      if (now < ws.equipEndAt) return;
      if (now < ws.nextFire) {
        if (lmbPressed && !ws.burstMode && !def.auto) {
          ws.semiQueuedUntil = ws.nextFire + 0.035;
        }
        return;
      }
      if (ws.mag <= 0) {
        if (ws.reserve > 0) {
          if (now >= (ws.autoReloadAt || 0) || lmbPressed) this._startReload(now, true);
        } else if (lmbPressed) {
          if (now >= (ws.emptyClickAt || 0)) {
            this.audio.emptyClick();
            ws.emptyClickAt = now + 0.28;
          }
        }
        return;
      }

      // Continue an in-progress burst.
      if (ws.burstLeft > 0) {
        if (now >= ws.burstNextAt) {
          this._fireGunShot(now);
          if (ws.burstLeft > 0) {
            ws.burstLeft--;
            if (ws.burstLeft > 0) {
              ws.burstNextAt = now + (def.burstCycle || 0.06);
              ws.nextFire = ws.burstNextAt;
            } else {
              ws.burstNextAt = 0;
              ws.nextFire = now + Math.max(def.cycleTime * 1.4, 0.16);
            }
          }
        }
        return;
      }

      if (ws.burstMode) {
        const wants = lmbPressed || (def.auto && lmbDown);
        if (!wants) return;
        ws.burstLeft = def.burstCount || 3;
        this._fireGunShot(now);
        if (ws.burstLeft > 0) {
          ws.burstLeft--;
          if (ws.burstLeft > 0) {
            ws.burstNextAt = now + (def.burstCycle || 0.06);
            ws.nextFire = ws.burstNextAt;
          } else {
            ws.burstNextAt = 0;
            ws.nextFire = now + Math.max(def.cycleTime * 1.4, 0.16);
          }
        }
        return;
      }

      if (def.auto) {
        if (!lmbDown) return;
      } else {
        const queued = ws.semiQueuedUntil && now <= ws.semiQueuedUntil;
        if (!lmbPressed && !queued) return;
        ws.semiQueuedUntil = 0;
      }
      this._fireGunShot(now);
      ws.nextFire = now + def.cycleTime;
      return;
    }

    if (ws.kind === 'knife') {
      if (this.action) return;
      if (now < ws.nextFire || now < ws.equipEndAt) return;
      if (inp.mouseWasPressed(2)) this._knifeAttack(true, now);
      else if (inp.isMouseDown(0)) this._knifeAttack(false, now);
      return;
    }

    if (ws.kind === 'grenade') {
      if (this.action) return;
      if (now < ws.nextFire || now < ws.equipEndAt) return;
      const lmb = inp.mouseWasPressed(0);
      const rmb = inp.mouseWasPressed(2);
      if (!lmb && !rmb) return;
      if (ws.mag > 0) {
        this._throwGrenade(rmb, now);
      } else if (!this.pendingSwitch) {
        this._schedulePendingSwitch(0.05, () => {
          if (this.ws && this.ws.kind === 'grenade') this._equipBestWeapon(false, false);
        });
      }
      return;
    }
    // C4: planting is handled with E in _updateHumanActions.
  }

  _computeSpread() {
    const ws = this.ws;
    if (!ws || ws.kind !== 'gun') return 0;
    const def = ws.def;
    const h = this.human;
    const speed = Math.hypot(h.vel.x, h.vel.z);
    const maxSpeed = CONFIG.runSpeed * (def.speed || 1);
    const ratio = clamp(speed / Math.max(0.1, maxSpeed), 0, 1.4);
    let spread = def.spreadDeg || 0;
    spread += (def.moveSpreadDeg || 0) * Math.min(1, ratio);
    if (!h.onGround) spread += 4.2;
    if (h.crouchAmount > 0.5) spread *= 0.78;
    if (ws.scoped) spread *= 0.22;
    else if (def.secondary === 'scope' && Array.isArray(def.scopeFovs) && def.scopeFovs.length) {
      spread *= 2.5;
    }
    if (ws.suppressed) spread *= 0.94;
    spread += Math.min(ws.shotsInSpray, 14) * 0.12;
    if (def.secondary === 'scope' && ratio > 0.2) {
      spread += (def.moveSpreadDeg || 0) * ratio * (ws.scoped ? 0.85 : 1.4);
    }
    return Math.max(0, spread);
  }

  _fireGunShot(now) {
    const ws = this.ws;
    if (!ws || ws.kind !== 'gun') return;
    const def = ws.def;
    const h = this.human;
    if (ws.mag <= 0) return;
    ws.mag--;
    const totalYaw = h.yaw + this.recoil.yaw;
    const totalPitch = clamp(h.pitch + this.recoil.pitch, -1.5, 1.5);
    const spread = this._computeSpread();
    let dir;
    if (spread > 0.0001) {
      const angle = Math.random() * TAU;
      const radius = Math.tan(spread * DEG2RAD) * Math.sqrt(Math.random());
      const yaw = totalYaw + radius * Math.cos(angle);
      const pitch = clamp(totalPitch + radius * Math.sin(angle), -1.52, 1.52);
      dir = directionFromYawPitch(yaw, pitch, _a);
    } else {
      dir = directionFromYawPitch(totalYaw, totalPitch, _a);
    }
    const origin = this.getEyePosition(_b);
    this.hitscan(h, origin, dir, def, { suppressed: ws.suppressed });
    if (this.vm) this.vm.triggerFire();
    this.audio.shot(def.id, { suppressed: ws.suppressed, isLocal: true, volume: 1, distance: 0, pan: 0 });
    const rec = def.recoil || { up: 0, side: 0 };
    this.recoil.pitch = clamp(this.recoil.pitch + rec.up * (0.86 + Math.random() * 0.28), 0, 1.0);
    this.recoil.yaw += (Math.random() * 2 - 1) * rec.side;
    if (Math.random() < 0.35) this.recoil.yaw += (Math.random() * 2 - 1) * rec.side * 0.6;
    this.lastGunFireAt = now;
    ws.lastShotAt = now;
    ws.shotsInSpray = Math.min(ws.shotsInSpray + 1, 15);
    ws.semiQueuedUntil = 0;
    if (ws.mag <= 0) {
      ws.burstLeft = 0;
      ws.autoReloadAt = now + 0.22;
    }
    this._pushAmmoHud();
  }

  _knifeAttack(stab, now) {
    const ws = this.ws;
    if (!ws || ws.kind !== 'knife') return;
    const def = ws.def;
    const h = this.human;
    const eye = this.getEyePosition(_a);
    const viewDir = this.getViewDirection(_b);
    const vdx = viewDir.x;
    const vdz = viewDir.z;
    const vlen = Math.hypot(vdx, vdz) || 1;
    const fx = vdx / vlen;
    const fz = vdz / vlen;
    const maxRange = stab ? def.stabRange || 2.0 : def.meleeRange || 1.8;
    const minDot = stab ? 0.55 : 0.25;
    let best = null;
    let bestScore = Infinity;
    for (const e of this.entities) {
      if (!e.alive || e.team === h.team) continue;
      const dx = e.pos.x - h.pos.x;
      const dz = e.pos.z - h.pos.z;
      const horiz = Math.hypot(dx, dz);
      if (horiz > maxRange + 0.25) continue;
      if (horiz < 0.001) continue;
      const dot = (dx / horiz) * fx + (dz / horiz) * fz;
      if (dot < minDot) continue;
      const chest = this.getAimPoint(e, false, _c);
      if (!this.world.segmentClear(eye, chest)) continue;
      const score = horiz - dot * 0.6;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    if (this.vm) this.vm.triggerMelee(stab);
    this.audio.knifeSwing(stab);
    if (best) {
      const chest = this.getAimPoint(best, false, _c);
      const facing = flatForward(best.yaw || 0, _d);
      const ax = h.pos.x - best.pos.x;
      const az = h.pos.z - best.pos.z;
      const al = Math.hypot(ax, az) || 1;
      const behind = facing.x * (ax / al) + facing.z * (az / al) < -0.25;
      let dmg = stab ? def.stabDamage || 65 : def.damage || 25;
      if (behind) dmg *= 4;
      this.fx.blood(chest, viewDir, 2);
      this.audio.knifeHit();
      this.applyDamage(best, dmg, h, def, 'chest', { melee: true, backstab: behind });
      if (h.alive) this.ui.hitMarker(false);
    }
    ws.nextFire = now + (stab ? def.stabCycle || 1.0 : def.cycleTime || 0.4);
    ws.lastShotAt = now;
    this.lastGunFireAt = -99;
  }

  _throwGrenade(underhand, now) {
    const ws = this.ws;
    if (!ws || ws.kind !== 'grenade') return;
    const type = ws.id;
    const def = ws.def;
    const count = this.inv.grenades[type] || 0;
    if (count <= 0) return;
    const eye = this.getEyePosition(_a);
    const dir = this.getViewDirection(_b);
    const right = rightFromYaw(this.human.yaw + this.recoil.yaw, _c);
    const power = (def.throwSpeed || 16) * (underhand ? 0.58 : 1);
    const origin = new THREE.Vector3(
      eye.x + dir.x * 0.35 + right.x * 0.13,
      eye.y + dir.y * 0.35 - 0.1,
      eye.z + dir.z * 0.35 + right.z * 0.13,
    );
    const vel = new THREE.Vector3(dir.x * power, dir.y * power + (underhand ? 0.9 : 1.8), dir.z * power);
    vel.x += this.human.vel.x * 0.35;
    vel.z += this.human.vel.z * 0.35;
    this._spawnGrenade(type, this.human, origin, vel, now + (def.fuseTime || 1.8));

    this.inv.grenades[type] = count - 1;
    ws.mag = count - 1;
    if (this.vm) this.vm.triggerThrow();
    this.audio.shot(type, { isLocal: true, volume: 0.8, distance: 0, pan: 0 });
    ws.nextFire = now + 0.68;
    this._pushAmmoHud();
    if (count - 1 <= 0) {
      this._schedulePendingSwitch(0.62, () => {
        if (this.ws && this.ws.kind === 'grenade' && this.ws.mag <= 0) {
          const others = GRENADE_IDS.filter((g) => g !== type && (this.inv.grenades[g] || 0) > 0);
          if (others.length > 0) {
            const cur = this.ws;
            if (cur) this.prevSelection = { kind: cur.kind, id: cur.id, slot: cur.slot };
            this._equipSelection('grenade', others[0], 4);
          } else {
            this._equipBestWeapon(false, false);
          }
        }
      });
    }
  }

  _schedulePendingSwitch(delay, fn) {
    this.pendingSwitch = { at: this.time + delay, fn };
  }

  _processPendingSwitch() {
    if (!this.pendingSwitch) return;
    if (this.time < this.pendingSwitch.at) return;
    const p = this.pendingSwitch;
    this.pendingSwitch = null;
    try {
      p.fn();
    } catch (err) {
      console.error('Pending switch failed', err);
    }
  }

  _clearPendingSwitch() {
    this.pendingSwitch = null;
  }

  // ======================================================================
  //  Combat: hitscan, damage, kills
  // ======================================================================

  getEyePosition(out = new THREE.Vector3()) {
    const h = this.human;
    return out.set(h.pos.x, h.pos.y + h.eyeHeightCurrent, h.pos.z);
  }

  getViewDirection(out = new THREE.Vector3()) {
    const h = this.human;
    return directionFromYawPitch(
      h.yaw + this.recoil.yaw,
      clamp(h.pitch + this.recoil.pitch, -1.5, 1.5),
      out,
    );
  }

  _humanTracerOrigin() {
    const h = this.human;
    const yaw = h.yaw + this.recoil.yaw;
    const pitch = clamp(h.pitch + this.recoil.pitch, -1.5, 1.5);
    const f = directionFromYawPitch(yaw, pitch, _a);
    const r = rightFromYaw(yaw, _b);
    const eye = this.getEyePosition(_c);
    return eye
      .addScaledVector(f, 0.55)
      .addScaledVector(r, 0.16)
      .add(new THREE.Vector3(0, -0.12, 0));
  }

  botMuzzlePos(bot) {
    const yaw = bot.aimYaw || bot.yaw || 0;
    const fx = -Math.sin(yaw);
    const fz = -Math.cos(yaw);
    const rx = Math.cos(yaw);
    const rz = -Math.sin(yaw);
    return new THREE.Vector3(
      bot.pos.x + fx * 0.62 + rx * 0.16,
      bot.pos.y + 1.28,
      bot.pos.z + fz * 0.62 + rz * 0.16,
    );
  }

  getAimPoint(entity, head = false, out = new THREE.Vector3()) {
    const f = entity.isHuman ? 1 - 0.32 * (entity.crouchAmount || 0) : 1;
    const y = head ? 1.6 * f : 1.12 * f;
    return out.set(entity.pos.x, entity.pos.y + y, entity.pos.z);
  }

  _rayEntity(origin, dir, e, maxT) {
    const f = e.isHuman ? 1 - 0.32 * (e.crouchAmount || 0) : 1;
    const px = e.pos.x;
    const py = e.pos.y;
    const pz = e.pos.z;
    let bestT = maxT;
    let part = null;
    // Head sphere.
    const hcx = px;
    const hcy = py + 1.6 * f;
    const hcz = pz;
    const hr = CONFIG.hitboxes.headRadius;
    let tHead = raySphere(origin, dir, { x: hcx, y: hcy, z: hcz }, hr, bestT);
    if (tHead >= 0 && tHead < bestT) {
      bestT = tHead;
      part = 'head';
    }
    // Body boxes (chest, stomach, legs). Nearby ties prefer the head already found.
    const boxes = [
      ['chest', 0.95 * f, 1.42 * f, 0.27],
      ['stomach', 0.52 * f, 0.95 * f, 0.27],
      ['legs', 0.0, 0.52 * f, 0.24],
    ];
    for (let i = 0; i < boxes.length; i++) {
      const [name, minY, maxY, half] = boxes[i];
      const box = {
        minX: px - half,
        maxX: px + half,
        minY: py + minY,
        maxY: py + maxY,
        minZ: pz - half,
        maxZ: pz + half,
      };
      const hit = rayAABB(origin, dir, box, bestT);
      if (hit && hit.t < bestT - 1e-5) {
        bestT = hit.t;
        part = name;
      }
    }
    return part ? { t: bestT, part } : null;
  }

  hasLOS(from, to) {
    if (this.fx && this.fx.isLineBlockedBySmoke(from, to)) return false;
    return this.world.segmentClear(from, to);
  }

  _surfaceFor(kind) {
    if (kind === 'crate' || kind === 'door') return 'wood';
    if (kind === 'car' || kind === 'barrel') return 'metal';
    return 'stone';
  }

  hitscan(owner, origin, dir, def, opts = {}) {
    const pellets = Math.max(1, Math.min(12, def.pellets || 1));
    const results = [];
    let hitAny = false;
    let headAny = false;
    // Copy inputs up front: external helpers use shared scratch vectors.
    const rayOrigin = origin.clone();
    const baseDir = dir.clone().normalize();
    const visualStart = owner.isHuman ? this._humanTracerOrigin() : this.botMuzzlePos(owner);
    let baseYaw = 0;
    let basePitch = 0;
    if (pellets > 1) {
      const yp = yawPitchFromDirection(baseDir);
      baseYaw = yp.yaw;
      basePitch = yp.pitch;
    }
    for (let p = 0; p < pellets; p++) {
      let pelletDir;
      if (pellets > 1) {
        const extraDeg = Math.max(0.2, (def.spreadDeg || 0) * 1.15 + 0.9);
        const extra = Math.tan(extraDeg * DEG2RAD);
        const a = Math.random() * TAU;
        const rr = extra * Math.sqrt(Math.random());
        pelletDir = directionFromYawPitch(
          baseYaw + rr * Math.cos(a),
          clamp(basePitch + rr * Math.sin(a), -1.52, 1.52),
          new THREE.Vector3(),
        );
      } else {
        pelletDir = baseDir;
      }
      const worldHit = this.world.castRay(rayOrigin, pelletDir, 110);
      let bestT = worldHit ? worldHit.t : 110;
      let bestEntity = null;
      let bestPart = null;
      for (const e of this.entities) {
        if (!e.alive || e === owner || e.team === owner.team) continue;
        const hit = this._rayEntity(rayOrigin, pelletDir, e, bestT);
        if (hit && hit.t < bestT) {
          bestT = hit.t;
          bestEntity = e;
          bestPart = hit.part;
        }
      }
      const endT = bestEntity ? bestT : worldHit ? worldHit.t : 110;
      const end = new THREE.Vector3().copy(rayOrigin).addScaledVector(pelletDir, endT);
      this.fx.tracer(visualStart, end, 0xffe1a0);
      if (bestEntity) {
        hitAny = true;
        if (bestPart === 'head') headAny = true;
        this.fx.blood(end, pelletDir, 1);
        const falloff = Math.pow(def.rangeModifier ?? 1, endT / 10);
        const base = (def.damage || 0) * falloff;
        const dealt = this.applyDamage(bestEntity, base, owner, def, bestPart, {
          headshot: bestPart === 'head',
          distance: endT,
        });
        results.push({
          entity: bestEntity,
          part: bestPart,
          killed: !bestEntity.alive,
          damage: dealt,
          point: end,
        });
      } else if (worldHit) {
        this.fx.impact(worldHit.point, worldHit.normal, this._surfaceFor(worldHit.collider.kind));
      }
    }
    if (hitAny && owner.isHuman) {
      this.ui.hitMarker(headAny);
      this.audio.hitMarker(headAny);
    }
    void opts;
    return results;
  }

  applyDamage(target, baseAmount, attacker, def, part = 'chest', opts = {}) {
    if (!target || !target.alive || !(baseAmount > 0)) return 0;
    if (this.phase !== 'live' && !opts.allowNonLive) return 0;
    const headshot = part === 'head';
    let dmg = baseAmount;
    if (headshot) dmg *= 4;
    else if (part === 'stomach') dmg *= 1.25;
    else if (part === 'legs') dmg *= 0.75;

    if (target.armor > 0) {
      let protects = part !== 'legs';
      if (headshot) protects = !!target.helmet;
      if (protects) {
        const pen = clamp(def && def.armorPenetration != null ? def.armorPenetration : 0.5, 0.05, 1);
        const absorbed = dmg * (1 - pen) * 0.5;
        target.armor = Math.max(0, target.armor - absorbed);
        dmg *= pen;
        if (target.isHuman) this.inv.armor = target.armor;
      }
    }
    dmg = Math.max(0.01, dmg);
    target.health = Math.max(0, target.health - dmg);

    if (target.isHuman) {
      this.ui.setHealth(Math.max(0, Math.ceil(target.health)));
      this.ui.setArmor(Math.round(target.armor), target.helmet);
      const now = this.time;
      if (now - (this._lastHurtFxAt || -99) > 0.075) {
        this._lastHurtFxAt = now;
        this.ui.damageFlash(clamp(dmg / 50, 0.25, 1));
        this.audio.hurt();
      }
    } else if (typeof target.onDamaged === 'function') {
      target.onDamaged(attacker, dmg);
    }

    if (target.health <= 0) {
      this._handleKill(target, attacker, def, part, opts);
    }
    return dmg;
  }

  _handleKill(victim, killer, def, part = 'chest', opts = {}) {
    if (!victim.alive) return;
    const hadBomb = !!victim.hasBomb;
    victim.alive = false;
    victim.health = 0;

    if (victim.isHuman) {
      victim.deaths++;
      this._cancelAction();
      this._clearPendingSwitch();
      this._setScopeLevel(0, true);
      if (this.ws) {
        this.ws.reloading = false;
        this.ws.burstLeft = 0;
      }
      victim.vel.set(0, 0, 0);
      this.deathCamYaw = victim.yaw + this.recoil.yaw;
      this.deathCamPitch = clamp(victim.pitch + this.recoil.pitch, -1.5, 1.5);
      this.spectateIndex = 0;
      this.ui.setHealth(0);
      this.ui.setAlive(false, 'You were eliminated');
      this._refreshViewModelVisibility();
    } else {
      victim.die(killer);
      victim.mesh.visible = true;
    }

    if (killer && killer !== victim) {
      killer.kills = (killer.kills || 0) + 1;
      if (killer.isHuman) {
        const reward = def && def.killReward != null ? def.killReward : 300;
        this._addMoney(reward);
        this.ui.setMoney(this.inv.money);
      } else if (def && def.killReward) {
        killer.money = clamp((killer.money || 0) + def.killReward, 0, CONFIG.maxMoney);
      }
    }

    const weaponName = def && def.name ? def.name : 'Unknown';
    const selfKill = killer === victim;
    const killerLabel = killer ? killer.name : def === BOMB_DEF ? 'C4' : 'World';
    const killerTeam = killer ? killer.team : def === BOMB_DEF ? 'T' : null;
    this.ui.killFeed({
      killer: killerLabel,
      victim: victim.name,
      weaponName,
      headshot: part === 'head',
      killerTeam,
      victimTeam: victim.team,
      playerInvolved: (killer && killer.isHuman) || victim.isHuman,
      suicide: selfKill,
    });

    if (hadBomb) {
      this._dropBombAt(victim.pos);
    }

    if (victim.isHuman) {
      this.ui.setAlive(false, this._spectateMessage());
    }

    if (!this._suppressEvaluation) this._evaluateRoundState();
    void opts;
  }

  _evaluateRoundState() {
    if (this.phase !== 'live' || this._suppressEvaluation) return;
    let tAlive = 0;
    let ctAlive = 0;
    for (const e of this.entities) {
      if (!e.alive) continue;
      if (e.team === 'T') tAlive++;
      else if (e.team === 'CT') ctAlive++;
    }
    if (this.bombPlanted) {
      if (ctAlive === 0) this.endRound('T', 'Counter-Terrorists eliminated');
      return;
    }
    if (ctAlive === 0) {
      this.endRound('T', 'Counter-Terrorists eliminated');
    } else if (tAlive === 0) {
      this.endRound('CT', 'Terrorists eliminated');
    }
  }

  // ======================================================================
  //  Grenades (thrown projectiles)
  // ======================================================================

  _makeGrenadeMesh(type) {
    const group = new THREE.Group();
    const add = (geo, color, x, y, z, rough = 0.7, metal = 0.2) => {
      const m = new THREE.Mesh(
        geo,
        new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal }),
      );
      m.position.set(x, y, z);
      m.castShadow = true;
      group.add(m);
      return m;
    };
    if (type === 'hegrenade') {
      add(new THREE.SphereGeometry(0.08, 12, 9), 0x46523b, 0, 0, 0, 0.8, 0.2);
      add(new THREE.CylinderGeometry(0.028, 0.032, 0.07, 8), 0x8a8a7f, 0, 0.095, 0, 0.5, 0.5);
      add(new THREE.CylinderGeometry(0.012, 0.012, 0.035, 6), 0x4b4b46, 0, 0.145, 0, 0.5, 0.5);
      add(new THREE.BoxGeometry(0.045, 0.012, 0.02), 0xb7b7ab, 0.014, 0.085, 0, 0.4, 0.5);
    } else if (type === 'flashbang') {
      add(new THREE.CylinderGeometry(0.058, 0.058, 0.17, 10), 0x9b9d9b, 0, 0, 0, 0.55, 0.45);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.035, 10), 0xc9b15a, 0, -0.03, 0, 0.5, 0.4);
      add(new THREE.CylinderGeometry(0.06, 0.06, 0.035, 10), 0x4c6f91, 0, 0.03, 0, 0.5, 0.4);
      add(new THREE.CylinderGeometry(0.022, 0.026, 0.06, 7), 0x55554f, 0, 0.115, 0, 0.5, 0.5);
    } else {
      add(new THREE.CylinderGeometry(0.065, 0.065, 0.19, 10), 0x7b806d, 0, 0, 0, 0.65, 0.3);
      add(new THREE.CylinderGeometry(0.067, 0.067, 0.04, 10), 0xd9d8ce, 0, 0.015, 0, 0.55, 0.2);
      add(new THREE.CylinderGeometry(0.067, 0.067, 0.03, 10), 0x59604b, 0, -0.055, 0, 0.6, 0.2);
      add(new THREE.CylinderGeometry(0.02, 0.026, 0.06, 7), 0x4b4c42, 0, 0.125, 0, 0.5, 0.5);
    }
    return group;
  }

  _spawnGrenade(type, owner, origin, velocity, fuseAt) {
    const def = WEAPONS[type] || WEAPONS.hegrenade;
    const mesh = this._makeGrenadeMesh(type);
    mesh.position.copy(origin);
    this.scene.add(mesh);
    const g = {
      type,
      def,
      owner,
      ownerTeam: owner.team,
      pos: origin.clone(),
      vel: velocity.clone(),
      fuseAt,
      mesh,
      radius: 0.085,
      spin: new THREE.Vector3(rand(-6, 6), rand(-4, 4), rand(-6, 6)),
      rest: false,
    };
    this.grenadesLive.push(g);
    return g;
  }

  _disposeMeshTree(mesh) {
    if (!mesh) return;
    mesh.traverse((o) => {
      if (o.isMesh) {
        if (o.geometry) o.geometry.dispose();
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        for (const m of mats) if (m && m.dispose) m.dispose();
      }
    });
  }

  _clearGrenades() {
    for (const g of this.grenadesLive) {
      if (g.mesh && g.mesh.parent) g.mesh.parent.remove(g.mesh);
      this._disposeMeshTree(g.mesh);
    }
    this.grenadesLive.length = 0;
  }

  _grenadeBounceSound(g, impact) {
    if (this.time - (this.lastBounceSoundAt || -99) < 0.06) return;
    this.lastBounceSoundAt = this.time;
    const pl = this.placementFor(g.pos);
    this.audio.grenadeBounce({
      distance: pl.distance,
      pan: pl.pan,
      volume: clamp(impact * 0.18, 0.25, 1),
    });
  }

  _resolveGrenadeSolids(g) {
    const list = this.world.moveColliders;
    const r = g.radius;
    for (let i = 0; i < list.length; i++) {
      const c = list[i];
      const nx = clamp(g.pos.x, c.minX, c.maxX);
      const ny = clamp(g.pos.y, c.minY, c.maxY);
      const nz = clamp(g.pos.z, c.minZ, c.maxZ);
      let dx = g.pos.x - nx;
      let dy = g.pos.y - ny;
      let dz = g.pos.z - nz;
      const d2 = dx * dx + dy * dy + dz * dz;
      if (d2 >= r * r) continue;
      if (d2 > 1e-10) {
        const dist = Math.sqrt(d2);
        const n = { x: dx / dist, y: dy / dist, z: dz / dist };
        const push = r - dist;
        g.pos.x += n.x * push;
        g.pos.y += n.y * push;
        g.pos.z += n.z * push;
        const vn = g.vel.x * n.x + g.vel.y * n.y + g.vel.z * n.z;
        if (vn < 0) {
          const imp = -vn;
          g.vel.x -= (1 + 0.42) * vn * n.x;
          g.vel.y -= (1 + 0.42) * vn * n.y;
          g.vel.z -= (1 + 0.42) * vn * n.z;
          g.vel.multiplyScalar(0.94);
          if (imp > 1.4) this._grenadeBounceSound(g, imp);
        }
      } else {
        // Center is inside the box: push out along the nearest face.
        const px1 = Math.abs(g.pos.x - c.minX);
        const px2 = Math.abs(c.maxX - g.pos.x);
        const py1 = Math.abs(g.pos.y - c.minY);
        const py2 = Math.abs(c.maxY - g.pos.y);
        const pz1 = Math.abs(g.pos.z - c.minZ);
        const pz2 = Math.abs(c.maxZ - g.pos.z);
        const m = Math.min(px1, px2, py1, py2, pz1, pz2);
        if (m === px1) g.pos.x = c.minX - r;
        else if (m === px2) g.pos.x = c.maxX + r;
        else if (m === py1) g.pos.y = c.minY - r;
        else if (m === py2) g.pos.y = c.maxY + r;
        else if (m === pz1) g.pos.z = c.minZ - r;
        else g.pos.z = c.maxZ + r;
        if (m === px1 || m === px2) g.vel.x *= -0.4;
        else if (m === py1 || m === py2) g.vel.y *= -0.4;
        else g.vel.z *= -0.4;
      }
    }
  }

  _updateGrenades(dt) {
    const gravity = 13.5;
    for (let i = this.grenadesLive.length - 1; i >= 0; i--) {
      const g = this.grenadesLive[i];
      if (!g.mesh) continue;
      g.vel.y -= gravity * dt;
      const speed = g.vel.length();
      const steps = clamp(Math.ceil((speed * dt) / 0.06), 1, 7);
      const sdt = dt / steps;
      for (let s = 0; s < steps; s++) {
        g.pos.addScaledVector(g.vel, sdt);
        if (g.pos.y < g.radius) {
          g.pos.y = g.radius;
          if (g.vel.y < 0) {
            const impact = -g.vel.y;
            if (impact > 1.1) {
              g.vel.y = impact * 0.36;
              g.vel.x *= 0.74;
              g.vel.z *= 0.74;
              this._grenadeBounceSound(g, impact);
            } else {
              g.vel.y = 0;
              g.vel.x *= 0.86;
              g.vel.z *= 0.86;
            }
          }
        }
        this._resolveGrenadeSolids(g);
      }
      if (g.pos.y <= g.radius + 0.003 && Math.abs(g.vel.y) < 0.45) {
        const f = Math.exp(-3.6 * dt);
        g.vel.x *= f;
        g.vel.z *= f;
        if (Math.hypot(g.vel.x, g.vel.z) < 0.2) {
          g.vel.x = 0;
          g.vel.z = 0;
        }
      }
      g.mesh.position.copy(g.pos);
      g.mesh.rotation.x += g.spin.x * dt;
      g.mesh.rotation.y += g.spin.y * dt;
      g.mesh.rotation.z += g.spin.z * dt;
      if (this.time >= g.fuseAt) {
        this._detonateGrenade(g);
        this.grenadesLive.splice(i, 1);
        if (g.mesh.parent) g.mesh.parent.remove(g.mesh);
        this._disposeMeshTree(g.mesh);
        g.mesh = null;
      } else if (g.pos.y < -8) {
        if (g.mesh.parent) g.mesh.parent.remove(g.mesh);
        this._disposeMeshTree(g.mesh);
        g.mesh = null;
        this.grenadesLive.splice(i, 1);
      }
    }
  }

  _detonateGrenade(g) {
    const type = g.type;
    const def = g.def;
    const pos = g.pos.clone();
    if (type === 'hegrenade') {
      this._explodeHE(g, pos, def);
    } else if (type === 'flashbang') {
      this._flashbangBurst(g, pos, def);
    } else {
      const radius = def.radius || 4.2;
      const life = def.smokeDuration || 18;
      this.fx.spawnSmoke(new THREE.Vector3(pos.x, 0.05, pos.z), radius, life);
    }
  }

  _explodeHE(g, pos, def) {
    const radius = def.radius || 6.2;
    const maxDamage = def.damage || 98;
    const center = new THREE.Vector3(pos.x, Math.max(0.15, pos.y), pos.z);
    this.fx.explosion(center, { scale: 0.62 });
    const pl = this.placementFor(center);
    this.audio.explosion({ distance: pl.distance, pan: pl.pan });
    this._suppressEvaluation = true;
    for (const e of this.entities) {
      if (!e.alive) continue;
      // Friendly fire is disabled, but your own HE grenade can still hurt you.
      const selfHit = e === g.owner;
      if (e.team === g.ownerTeam && !selfHit) continue;
      const dx = e.pos.x - pos.x;
      const dz = e.pos.z - pos.z;
      const d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const chest = this.getAimPoint(e, false, new THREE.Vector3());
      const from = new THREE.Vector3(pos.x, pos.y + 0.15, pos.z);
      let mult = 1;
      if (!this.world.segmentClear(from, chest)) mult = 0.3;
      let dmg = maxDamage * Math.pow(Math.max(0, 1 - d / radius), 1.35) * mult;
      if (selfHit) dmg *= 0.6;
      if (dmg > 1) {
        this.applyDamage(e, dmg, g.owner, def, 'chest', { explosion: true });
      }
    }
    this._suppressEvaluation = false;
    if (this.phase === 'live') this._evaluateRoundState();
  }

  _flashbangBurst(g, pos, def) {
    const radius = def.radius || 11;
    const center = new THREE.Vector3(pos.x, Math.max(0.1, pos.y), pos.z);
    this.fx.bang(center);
    const maxBlind = def.maxBlind || 4.0;
    const flashCenter = new THREE.Vector3(pos.x, 0.9, pos.z);
    let humanStrength = 0;
    for (const e of this.entities) {
      if (!e.alive) continue;
      const eye = e.isHuman
        ? this.getEyePosition(new THREE.Vector3())
        : e.eyePos(new THREE.Vector3());
      const d = eye.distanceTo(flashCenter);
      if (d > radius) continue;
      if (!this.world.segmentClear(eye, flashCenter)) continue;
      let viewDir;
      if (e.isHuman) viewDir = this.getViewDirection(new THREE.Vector3());
      else viewDir = directionFromYawPitch(e.aimYaw || 0, e.aimPitch || 0, new THREE.Vector3());
      const toBurst = new THREE.Vector3().subVectors(flashCenter, eye).normalize();
      const dot = viewDir.dot(toBurst);
      const facing = clamp((dot + 0.2) / 1.2, 0, 1);
      const distFactor = Math.pow(clamp(1 - d / radius, 0, 1), 0.65);
      const strength = distFactor * (0.22 + 0.78 * facing);
      if (strength < 0.07) continue;
      if (e.isHuman) {
        humanStrength = Math.max(humanStrength, strength);
      } else {
        e.blind(clamp(strength * maxBlind * 1.35, 0.3, 5.5));
      }
    }
    if (humanStrength > 0) {
      this.ui.flashScreen(clamp(0.15 + humanStrength * 1.1, 0.15, 1));
      this.audio.flashRing({ volume: clamp(0.4 + humanStrength * 0.6, 0, 1) });
    }
  }

  // ======================================================================
  //  HUD helpers
  // ======================================================================

  _ammoDisplay() {
    const ws = this.ws;
    if (!ws) return [null, null];
    if (ws.kind === 'gun') return [ws.mag, ws.reserve];
    if (ws.kind === 'grenade') return [ws.mag, null];
    return [null, null];
  }

  _pushAmmoHud() {
    if (!this.ui || !this.ws) return;
    const [mag, res] = this._ammoDisplay();
    this.ui.setAmmo(mag, res);
    if (this._uiCache) this._uiCache.ammoKey = `${mag}|${res}|${this.ws.kind}`;
  }

  _pushWeaponHud() {
    if (!this.ui || !this.ws) return;
    const ws = this.ws;
    if (ws.kind === 'gun' && ws.scoped) {
      // Keep HUD name consistent; scope overlay handles the rest.
    }
    const slotLabel = ws.kind === 'c4' ? 'C4' : SLOT_LABELS[ws.def.slot] || '';
    this.ui.setWeapon(ws.def.name, slotLabel);
    this._pushAmmoHud();
    if (this._uiCache) this._uiCache.weaponKey = `${ws.kind}:${ws.id}`;
  }

  _buyHintText() {
    const can = this.canBuyNow();
    return can.ok ? '[B] BUY MENU' : null;
  }

  _abilityText() {
    const h = this.human;
    if (!h.alive || this.phase !== 'live') return null;
    const ws = this.ws;
    // Counter-Terrorists near a planted bomb.
    if (h.team === 'CT' && this.bombPlanted && this.bombPos) {
      const d = Math.hypot(h.pos.x - this.bombPos.x, h.pos.z - this.bombPos.z);
      if (!this.action && h.onGround && d <= DEFUSE_START_RANGE && this.bombTimeLeft >= this._defuseDuration()) {
        return `Hold [E] to defuse · ${this._defuseDuration()}s${h.kit ? ' with kit' : ''}`;
      }
    }
    if (h.team === 'T') {
      if (this.inv.c4 && this.ws) {
        const site = this.world.bombsiteAt(h.pos);
        if (site && ws.kind === 'c4') return 'Hold [E] to plant the C4';
        if (site && ws.kind !== 'c4') return 'Equip the C4 with [5], then hold [E] to plant';
        if (ws.kind === 'c4') return 'C4 equipped — carry it to bombsite A or B';
      }
      if (!this.inv.c4 && this.bombDroppedPos && h.alive) {
        const d = Math.hypot(h.pos.x - this.bombDroppedPos.x, h.pos.z - this.bombDroppedPos.z);
        if (d < 5) return 'Walk over the C4 to recover it';
      }
    }
    return null;
  }

  _objectiveText() {
    const h = this.human;
    if (!h.alive) return null;
    if (this.phase === 'roundEnd' || this.phase === 'matchEnd' || this.phase === 'menu') return null;
    const pre = this.human.team === 'T'
      ? `Squad plan: attack ${this.tsPlan.site}`
      : 'Hold bombsite A and B';
    if (this.phase === 'freeze') {
      return `Buy your gear with [B]. ${pre}.`;
    }
    if (this.bombPlanted && this.bombPos) {
      const distance = Math.hypot(h.pos.x - this.bombPos.x, h.pos.z - this.bombPos.z);
      const target = `${this.bombSite} · ${Math.round(distance)} m`;
      if (h.team === 'T') return `Protect ${target} — stop the defuse`;
      if (this.action?.type === 'defuse') {
        return this.bombTimeLeft < this.action.duration - this.action.progress
          ? 'Not enough time — release [E] and retreat'
          : 'Keep holding [E] to finish';
      }
      const duration = this._defuseDuration();
      if (this.bombTimeLeft < duration) return `Too late for a ${duration}s defuse — move away from ${this.bombSite}`;
      return distance <= DEFUSE_START_RANGE ? null : `Retake ${target} · ${duration}s to defuse`;
    }
    if (h.team === 'T') {
      if (this.inv.c4) {
        const site = this.world.bombsiteAt(h.pos);
        if (site) return `Bombsite ${site} — plant the C4 before the Counter-Terrorists retake it.`;
        return `Escort the C4 to bombsite A or B and plant it. ${pre}.`;
      }
      if (this.bombDroppedPos) return 'Recover the dropped C4 — a teammate may also grab it.';
      return 'Eliminate the Counter-Terrorists.';
    }
    return 'Defend A and B — stop the bomb from being planted.';
  }

  _spectateMessage() {
    const t = this._getSpectateTarget();
    if (!t) return 'ELIMINATED — no teammates remaining';
    return `SPECTATING — ${t.name} · click or scroll to switch`;
  }

  _updateUI() {
    if (!this.ui) return;
    if (this.phase === 'menu' || this.phase === 'matchEnd') return;
    const cache = this._uiCache;
    const h = this.human;
    const inv = this.inv;
    if (!cache || !inv) return;

    // Timer.
    let seconds = 0;
    let tphase = 'ended';
    if (this.phase === 'freeze') {
      seconds = Math.max(0, this.freezeRemaining);
      tphase = 'freeze';
    } else if (this.phase === 'live') {
      if (this.bombPlanted) {
        seconds = Math.max(0, this.bombTimeLeft);
        tphase = 'bomb';
      } else {
        seconds = Math.max(0, this.roundRemaining);
        tphase = 'live';
      }
    }
    const secInt = Math.ceil(seconds);
    if (cache.timerSec !== secInt || cache.timerPhase !== tphase) {
      cache.timerSec = secInt;
      cache.timerPhase = tphase;
      this.ui.setTimer(secInt, tphase);
    }

    // Vitals.
    const hp = Math.max(0, Math.ceil(h.health));
    if (cache.health !== hp) {
      cache.health = hp;
      this.ui.setHealth(hp);
    }
    const armor = Math.round(h.armor);
    if (cache.armor !== armor || cache.helmet !== !!h.helmet) {
      cache.armor = armor;
      cache.helmet = !!h.helmet;
      this.ui.setArmor(armor, !!h.helmet);
    }
    if (cache.money !== inv.money) {
      cache.money = inv.money;
      this.ui.setMoney(inv.money);
    }

    // Weapon + ammo.
    const ws = this.ws;
    if (ws) {
      const wkey = `${ws.kind}:${ws.id}`;
      if (cache.weaponKey !== wkey) this._pushWeaponHud();
      const [mag, res] = this._ammoDisplay();
      const akey = `${mag}|${res}|${ws.kind}`;
      if (cache.ammoKey !== akey) {
        cache.ammoKey = akey;
        this.ui.setAmmo(mag, res);
      }
    }

    // Hints / prompts.
    const buyHint = this._buyHintText();
    if (cache.buyHint !== buyHint) {
      cache.buyHint = buyHint;
      this.ui.setBuyHint(buyHint);
    }
    const ability = this._abilityText();
    if (cache.ability !== ability) {
      cache.ability = ability;
      this.ui.setAbility(ability);
    }
    const hint = this._objectiveText();
    if (cache.hint !== hint) {
      cache.hint = hint;
      this.ui.setHint(hint);
    }

    // Action progress (plant / defuse).
    if (this.action) {
      const progress = clamp(this.action.progress / this.action.duration, 0, 1);
      const label =
        this.action.type === 'plant'
          ? 'Planting C4'
          : h.kit
            ? 'Defusing bomb · kit'
            : 'Defusing bomb';
      const key = `${label}|${Math.round(progress * 100)}`;
      if (cache.actionKey !== key) {
        cache.actionKey = key;
        cache.actionActive = true;
        this.ui.setActionProgress(label, progress);
      }
    } else if (cache.actionActive) {
      cache.actionActive = false;
      cache.actionKey = null;
      this.ui.setActionProgress(null, null);
    }

    // Bomb banner.
    let bombBanner = null;
    if (this.phase === 'live') {
      if (this.bombPlanted) bombBanner = `BOMB PLANTED AT ${this.bombSite} — ${formatTime(this.bombTimeLeft)}`;
      else if (this.bombDroppedPos && this.human.team === 'T') {
        bombBanner = 'C4 DROPPED — RECOVER THE BOMB';
      }
    }
    if (cache.bombBanner !== bombBanner) {
      cache.bombBanner = bombBanner;
      this.ui.setBombBanner(bombBanner);
    }

    // Crosshair.
    let crossVisible =
      h.alive && !!ws && !ws.scoped && ws.kind !== 'c4' && this.phase !== 'roundEnd';
    let gap = 5;
    if (ws && ws.kind === 'gun') {
      const spread = this._computeSpread();
      const maxSpeed = CONFIG.runSpeed * (ws.def.speed || 1);
      const ratio = clamp(Math.hypot(h.vel.x, h.vel.z) / Math.max(0.1, maxSpeed), 0, 1.4);
      gap = clamp(3.5 + spread * 2.6 + ratio * 2.2, 3.5, 42);
    } else if (ws && ws.kind === 'knife') {
      gap = 6;
    } else if (ws && ws.kind === 'grenade') {
      gap = 8;
    }
    if (
      cache.crossVisible !== crossVisible ||
      cache.crossGap == null ||
      Math.abs(cache.crossGap - gap) > 0.2
    ) {
      cache.crossVisible = crossVisible;
      cache.crossGap = gap;
      this.ui.setCrosshair({
        visible: crossVisible,
        spread: Math.round(gap * 10) / 10,
        color: '#eaffd2',
      });
    }

    // Dead / spectating overlay message.
    if (!h.alive) {
      const msg = this._spectateMessage();
      if (cache.deathMsg !== msg) {
        cache.deathMsg = msg;
        cache.aliveFlag = false;
        this.ui.setAlive(false, msg);
      }
    } else if (cache.aliveFlag !== true) {
      cache.aliveFlag = true;
      cache.deathMsg = null;
      this.ui.setAlive(true, '');
    }
  }

  // ======================================================================
  //  Buy menu
  // ======================================================================

  canBuyNow() {
    const h = this.human;
    if (!h.alive) return { ok: false, reason: 'You are eliminated — buy next round' };
    if (this.phase === 'freeze') {
      if (this.world.inBuyZone(h.team, h.pos)) return { ok: true };
      return { ok: false, reason: 'Return to your spawn to buy' };
    }
    if (this.phase === 'live') {
      if (this.buyTimeRemaining <= 0) return { ok: false, reason: 'The buy window has closed' };
      if (!this.world.inBuyZone(h.team, h.pos)) return { ok: false, reason: 'You must be in the buy zone to buy' };
      return { ok: true };
    }
    return { ok: false, reason: '' };
  }

  _buyStatsFor(def) {
    const stats = {};
    if (def.category === 'knife') {
      stats.damage = def.stabDamage || 65;
      stats.speed = def.speed;
      return stats;
    }
    if (def.category === 'grenade') {
      if (def.damage) stats.damage = def.damage;
      if (def.radius) stats.radius = def.radius;
      return stats;
    }
    stats.damage = def.pellets > 1 ? def.damage * def.pellets : def.damage;
    stats.fireRate = Math.max(1, Math.round(60 / def.cycleTime));
    if (def.magSize > 0) stats.magSize = def.magSize;
    if (def.pellets > 1) stats.pellets = def.pellets;
    stats.armorPenetration = def.armorPenetration;
    return stats;
  }

  _buildBuyData() {
    const h = this.human;
    const team = h.team;
    const money = this.inv.money;
    const items = [];
    const ownedIds = [];
    const totalNades = this._totalGrenades();

    for (const id of WEAPON_IDS) {
      const def = WEAPONS[id];
      if (!def || id === 'knife' || id === 'c4') continue;
      if (!def.teams.includes(team)) continue;
      let owned = false;
      let available = true;
      let reason = undefined;
      if (def.slot === 1) {
        owned = !!(this.inv.primary && this.inv.primary.id === id);
      } else if (def.slot === 2) {
        owned = !!(this.inv.secondary && this.inv.secondary.id === id);
      } else if (def.slot === 4) {
        const count = this.inv.grenades[id] || 0;
        const maxCarry = def.maxCarry || 1;
        owned = count > 0;
        if (totalNades >= 4) {
          available = false;
          reason = 'Grenade slots full';
        } else if (count >= maxCarry) {
          available = false;
          reason = 'Max carried';
        }
      }
      if (owned) ownedIds.push(id);
      items.push({
        id,
        name: def.name,
        price: def.price,
        category: def.category,
        slot: def.slot,
        description: def.description,
        stats: this._buyStatsFor(def),
        available,
        owned,
        affordable: money >= def.price,
        reason,
      });
    }

    // Equipment.
    const kevlarFull = this.inv.armor >= 100;
    items.push({
      id: 'kevlar',
      name: 'Kevlar Vest',
      price: 650,
      category: 'equipment',
      slot: 'gear',
      description: 'Bullet-resistant vest. Protects the torso from incoming fire.',
      stats: { armor: 100 },
      available: true,
      owned: kevlarFull,
      affordable: money >= 650,
      reason: undefined,
    });
    if (kevlarFull) ownedIds.push('kevlar');
    const suitFull = this.inv.armor >= 100 && this.inv.helmet;
    items.push({
      id: 'assaultsuit',
      name: 'Kevlar + Helmet',
      price: 1000,
      category: 'equipment',
      slot: 'gear',
      description: 'Vest and helmet. Protects the torso and reduces lethal headshots.',
      stats: { armor: 100, helmet: 'Included' },
      available: true,
      owned: suitFull,
      affordable: money >= 1000,
      reason: undefined,
    });
    if (suitFull) ownedIds.push('assaultsuit');
    if (team === 'CT') {
      items.push({
        id: 'defusekit',
        name: 'Defuse Kit',
        price: 200,
        category: 'equipment',
        slot: 'gear',
        description: 'Cuts bomb defusal time from 10 seconds to 5 seconds.',
        stats: {},
        available: true,
        owned: !!this.inv.kit,
        affordable: money >= 200,
        reason: undefined,
      });
      if (this.inv.kit) ownedIds.push('defusekit');
    }

    return {
      team,
      money,
      items,
      owned: ownedIds,
      armor: this.inv.armor,
      helmet: this.inv.helmet,
      kit: this.inv.kit,
      slotsLeft: Math.max(0, 4 - totalNades),
      grenadeCount: totalNades,
    };
  }

  _refreshBuyMenu() {
    if (!this.buyOpen || !this.ui) return;
    this.ui.openBuy(this._buildBuyData());
  }

  openBuy() {
    if (this.buyOpen) return;
    const can = this.canBuyNow();
    if (!can.ok) {
      if (can.reason) this.ui.notify(can.reason, 'info');
      return;
    }
    this.buyOpen = true;
    this.paused = true;
    if (this.scoreboardOpen) {
      this.scoreboardOpen = false;
      this.ui.hideScoreboard();
    }
    this.ui.openBuy(this._buildBuyData());
    try {
      if (document.pointerLockElement) document.exitPointerLock();
    } catch (err) {
      /* ignore */
    }
  }

  closeBuy() {
    if (!this.buyOpen) return;
    this.buyOpen = false;
    this.ui.closeBuy();
  }

  buyItem(itemId) {
    if (!this.buyOpen) return false;
    const can = this.canBuyNow();
    if (!can.ok) {
      this.ui.notify(can.reason || 'You cannot buy right now', 'error');
      this.audio.uiDenied();
      return false;
    }
    const id = String(itemId || '');
    const team = this.human.team;
    const def = WEAPONS[id];
    const now = this.time;

    if (id === 'kevlar' || id === 'assaultsuit' || id === 'defusekit') {
      const special = EQUIPMENT_ITEMS[id];
      if (!special) return false;
      if (id === 'defusekit' && (team !== 'CT' || this.inv.kit)) {
        this.audio.uiDenied();
        return false;
      }
      if (id === 'kevlar' && this.inv.armor >= 100) {
        this.audio.uiDenied();
        return false;
      }
      if (id === 'assaultsuit' && this.inv.armor >= 100 && this.inv.helmet) {
        this.audio.uiDenied();
        return false;
      }
      if (this.inv.money < special.price) {
        this.ui.notify('Not enough money', 'error');
        this.audio.uiDenied();
        return false;
      }
      this._addMoney(-special.price);
      if (id === 'kevlar') {
        this.inv.armor = 100;
      } else if (id === 'assaultsuit') {
        this.inv.armor = 100;
        this.inv.helmet = true;
      } else {
        this.inv.kit = true;
      }
      this._syncHumanFromInv();
      this.audio.buy();
      this.ui.setMoney(this.inv.money);
      this.ui.setArmor(Math.round(this.inv.armor), this.inv.helmet);
      this._uiCache.money = undefined;
      this._uiCache.armor = undefined;
      this._refreshBuyMenu();
      return true;
    }

    if (!def || id === 'knife' || id === 'c4' || !def.teams.includes(team)) {
      this.audio.uiDenied();
      return false;
    }
    if (this.inv.money < def.price) {
      this.ui.notify('Not enough money', 'error');
      this.audio.uiDenied();
      return false;
    }
    if (def.slot === 4) {
      const count = this.inv.grenades[id] || 0;
      const maxCarry = def.maxCarry || 1;
      if (count >= maxCarry || this._totalGrenades() >= 4) {
        this.audio.uiDenied();
        return false;
      }
      this._addMoney(-def.price);
      this.inv.grenades[id] = count + 1;
      if (this.ws && this.ws.kind === 'grenade' && this.ws.id === id) {
        this.ws.mag = this.inv.grenades[id];
      }
      this.audio.buy();
      this.ui.setMoney(this.inv.money);
      this._uiCache.money = undefined;
      this._uiCache.ammoKey = null;
      this._refreshBuyMenu();
      return true;
    }
    if (def.slot === 1 || def.slot === 2) {
      const slot = def.slot;
      const ws = this.ws;
      const replacedCurrent = !!(ws && ws.kind === 'gun' && ws.slot === slot);
      if (!replacedCurrent) this._saveCurrentWeapon();
      if (ws && ws.scoped) this._setScopeLevel(0, true);
      this._clearPendingSwitch();
      this.prevSelection = ws && !replacedCurrent
        ? { kind: ws.kind, id: ws.id, slot: ws.slot }
        : { kind: 'knife', id: 'knife', slot: 3 };
      if (slot === 1) this.inv.primary = this._makeGunSlot(id);
      else this.inv.secondary = this._makeGunSlot(id);
      this._addMoney(-def.price);
      this._syncHumanFromInv();
      this._equipSelection('gun', id, slot, { silent: false });
      this.audio.buy();
      this.ui.setMoney(this.inv.money);
      this._uiCache.money = undefined;
      this._uiCache.weaponKey = null;
      this._uiCache.ammoKey = null;
      this._refreshBuyMenu();
      this._refreshViewModelVisibility();
      void now;
      return true;
    }
    this.audio.uiDenied();
    return false;
  }

  // ======================================================================
  //  Radar / tactical map
  // ======================================================================

  _initRadar() {
    if (this._radarCtx) return true;
    const canvas = document.getElementById('radar-canvas');
    if (!canvas) return false;
    const ctx = canvas.getContext('2d');
    if (!ctx) return false;
    const res = 4;
    const base = document.createElement('canvas');
    base.width = this.world.width * res;
    base.height = this.world.height * res;
    const bctx = base.getContext('2d');
    bctx.clearRect(0, 0, base.width, base.height);

    // Floor cells.
    for (const key of this.world.floorSet) {
      const comma = key.indexOf(',');
      const ix = parseInt(key.slice(0, comma), 10);
      const iz = parseInt(key.slice(comma + 1), 10);
      if (!Number.isFinite(ix) || !Number.isFinite(iz)) continue;
      const px = (ix - this.world.minX) * res;
      const py = (iz - this.world.minZ) * res;
      // Slight deterministic variation makes the layout easier to read.
      const shade = ((ix * 7 + iz * 13) & 3) * 0.018;
      bctx.fillStyle = `rgba(${Math.round(196 + shade * 255)},${Math.round(169 + shade * 255)},${Math.round(116 + shade * 255)},0.62)`;
      bctx.fillRect(px, py, res + 0.5, res + 0.5);
    }
    // Bombsite zones.
    for (const site of ['A', 'B']) {
      const z = this.world.bombsites[site];
      if (!z) continue;
      bctx.fillStyle = site === 'A' ? 'rgba(255,122,72,0.34)' : 'rgba(92,170,224,0.32)';
      const x0 = (z.minX - this.world.minX + 0.5) * res;
      const y0 = (z.minZ - this.world.minZ + 0.5) * res;
      bctx.fillRect(x0, y0, (z.maxX - z.minX) * res, (z.maxZ - z.minZ) * res);
      bctx.strokeStyle = site === 'A' ? 'rgba(255,145,95,0.55)' : 'rgba(120,190,240,0.5)';
      bctx.lineWidth = 1;
      bctx.strokeRect(x0 + 0.5, y0 + 0.5, (z.maxX - z.minX) * res - 1, (z.maxZ - z.minZ) * res - 1);
    }
    // Walkable-cell boundaries (thin outlines) for better legibility.
    bctx.strokeStyle = 'rgba(36, 31, 24, 0.28)';
    bctx.lineWidth = 1;
    for (const key of this.world.floorSet) {
      const comma = key.indexOf(',');
      const ix = parseInt(key.slice(0, comma), 10);
      const iz = parseInt(key.slice(comma + 1), 10);
      if (!Number.isFinite(ix) || !Number.isFinite(iz)) continue;
      const px = (ix - this.world.minX) * res;
      const py = (iz - this.world.minZ) * res;
      // Outline only edges that touch non-floor (avoids a busy grid everywhere).
      const edges = [
        [-1, 0, px, py, px + res, py],
        [1, 0, px, py + res, px + res, py + res],
        [0, -1, px, py, px, py + res],
        [0, 1, px + res, py, px + res, py + res],
      ];
      for (const [dx, dz, x1, y1, x2, y2] of edges) {
        if (!this.world.floorSet.has(`${ix + dx},${iz + dz}`)) {
          bctx.beginPath();
          bctx.moveTo(x1, y1);
          bctx.lineTo(x2, y2);
          bctx.stroke();
        }
      }
    }

    this._radarCtx = ctx;
    this._radarCanvas = canvas;
    this._radarRes = res;
    this._radarMapCanvas = base;
    this._radarOriginX = this.world.minX - 0.5;
    this._radarOriginZ = this.world.minZ - 0.5;
    this._radarWorldW = this.world.width;
    this._radarWorldH = this.world.height;
    this._radarIntelNext = 0;
    return true;
  }

  _updateRadarIntel(now) {
    if (now < (this._radarIntelNext || 0)) return;
    this._radarIntelNext = now + 0.2;
    const h = this.human;
    const team = h.team;
    const center = h.alive ? h : this._getSpectateTarget() || h;
    const watchers = [];
    if (h.alive) watchers.push(this.getEyePosition(new THREE.Vector3()));
    for (const b of this.bots) {
      if (!b.alive || b.team !== team) continue;
      watchers.push(b.eyePos(new THREE.Vector3()));
    }
    for (const b of this.bots) {
      if (!b.alive || b.team === team) continue;
      let spotted = false;
      const chest = this.getAimPoint(b, false, new THREE.Vector3());
      for (const eye of watchers) {
        if (eye.distanceTo(chest) > 58) continue;
        if (this.hasLOS(eye, chest)) {
          spotted = true;
          break;
        }
      }
      if (!spotted) {
        // Firing or being hit reveals a position for a short moment.
        const near = Math.hypot(b.pos.x - center.pos.x, b.pos.z - center.pos.z) < 46;
        if (near && (now - (b.lastFireAt || -99) < 1.35 || now - (b.lastHurtAt || -99) < 1.1)) {
          spotted = true;
        }
      }
      if (spotted) b.radarUntil = now + 1.15;
    }
  }

  _drawRadar() {
    if (!this._initRadar()) return;
    const ctx = this._radarCtx;
    const canvas = this._radarCanvas;
    const w = canvas.width;
    const hgt = canvas.height;
    const now = this.time;
    const cx = w / 2;
    const cy = hgt / 2;
    const R = Math.min(w, hgt) * 0.47;
    const scale = 3.0;
    const human = this.human;
    const spectate = !human.alive ? this._getSpectateTarget() : null;
    const centerEntity = human.alive ? human : spectate || human;
    const centerBot = spectate || null;
    const yaw = human.alive
      ? human.yaw + this.recoil.yaw
      : spectate
        ? spectate.aimYaw || spectate.yaw || 0
        : this.deathCamYaw;
    const team = human.team;
    const cosY = Math.cos(yaw);
    const sinY = Math.sin(yaw);
    const px = centerEntity.pos.x;
    const pz = centerEntity.pos.z;
    const plot = (wx, wz) => {
      const dx = wx - px;
      const dz = wz - pz;
      return {
        x: cx + (dx * cosY - dz * sinY) * scale,
        y: cy + (dx * sinY + dz * cosY) * scale,
      };
    };
    const plotClamped = (wx, wz, pad = 8) => {
      const p = plot(wx, wz);
      const dx = p.x - cx;
      const dy = p.y - cy;
      const len = Math.hypot(dx, dy);
      const max = R - pad;
      if (len > max) {
        return { x: cx + (dx / len) * max, y: cy + (dy / len) * max, off: true };
      }
      return { ...p, off: false };
    };

    this._updateRadarIntel(now);

    ctx.clearRect(0, 0, w, hgt);
    ctx.save();
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.clip();

    // Background.
    const bg = ctx.createRadialGradient(cx, cy, 6, cx, cy, R);
    bg.addColorStop(0, '#1b2224');
    bg.addColorStop(0.65, '#11171a');
    bg.addColorStop(1, '#080c0e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, hgt);

    // Map, rotated so the player's facing is up.
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(yaw);
    const mapX = (this._radarOriginX - px) * scale;
    const mapY = (this._radarOriginZ - pz) * scale;
    ctx.globalAlpha = 0.95;
    ctx.drawImage(
      this._radarMapCanvas,
      mapX,
      mapY,
      this._radarWorldW * scale,
      this._radarWorldH * scale,
    );
    ctx.restore();

    // Smoke volumes.
    for (const sm of this.fx.smokes || []) {
      const grow = clamp(sm.age / sm.grow, 0, 1);
      const rad = sm.radius * (0.45 + 0.55 * grow) * scale;
      const p = plot(sm.pos.x, sm.pos.z);
      const fade = clamp((sm.life - sm.age) / 2.5, 0, 1);
      ctx.beginPath();
      ctx.arc(p.x, p.y, rad, 0, TAU);
      ctx.fillStyle = `rgba(176,176,168,${0.2 * fade})`;
      ctx.fill();
    }

    // Bombsite labels (upright and readable).
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (const site of ['A', 'B']) {
      const z = this.world.bombsites[site];
      if (!z) continue;
      const p = plot(z.center.x, z.center.z);
      const d = Math.hypot(p.x - cx, p.y - cy);
      if (d > R - 10) continue;
      ctx.font = '800 11px "Arial Narrow", Arial, sans-serif';
      ctx.lineWidth = 2.4;
      ctx.strokeStyle = 'rgba(8,10,10,0.85)';
      ctx.strokeText(site, p.x, p.y);
      ctx.fillStyle = site === 'A' ? '#ffb085' : '#a6d3f5';
      ctx.fillText(site, p.x, p.y);
    }

    // Teammates.
    for (const b of this.bots) {
      if (!b.alive || b.team !== team) continue;
      if (b === centerBot) continue;
      const p = plotClamped(b.pos.x, b.pos.z, 8);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.1, 0, TAU);
      ctx.fillStyle = '#6fb9e8';
      ctx.fill();
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(7,12,16,0.85)';
      ctx.stroke();
      if (b.hasBomb) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 5.4, 0, TAU);
        ctx.strokeStyle = '#ffb15c';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
    }

    // Spotted enemies.
    for (const b of this.bots) {
      if (!b.alive || b.team === team) continue;
      if (!(b.radarUntil > now)) continue;
      const p = plotClamped(b.pos.x, b.pos.z, 7);
      ctx.beginPath();
      ctx.arc(p.x, p.y, 3.3, 0, TAU);
      ctx.fillStyle = '#ff6952';
      ctx.fill();
      ctx.lineWidth = 1.3;
      ctx.strokeStyle = 'rgba(26,7,4,0.9)';
      ctx.stroke();
      // Tiny facing notch (screen-space, fixed 6 px).
      const fx = -Math.sin(b.aimYaw || 0);
      const fz = -Math.cos(b.aimYaw || 0);
      const localX = (fx * cosY - fz * sinY) * 6.2;
      const localY = (fx * sinY + fz * cosY) * 6.2;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(p.x + localX, p.y + localY);
      ctx.strokeStyle = '#ffb0a0';
      ctx.lineWidth = 1.2;
      ctx.stroke();
    }

    // Bomb / C4 marker.
    if (this.bombPlanted && this.bombPos) {
      const p = plotClamped(this.bombPos.x, this.bombPos.z, 8);
      const pulse = 0.65 + 0.35 * Math.sin(now * 7);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = `rgba(255,116,72,${0.6 + 0.4 * pulse})`;
      ctx.fillRect(-4, -4, 8, 8);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(24,8,4,0.9)';
      ctx.strokeRect(-4, -4, 8, 8);
      ctx.restore();
      if (!p.off) {
        ctx.beginPath();
        ctx.arc(p.x, p.y, 6 + pulse * 3, 0, TAU);
        ctx.strokeStyle = `rgba(255,130,85,${0.32 + 0.28 * pulse})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }
    } else if (this.bombDroppedPos) {
      const p = plotClamped(this.bombDroppedPos.x, this.bombDroppedPos.z, 8);
      ctx.save();
      ctx.translate(p.x, p.y);
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = '#ffb15c';
      ctx.fillRect(-3.5, -3.5, 7, 7);
      ctx.strokeStyle = 'rgba(24,14,4,0.9)';
      ctx.lineWidth = 1.2;
      ctx.strokeRect(-3.5, -3.5, 7, 7);
      ctx.restore();
      if (this.human.team === 'T') {
        ctx.font = '700 8px "Arial Narrow", Arial, sans-serif';
        ctx.fillStyle = '#ffcf95';
        ctx.fillText('C4', p.x, p.y - 9);
      }
    }

    // Center arrow (you, or the teammate you are spectating).
    ctx.save();
    ctx.translate(cx, cy);
    ctx.beginPath();
    ctx.moveTo(0, -7.5);
    ctx.lineTo(5.4, 6.2);
    ctx.lineTo(0, 3.6);
    ctx.lineTo(-5.4, 6.2);
    ctx.closePath();
    ctx.fillStyle = human.alive ? '#f4eedf' : '#b9dcf5';
    ctx.fill();
    ctx.lineWidth = 1.3;
    ctx.strokeStyle = 'rgba(6,10,12,0.9)';
    ctx.stroke();
    const centerHasBomb = centerEntity.hasBomb;
    if (centerHasBomb) {
      ctx.beginPath();
      ctx.arc(0, 0, 10.5, 0, TAU);
      ctx.strokeStyle = '#ffb15c';
      ctx.lineWidth = 1.7;
      ctx.stroke();
    }
    ctx.restore();

    ctx.restore(); // clip

    // Rim + north indicator.
    ctx.beginPath();
    ctx.arc(cx, cy, R, 0, TAU);
    ctx.strokeStyle = 'rgba(217,179,108,0.5)';
    ctx.lineWidth = 1.4;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx, cy, R - 1.8, 0, TAU);
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.lineWidth = 2.2;
    ctx.stroke();
    // Four small ticks.
    for (let i = 0; i < 4; i++) {
      const a = i * (Math.PI / 2) - Math.PI / 2;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (R - 5), cy + Math.sin(a) * (R - 5));
      ctx.lineTo(cx + Math.cos(a) * (R - 1), cy + Math.sin(a) * (R - 1));
      ctx.strokeStyle = 'rgba(217,179,108,0.5)';
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    const nx = cx + Math.sin(yaw) * (R - 13);
    const ny = cy - Math.cos(yaw) * (R - 13);
    ctx.font = '800 9px "Arial Narrow", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(8,10,10,0.85)';
    ctx.fillText('N', nx + 0.8, ny + 0.8);
    ctx.fillStyle = '#e8c88e';
    ctx.fillText('N', nx, ny);
  }

  // ======================================================================
  //  Camera, listener and positional audio helpers
  // ======================================================================

  _updateCamera(dt) {
    if (this.phase === 'menu' || this.phase === 'matchEnd') return;
    const cam = this.camera;
    const h = this.human;
    if (h.alive) {
      const ws = this.ws;
      const maxSpeed = CONFIG.runSpeed * (ws?.def?.speed || 1);
      const ratio = clamp(Math.hypot(h.vel.x, h.vel.z) / Math.max(0.1, maxSpeed), 0, 1);
      let bob = 0;
      if (h.onGround) {
        bob = Math.sin(h.bobPhase * 2) * 0.022 * ratio;
        if (ws && ws.scoped) bob *= 0.25;
      }
      cam.position.set(h.pos.x, h.pos.y + h.eyeHeightCurrent + bob, h.pos.z);
      const yaw = h.yaw + this.recoil.yaw;
      const pitch = clamp(h.pitch + this.recoil.pitch, -1.5, 1.5);
      cam.rotation.set(pitch, yaw, 0, 'YXZ');
      return;
    }
    const target = this._getSpectateTarget();
    if (target) {
      const eye = target.eyePos(new THREE.Vector3());
      cam.position.copy(eye);
      cam.rotation.set(
        clamp(target.aimPitch || 0, -1.15, 1.15),
        target.aimYaw || target.yaw || 0,
        0,
        'YXZ',
      );
    } else {
      cam.position.set(h.pos.x, h.pos.y + 0.8, h.pos.z);
      cam.rotation.set(
        clamp(this.deathCamPitch, -1.35, 1.35),
        this.deathCamYaw,
        0,
        'YXZ',
      );
    }
    if (this.camera.fov !== this.baseFov) {
      this.camera.fov = this.baseFov;
      this.camera.updateProjectionMatrix();
    }
    void dt;
  }

  getListenerEye() {
    if (this.phase === 'menu' || this.phase === 'matchEnd') return this.camera.position;
    if (this.human.alive) return this.getEyePosition(new THREE.Vector3());
    const t = this._getSpectateTarget();
    if (t) return t.eyePos(new THREE.Vector3());
    return this.camera.position;
  }

  getListenerYaw() {
    if (this.human.alive) return this.human.yaw + this.recoil.yaw;
    const t = this._getSpectateTarget();
    if (t) return t.aimYaw || t.yaw || 0;
    return this.deathCamYaw;
  }

  placementFor(pos) {
    const eye = this.getListenerEye();
    const yaw = this.getListenerYaw();
    const dx = pos.x - eye.x;
    const dy = pos.y - eye.y;
    const dz = pos.z - eye.z;
    const distance = Math.hypot(dx, dy, dz);
    const rightX = Math.cos(yaw);
    const rightZ = -Math.sin(yaw);
    const horiz = Math.hypot(dx, dz);
    let pan = 0;
    if (horiz > 0.15) pan = clamp((dx * rightX + dz * rightZ) / Math.max(horiz, 0.8), -1, 1);
    return { distance, pan, volume: 1 };
  }

  emitBotFootstep(bot) {
    if (this.phase !== 'live' || !bot || !bot.alive) return;
    const pl = this.placementFor(bot.pos);
    if (pl.distance > 32) return;
    this.audio.footstep({
      surface: 'sand',
      volume: 0.5,
      pan: pl.pan,
      distance: pl.distance,
      isLocal: false,
    });
  }
}
