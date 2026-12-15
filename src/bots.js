import * as THREE from 'three';
import { CONFIG, DIFFICULTIES } from './config.js';
import { WEAPONS } from './weapons.js';
import { buildWorldWeapon } from './viewmodel.js';
import {
  clamp,
  rand,
  randInt,
  angleDelta,
  moveAngleTowards,
  gaussian,
  yawForDirection,
  directionFromYawPitch,
  wrapAngle,
} from './utils.js';

const DEG2RAD = Math.PI / 180;
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();

// ---------------------------------------------------------------------------
// Shared low-poly character assets (geometry + materials are reused by every bot)
// ---------------------------------------------------------------------------
let SHARED = null;

function getSharedAssets() {
  if (SHARED) return SHARED;
  const geo = {
    leg: new THREE.BoxGeometry(0.17, 0.82, 0.2),
    boot: new THREE.BoxGeometry(0.19, 0.13, 0.32),
    pelvis: new THREE.BoxGeometry(0.36, 0.2, 0.25),
    torso: new THREE.BoxGeometry(0.46, 0.62, 0.26),
    vest: new THREE.BoxGeometry(0.5, 0.48, 0.31),
    pouch: new THREE.BoxGeometry(0.14, 0.14, 0.08),
    shoulder: new THREE.BoxGeometry(0.3, 0.14, 0.28),
    helmet: new THREE.SphereGeometry(0.172, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.56),
    helmetRim: new THREE.CylinderGeometry(0.175, 0.175, 0.035, 14),
    head: new THREE.SphereGeometry(0.15, 14, 10),
    eyeStrip: new THREE.BoxGeometry(0.21, 0.045, 0.04),
    arm: new THREE.BoxGeometry(0.12, 0.5, 0.14),
    glove: new THREE.BoxGeometry(0.13, 0.14, 0.16),
    shoulderPad: new THREE.BoxGeometry(0.18, 0.12, 0.22),
    strap: new THREE.BoxGeometry(0.06, 0.62, 0.32),
    legPocket: new THREE.BoxGeometry(0.18, 0.2, 0.06),
    kneePad: new THREE.BoxGeometry(0.19, 0.17, 0.22),
    antenna: new THREE.CylinderGeometry(0.012, 0.012, 0.26, 6),
    neck: new THREE.CylinderGeometry(0.065, 0.075, 0.1, 8),
  };

  const teamMat = {
    T: {
      shirt: new THREE.MeshStandardMaterial({ color: 0x6e6440, roughness: 0.92 }),
      pants: new THREE.MeshStandardMaterial({ color: 0xa89468, roughness: 0.95 }),
      vest: new THREE.MeshStandardMaterial({ color: 0x46412e, roughness: 0.88 }),
      accent: new THREE.MeshStandardMaterial({ color: 0x8c7a4e, roughness: 0.9 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x2b271d, roughness: 0.9 }),
      head: new THREE.MeshStandardMaterial({ color: 0x1c1d1c, roughness: 0.95 }),
      skin: new THREE.MeshStandardMaterial({ color: 0x8f6f50, roughness: 0.9 }),
      boots: new THREE.MeshStandardMaterial({ color: 0x2d261c, roughness: 0.95 }),
      glove: new THREE.MeshStandardMaterial({ color: 0x1d1b17, roughness: 0.9 }),
      gunMetal: new THREE.MeshStandardMaterial({ color: 0x26282a, roughness: 0.55, metalness: 0.55 }),
    },
    CT: {
      shirt: new THREE.MeshStandardMaterial({ color: 0x263441, roughness: 0.9 }),
      pants: new THREE.MeshStandardMaterial({ color: 0x232d36, roughness: 0.95 }),
      vest: new THREE.MeshStandardMaterial({ color: 0x17222c, roughness: 0.82 }),
      accent: new THREE.MeshStandardMaterial({ color: 0x41586b, roughness: 0.85 }),
      dark: new THREE.MeshStandardMaterial({ color: 0x0e151c, roughness: 0.85 }),
      head: new THREE.MeshStandardMaterial({ color: 0x1a1f25, roughness: 0.95 }),
      skin: new THREE.MeshStandardMaterial({ color: 0x9a7858, roughness: 0.9 }),
      boots: new THREE.MeshStandardMaterial({ color: 0x11161a, roughness: 0.9 }),
      glove: new THREE.MeshStandardMaterial({ color: 0x151b21, roughness: 0.9 }),
      gunMetal: new THREE.MeshStandardMaterial({ color: 0x1f2429, roughness: 0.5, metalness: 0.6 }),
      helmet: new THREE.MeshStandardMaterial({ color: 0x2b343d, roughness: 0.7 }),
      visor: new THREE.MeshStandardMaterial({ color: 0x0c1116, roughness: 0.25, metalness: 0.45 }),
    },
  };

  SHARED = { geo, teamMat };
  return SHARED;
}

function addMesh(parent, geometry, material, x = 0, y = 0, z = 0, opts = {}) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  if (opts.rotX) mesh.rotation.x = opts.rotX;
  if (opts.rotY) mesh.rotation.y = opts.rotY;
  if (opts.rotZ) mesh.rotation.z = opts.rotZ;
  if (opts.scale) mesh.scale.setScalar(opts.scale);
  mesh.castShadow = opts.castShadow !== false;
  mesh.receiveShadow = false;
  parent.add(mesh);
  return mesh;
}

export class Bot {
  constructor(game, opts) {
    this.game = game;
    this.id = opts.id;
    this.name = opts.name;
    this.team = opts.team;
    this.isHuman = false;
    this.slot = opts.index ?? 0;
    this.difficulty = opts.difficulty || 'normal';
    this.profile = DIFFICULTIES[this.difficulty] || DIFFICULTIES.normal;

    this.alive = false;
    this.health = 100;
    this.armor = 0;
    this.helmet = false;
    this.kit = false;
    this.pos = new THREE.Vector3();
    this.vel = new THREE.Vector3();
    this.yaw = 0;
    this.pitch = 0;
    this.aimYaw = 0;
    this.aimPitch = 0;
    this.kills = 0;
    this.deaths = 0;
    this.money = CONFIG.startMoney;

    this.hasBomb = false;
    this.hasKit = false;
    this.roleSite = 'A';
    this.roleMode = 'defend';
    this.spawnPoint = { x: 0, z: 0, yaw: 0 };

    this.weaponId = 'glock18';
    this.weaponDef = WEAPONS.glock18;
    this.mag = 20;
    this.reserve = 120;
    this.reloadUntil = 0;
    this.nextShotAt = 0;
    this.burstPauseUntil = 0;
    this.shotsLeftInBurst = 0;
    this.lastFireAt = -99;

    this.target = null;
    this.targetId = null;
    this.lastSeenTime = -99;
    this.targetAcquiredAt = 0;
    this.headAim = false;
    this.aimErrYaw = 0;
    this.aimErrPitch = 0;
    this.aimErrNext = 0;

    this.phaseAngle = Math.random() * Math.PI * 2;
    this.blindUntil = 0;
    this.lastHurtAt = -99;

    this.path = [];
    this.pathIndex = 0;
    this.goal = null;
    this.goalKind = null;
    this.goalSite = null;
    this.goalPos = null;
    this.goalChangeAt = 0;
    this.arrived = true;
    this.nextPathAt = 0;
    this.nextThink = 0;
    this.repathPending = false;
    this.moveDir = new THREE.Vector3();
    this.moving = false;
    this.stepTimer = 0;
    this.walkPhase = Math.random() * 6;
    this.action = 'none';
    this.plantProgress = 0;
    this.defuseProgress = 0;
    this.planting = false;
    this.defusing = false;

    this.idleBaseYaw = 0;
    this.idlePhase = Math.random() * Math.PI * 2;
    this.idleTimer = 0;

    this.strafeDir = 0;
    this.strafeUntil = 0;
    this.nextStrafeAt = 0;

    this.deathT = 0;
    this.deathDir = 1;
    this.deadSince = 0;

    this.mesh = this._buildMesh();
    this.game.scene.add(this.mesh);
    this.mesh.visible = false;

    this._onRoundReset();
  }

  // ------------------------------------------------------------------ model
  _buildMesh() {
    const { geo, teamMat } = getSharedAssets();
    const mat = teamMat[this.team] || teamMat.T;
    const root = new THREE.Group();
    root.rotation.order = 'YXZ';

    // Legs (pivot at the hip so the mesh hangs down).
    const legL = new THREE.Group();
    legL.position.set(-0.115, 0.92, 0);
    addMesh(legL, geo.leg, mat.pants, 0, -0.41, 0);
    addMesh(legL, geo.boot, mat.boots, 0, -0.83, -0.06);
    if (this.team === 'T') {
      addMesh(legL, geo.legPocket, mat.accent, 0, -0.28, -0.02);
    } else {
      addMesh(legL, geo.kneePad, mat.dark, 0, -0.43, -0.035);
    }
    root.add(legL);

    const legR = new THREE.Group();
    legR.position.set(0.115, 0.92, 0);
    addMesh(legR, geo.leg, mat.pants, 0, -0.41, 0);
    addMesh(legR, geo.boot, mat.boots, 0, -0.83, -0.06);
    if (this.team === 'T') {
      addMesh(legR, geo.legPocket, mat.accent, 0, -0.28, -0.02);
    } else {
      addMesh(legR, geo.kneePad, mat.dark, 0, -0.43, -0.035);
    }
    root.add(legR);

    addMesh(root, geo.pelvis, mat.pants, 0, 0.95, 0);

    // Torso + vest.
    addMesh(root, geo.torso, mat.shirt, 0, 1.23, 0);
    addMesh(root, geo.vest, mat.vest, 0, 1.25, 0);
    addMesh(root, geo.shoulder, mat.vest, 0, 1.44, 0);
    if (this.team === 'T') {
      addMesh(root, geo.pouch, mat.accent, -0.14, 1.16, -0.19);
      addMesh(root, geo.pouch, mat.accent, 0.14, 1.16, -0.19);
      addMesh(root, geo.strap, mat.dark, 0.04, 1.27, 0.01, { rotZ: 0.55 });
    } else {
      addMesh(root, geo.pouch, mat.accent, -0.13, 1.15, -0.19);
      addMesh(root, geo.pouch, mat.dark, 0.13, 1.15, -0.19);
      addMesh(root, geo.pouch, mat.dark, 0.13, 1.3, -0.19);
      addMesh(root, geo.antenna, mat.dark, -0.19, 1.56, 0.06);
      addMesh(root, geo.shoulderPad, mat.vest, -0.29, 1.47, 0);
      addMesh(root, geo.shoulderPad, mat.vest, 0.29, 1.47, 0);
    }

    // Neck + head.
    addMesh(root, geo.neck, mat.skin, 0, 1.56, 0);
    const head = new THREE.Group();
    head.position.set(0, 1.69, 0);
    addMesh(head, geo.head, mat.head, 0, 0, 0);
    addMesh(head, geo.eyeStrip, mat.skin, 0, 0.03, -0.13);
    if (this.team === 'CT') {
      addMesh(head, geo.helmet, mat.helmet, 0, 0.035, 0);
      addMesh(head, geo.helmetRim, mat.helmet, 0, 0.03, 0);
      addMesh(head, geo.eyeStrip, mat.visor, 0, 0.02, -0.135);
    } else {
      addMesh(head, geo.eyeStrip, mat.dark, 0, 0.02, -0.142);
    }
    root.add(head);

    // Arms (pivots at shoulders, pointing forward to hold the weapon).
    const armL = new THREE.Group();
    armL.position.set(-0.29, 1.44, 0);
    armL.rotation.set(1.15, 0, 0.55);
    addMesh(armL, geo.arm, mat.shirt, 0, -0.25, 0);
    addMesh(armL, geo.glove, mat.glove, 0, -0.53, 0);
    root.add(armL);

    const armR = new THREE.Group();
    armR.position.set(0.29, 1.44, 0);
    armR.rotation.set(1.3, 0, -0.28);
    addMesh(armR, geo.arm, mat.shirt, 0, -0.25, 0);
    addMesh(armR, geo.glove, mat.glove, 0, -0.53, 0);
    root.add(armR);

    const gunHolder = new THREE.Group();
    gunHolder.position.set(0.17, 1.28, -0.42);
    root.add(gunHolder);

    this.parts = { root, legL, legR, armL, armR, head, gunHolder };
    return root;
  }

  _onRoundReset() {
    this.path = [];
    this.pathIndex = 0;
    this.goal = null;
    this.goalKind = null;
    this.goalSite = null;
    this.goalPos = null;
    this.arrived = true;
    this.target = null;
    this.targetId = null;
    this.lastSeenTime = -99;
    this.targetAcquiredAt = 0;
    this.aimErrYaw = 0;
    this.aimErrPitch = 0;
    this.nextThink = 0;
    this.nextPathAt = 0;
    this.reloadUntil = 0;
    this.nextShotAt = 0;
    this.burstPauseUntil = 0;
    this.shotsLeftInBurst = 0;
    this.blindUntil = 0;
    this.action = 'none';
    this.plantProgress = 0;
    this.defuseProgress = 0;
    this.planting = false;
    this.defusing = false;
    this.strafeDir = 0;
    this.strafeUntil = 0;
    this.nextStrafeAt = 0;
    this.lastHurtAt = -99;
    this.deathT = 0;
    this.moving = false;
    this.stepTimer = 0;
    this.idleTimer = 0;
  }

  setWeapon(weaponId) {
    const def = WEAPONS[weaponId] || WEAPONS.glock18;
    this.weaponId = def.id;
    this.weaponDef = def;
    this.mag = def.magSize;
    this.reserve = Math.max(def.reserveAmmo, 60);
    this.reloadUntil = 0;
    this.nextShotAt = 0;
    this.burstPauseUntil = 0;
    this.shotsLeftInBurst = 0;
    const holder = this.parts.gunHolder;
    while (holder.children.length > 0) holder.remove(holder.children[0]);
    try {
      const gun = buildWorldWeapon(def.id);
      if (gun) holder.add(gun);
    } catch (err) {
      console.warn('Bot weapon model failed', def.id, err);
    }
  }

  equipLoadout(loadout) {
    this.armor = loadout.armor || 0;
    this.helmet = !!loadout.helmet;
    this.kit = !!loadout.kit;
    this.hasKit = this.kit;
    this.setWeapon(loadout.weapon || (this.team === 'T' ? 'glock18' : 'usp'));
    this._onRoundReset();
  }

  /** Called by Game at the beginning of every round. */
  spawn(spawnPoint, loadout) {
    const sp = spawnPoint || { x: 0, z: 0, yaw: this.team === 'T' ? 0 : Math.PI };
    this.spawnPoint = { x: sp.x, z: sp.z, yaw: sp.yaw };
    this.alive = true;
    this.health = 100;
    this.pos.set(sp.x, 0, sp.z);
    this.vel.set(0, 0, 0);
    this.yaw = sp.yaw;
    this.aimYaw = sp.yaw;
    this.aimPitch = 0;
    this.pitch = 0;
    this.hasBomb = false;
    this.deathT = 0;
    this.deadSince = 0;
    this.equipLoadout(loadout);
    this.idleBaseYaw = sp.yaw;
    this.idlePhase = Math.random() * Math.PI * 2;
    this.parts.root.visible = true;
    this.parts.root.position.set(sp.x, 0, sp.z);
    this.parts.root.rotation.set(0, sp.yaw, 0, 'YXZ');
    this.parts.legL.rotation.set(0, 0, 0);
    this.parts.legR.rotation.set(0, 0, 0);
    this.syncMesh();
  }

  setRole(site, mode = 'defend') {
    if (site === 'A' || site === 'B') this.roleSite = site;
    this.roleMode = mode;
    // Force a new path next think.
    this.goalKind = null;
    this.nextPathAt = 0;
  }

  eyePos(out = new THREE.Vector3()) {
    return out.set(this.pos.x, this.pos.y + CONFIG.botEyeHeight, this.pos.z);
  }

  isReloading() {
    return this.game.time < this.reloadUntil;
  }

  // ------------------------------------------------------------------ damage/AI events
  onDamaged(attacker) {
    const now = this.game.time;
    this.lastHurtAt = now;
    if (!attacker || !attacker.alive || attacker.team === this.team) return;
    if (now < this.blindUntil) return;
    if (!this.target || this.target === attacker || !this.target.alive) {
      const hadTarget = this.targetId === attacker.id && now - this.lastSeenTime < 1.4;
      this.target = attacker;
      this.targetId = attacker.id;
      this.lastSeenTime = now;
      if (!hadTarget) {
        this.targetAcquiredAt = now + this.profile.reaction * 0.55;
        this.headAim = Math.random() < this.profile.headshotChance;
        this.aimErrYaw = gaussian() * this.profile.aimError;
        this.aimErrPitch = gaussian() * this.profile.aimError * 0.4;
        this.aimErrNext = now + rand(0.6, 1.3);
      }
    }
  }

  blind(seconds) {
    this.blindUntil = Math.max(this.blindUntil, this.game.time + seconds);
    this.target = null;
    this.targetId = null;
    this.planting = false;
    this.defusing = false;
  }

  /** Called by Game when health reaches zero. */
  die(attacker) {
    this.alive = false;
    this.deaths++;
    this.deadSince = this.game.time;
    this.deathT = 0;
    this.target = null;
    this.targetId = null;
    this.planting = false;
    this.defusing = false;
    this.action = 'none';
    // Which way to topple: away from the attacker if we can tell.
    if (attacker && attacker !== this) {
      const dx = this.pos.x - attacker.pos.x;
      const dz = this.pos.z - attacker.pos.z;
      const yaw = this.aimYaw;
      const fwdX = -Math.sin(yaw);
      const fwdZ = -Math.cos(yaw);
      this.deathDir = dx * fwdX + dz * fwdZ >= 0 ? 1 : -1;
    } else {
      this.deathDir = Math.random() < 0.5 ? 1 : -1;
    }
    this.hasBomb = false;
  }

  remove() {
    if (this.mesh.parent) this.mesh.parent.remove(this.mesh);
  }

  // ------------------------------------------------------------------ decision making
  think(now) {
    if (!this.alive) return;
    const game = this.game;
    if (game.phase !== 'live') {
      this.target = null;
      this.targetId = null;
      return;
    }
    if (now < this.blindUntil) {
      this.target = null;
      this.targetId = null;
      return;
    }

    const eye = this.eyePos(_v1);
    const target = this._findTarget(eye, now);
    if (target) {
      const isNewTarget = this.targetId !== target.id || now - this.lastSeenTime > 1.4;
      if (isNewTarget) {
        this.targetAcquiredAt = now + this.profile.reaction * rand(0.7, 1.25);
        this.headAim = Math.random() < this.profile.headshotChance;
        this.aimErrYaw = gaussian() * this.profile.aimError;
        this.aimErrPitch = gaussian() * this.profile.aimError * 0.4;
        this.aimErrNext = now + rand(0.55, 1.25);
      } else if (now >= this.aimErrNext) {
        // Human-like wobble: drift the aim error a little.
        this.aimErrYaw = gaussian() * this.profile.aimError * 0.8;
        this.aimErrPitch = gaussian() * this.profile.aimError * 0.35;
        this.aimErrNext = now + rand(0.55, 1.25);
      }
      this.target = target;
      this.targetId = target.id;
      this.lastSeenTime = now;
    } else {
      if (this.target) {
        // Just lost target: start scanning from where we were looking.
        this.idleBaseYaw = this.aimYaw;
        this.idlePhase = Math.random() * Math.PI * 2;
      }
      this.target = null;
      this.targetId = null;
    }

    if (this.target) {
      // If a target is visible, plant/defuse actions pause. Shooting takes over.
      if (this.planting) this.planting = false;
      if (this.defusing) this.defusing = false;
    }

    this._updateGoal(now);
  }

  _findTarget(eye, now) {
    const game = this.game;
    const halfFov = this.profile.id === 'easy' ? 68 : this.profile.id === 'hard' ? 88 : 80;
    const minDot = Math.cos(halfFov * DEG2RAD);
    const maxVision = this.profile.visionRange || 46;
    const fx = -Math.sin(this.aimYaw);
    const fz = -Math.cos(this.aimYaw);
    let best = null;
    let bestScore = Infinity;
    for (const e of game.entities) {
      if (!e.alive || e.team === this.team) continue;
      const chest = game.getAimPoint(e, false, _v2);
      const d = eye.distanceTo(chest);
      if (d > maxVision) continue;
      const dx = chest.x - eye.x;
      const dz = chest.z - eye.z;
      const hd = Math.hypot(dx, dz) || 1e-5;
      const dot = (fx * dx + fz * dz) / hd;
      if (e !== this.target && d > 5.5 && dot < minDot) continue;
      if (!game.hasLOS(eye, chest)) {
        // Chest may be hidden behind cover while the head is visible.
        const head = game.getAimPoint(e, true, _v3);
        if (!game.hasLOS(eye, head)) continue;
      }
      let score = d;
      if (e === this.target) score -= 7;
      if (e === game.human) score -= 0.75; // slight priority for the player
      if (this.team === 'CT' && this.action === 'defuse') score -= 4;
      if (score < bestScore) {
        bestScore = score;
        best = e;
      }
    }
    return best;
  }

  _pickGoal(now) {
    const game = this.game;
    if (game.phase !== 'live') return null;

    // Terrorist with the bomb: head for the chosen site, plant when inside.
    if (this.hasBomb) {
      const site = game.world.bombsiteAt(this.pos) || this.roleSite;
      const spot = game.getPlantSpot(site, this);
      return { x: spot.x, z: spot.z, kind: 'plant', site };
    }

    if (game.bombPlanted) {
      if (this.team === 'CT') {
        return { x: game.bombPos.x, z: game.bombPos.z, kind: 'defuse', site: game.bombSite };
      }
      const spot = game.getDefendSpot(game.bombSite, this, 'postplant');
      return { x: spot.x, z: spot.z, kind: 'defend', site: game.bombSite };
    }

    if (this.team === 'T') {
      // Go pick up a dropped bomb if we are the designated retriever.
      if (game.bombDroppedPos) {
        const retriever = game.getBombRetrieverBot();
        if (retriever === this) {
          return { x: game.bombDroppedPos.x, z: game.bombDroppedPos.z, kind: 'retrieve' };
        }
      }
      const human = game.human;
      if (human && human.team === 'T' && human.alive && human.hasBomb) {
        const site = game.world.bombsiteAt(human.pos);
        if (site) {
          const spot = game.getDefendSpot(site, this, 'escort');
          return { x: spot.x, z: spot.z, kind: 'defend', site };
        }
        const spot = game.getEscortSpot(this);
        if (spot) return { x: spot.x, z: spot.z, kind: 'escort', dynamic: true };
      }
      // Bot-only T squad (human is CT): execute the round plan.
      const site = this.roleSite || game.tsPlan?.site || 'A';
      const spot = game.getPlantSpot(site, this);
      return { x: spot.x, z: spot.z, kind: 'attack', site };
    }

    // Counter-Terrorist: hold the assigned bombsite.
    const site = this.roleSite || (this.slot % 2 === 0 ? 'A' : 'B');
    const spot = game.getDefendSpot(site, this, 'defend');
    return { x: spot.x, z: spot.z, kind: 'defend', site };
  }

  _updateGoal(now) {
    const goal = this._pickGoal(now);
    if (!goal) {
      this.goal = null;
      if (this.goalKind !== 'none') {
        this.goalKind = 'none';
        this.goalPos = null;
        this.path = [];
        this.pathIndex = 0;
        this.arrived = true;
      }
      return;
    }
    const kindChanged = goal.kind !== this.goalKind || goal.site !== this.goalSite;
    const moved = !this.goalPos || Math.hypot(goal.x - this.goalPos.x, goal.z - this.goalPos.z) > 1.25;
    if (!kindChanged && (!moved || now < this.nextPathAt)) return;
    if (!kindChanged && now < this.nextPathAt) return;

    this.nextPathAt = now + 0.42;
    this.goal = goal;
    this.goalKind = goal.kind;
    this.goalSite = goal.site || null;
    this.goalPos = { x: goal.x, z: goal.z };
    const path = this.game.world.findPath(this.pos, goal);
    this.path = path;
    this.pathIndex = 0;
    this.arrived = path.length === 0;
    if (path.length > 0) {
      this.idleBaseYaw = this.aimYaw;
      this.idlePhase = Math.random() * Math.PI * 2;
    }
  }

  // ------------------------------------------------------------------ per-frame update
  update(dt) {
    if (!this.alive) {
      this._updateDeath(dt);
      return;
    }
    const game = this.game;
    const now = game.time;

    if (game.phase === 'live') {
      if (now >= this.nextThink) {
        this.nextThink = now + rand(0.085, 0.15);
        this.think(now);
      }
      // Recover a dropped bomb when we are the closest available Terrorist.
      if (game.bombDroppedPos && this.team === 'T' && !this.hasBomb) {
        const retriever = game.getBombRetrieverBot();
        if (retriever === this) {
          const d = Math.hypot(this.pos.x - game.bombDroppedPos.x, this.pos.z - game.bombDroppedPos.z);
          if (d < 1.8) game.botPickupBomb(this);
        }
      }
      this._updateReload(now);
      this._handlePlantingAndDefusing(dt, now);
      this._updateAim(dt, now);
      this._updateMovement(dt, now);
      this._maybeShoot(now);
    } else {
      // Standing around during freeze / round end.
      this.moving = false;
      this.planting = false;
      this.defusing = false;
      this.plantProgress = 0;
      this.defuseProgress = 0;
    }

    this._updateVisual(dt);
    this.syncMesh();
  }

  _updateReload(now) {
    if (this.reloadUntil > 0 && now >= this.reloadUntil) {
      const def = this.weaponDef;
      const need = def.magSize - this.mag;
      const take = Math.min(need, this.reserve);
      this.mag += take;
      this.reserve -= take;
      this.reloadUntil = 0;
    }
    if (this.mag <= 0 && this.reloadUntil <= 0 && this.reserve > 0) {
      this._startReload(now);
    }
  }

  _startReload(now) {
    if (this.reloadUntil > 0) return;
    if (this.weaponDef.magSize <= 0) return;
    if (this.mag >= this.weaponDef.magSize) return;
    if (this.reserve <= 0) return;
    this.reloadUntil = now + this.weaponDef.reloadTime * 0.92;
    this.burstPauseUntil = Math.max(this.burstPauseUntil, this.reloadUntil);
    this.shotsLeftInBurst = 0;
  }

  // ------------------------------------------------------------------ actions
  _handlePlantingAndDefusing(dt, now) {
    const game = this.game;
    if (game.phase !== 'live') return;
    // Terrorist planting.
    if (this.hasBomb && !game.bombPlanted) {
      const site = game.world.bombsiteAt(this.pos);
      if (site && !this.target) {
        this.planting = true;
        this.defusing = false;
        this.action = 'plant';
        this.plantProgress += dt;
        if (this.plantProgress >= (WEAPONS.c4?.plantTime || CONFIG.bombPlantTime)) {
          this.plantProgress = 0;
          this.planting = false;
          this.action = 'none';
          game.completePlantFromBot(this, site);
        }
        return;
      }
      if (!site) {
        this.planting = false;
        this.plantProgress = 0;
      }
    }

    // Counter-Terrorist defusing.
    if (!this.hasBomb && this.team === 'CT' && game.bombPlanted) {
      const d = Math.hypot(this.pos.x - game.bombPos.x, this.pos.z - game.bombPos.z);
      if (d < 1.9 && !this.target) {
        this.defusing = true;
        this.planting = false;
        this.action = 'defuse';
        const needed = this.kit
          ? WEAPONS.c4?.defuseKitTime || CONFIG.bombDefuseKitTime
          : WEAPONS.c4?.defuseTime || CONFIG.bombDefuseTime;
        this.defuseProgress += dt;
        if (game.bombTimeLeft <= 0.05) return;
        if (this.defuseProgress >= needed) {
          this.defuseProgress = 0;
          this.defusing = false;
          this.action = 'none';
          game.completeDefuseFromBot(this);
        }
        return;
      }
      this.defusing = false;
      this.defuseProgress = 0;
    }

    if (!this.planting && !this.defusing && this.action !== 'none') {
      // Nothing is currently being performed.
      if (!this.hasBomb && !(this.team === 'CT' && game.bombPlanted && this.defusing)) {
        this.action = 'none';
      }
    }
    if (!this.hasBomb) this.planting = false;
  }

  _updateAim(dt, now) {
    const game = this.game;
    const def = this.weaponDef;
    let desiredYaw = this.aimYaw;
    let desiredPitch = this.aimPitch;
    let turnSpeed = this.profile.turnSpeed;

    if (this.target && this.target.alive && now >= this.blindUntil) {
      const aim = game.getAimPoint(this.target, this.headAim, _v2);
      const eye = this.eyePos(_v1);
      const dx = aim.x - eye.x;
      const dy = aim.y - eye.y;
      const dz = aim.z - eye.z;
      const hd = Math.hypot(dx, dz) || 1e-5;
      desiredYaw = yawForDirection(dx, dz) + this.aimErrYaw;
      desiredPitch = Math.atan2(dy, hd) + this.aimErrPitch;
      turnSpeed *= 1.0;
    } else if (this.planting || this.defusing) {
      // Look down at the work.
      desiredPitch = -0.62;
      desiredYaw = this.aimYaw;
      turnSpeed *= 3.0;
    } else if (this.moving && this.moveDir.lengthSq() > 1e-5) {
      desiredYaw = yawForDirection(this.moveDir.x, this.moveDir.z);
      desiredPitch *= 0.85;
      turnSpeed *= 0.95;
    } else if (this.arrived) {
      // Idle scanning.
      const scan = Math.sin(now * 0.5 + this.idlePhase) * 0.55;
      desiredYaw = this.idleBaseYaw + scan;
      desiredPitch *= 0.9;
      turnSpeed *= 0.3;
    }

    this.aimYaw = moveAngleTowards(this.aimYaw, desiredYaw, turnSpeed * dt);
    this.aimPitch = clamp(
      this.aimPitch + clamp(desiredPitch - this.aimPitch, -turnSpeed * dt, turnSpeed * dt),
      -1.15,
      1.15,
    );
    this.yaw = this.aimYaw;
    this.pitch = this.aimPitch;
  }

  _updateMovement(dt, now) {
    const game = this.game;
    this.moving = false;
    this.moveDir.set(0, 0, 0);

    const plantingHere = this.hasBomb && game.world.bombsiteAt(this.pos) && !game.bombPlanted;
    const defusingHere = this.team === 'CT' && game.bombPlanted &&
      Math.hypot(this.pos.x - game.bombPos.x, this.pos.z - game.bombPos.z) < 1.9;
    const strafingOrCommitted = this.planting || this.defusing || plantingHere || (defusingHere && !this.target);

    if (this.target && this.target.alive) {
      // Combat: hold position, but higher difficulties strafe to make themselves harder to hit.
      if (!strafingOrCommitted) this._updateCombatStrafe(dt, now);
      if (this.moving) {
        this._walkStep(dt);
      }
      return;
    }

    if (strafingOrCommitted) return;

    if (!this.path || this.pathIndex >= this.path.length) {
      this.arrived = true;
      this.idleBaseYaw = this.aimYaw;
      return;
    }
    this.arrived = false;
    const wp = this.path[this.pathIndex];
    let dx = wp.x - this.pos.x;
    let dz = wp.z - this.pos.z;
    let d = Math.hypot(dx, dz);
    while (d < 0.38 && this.pathIndex < this.path.length - 1) {
      this.pathIndex++;
      const nwp = this.path[this.pathIndex];
      dx = nwp.x - this.pos.x;
      dz = nwp.z - this.pos.z;
      d = Math.hypot(dx, dz);
    }
    if (d < 0.2) {
      this.pathIndex++;
      if (this.pathIndex >= this.path.length) this.arrived = true;
      return;
    }
    dx /= d;
    dz /= d;
    this.moveDir.set(dx, 0, dz);

    const speed = this.profile.moveSpeed * (this.weaponDef.speed || 1) * 0.96;
    const step = speed * dt;
    // Move along the grid path. The path itself is guaranteed navigable.
    const nx = this.pos.x + dx * step;
    const nz = this.pos.z + dz * step;
    if (game.world.isFloor(nx, nz)) {
      this.pos.x = nx;
      this.pos.z = nz;
      this.moving = true;
      this._walkStep(dt);
    } else {
      // Rare safety fallback: cut a fresh path next tick.
      this.goalKind = null;
      this.nextPathAt = 0;
    }

    if (d <= step + 0.1) {
      this.pathIndex++;
      if (this.pathIndex >= this.path.length) {
        this.arrived = true;
        this.idleBaseYaw = this.aimYaw;
      }
    }
  }

  _updateCombatStrafe(dt, now) {
    if (now < this.nextStrafeAt) {
      if (this.strafeDir !== 0 && now >= this.strafeUntil) {
        this.strafeDir = 0;
        this.nextStrafeAt = now + rand(0.25, 0.85) * (1.6 - this.profile.strafeChance);
      }
      if (this.strafeDir === 0) return;
    } else {
      this.nextStrafeAt = now + rand(1.1, 2.3);
      const chance = this.profile.strafeChance;
      if (Math.random() < chance && this.target) {
        const dist = this.pos.distanceTo(this.target.pos);
        if (dist < 5) {
          this.strafeDir = 0;
          this.strafeUntil = 0;
          return;
        }
        this.strafeDir = Math.random() < 0.5 ? -1 : 1;
        this.strafeUntil = now + rand(0.35, 0.75);
      } else {
        this.strafeDir = 0;
      }
    }
    if (this.strafeDir === 0) return;
    const rightX = Math.cos(this.aimYaw);
    const rightZ = -Math.sin(this.aimYaw);
    const sign = this.strafeDir;
    const speed = 1.65 + (this.profile.id === 'hard' ? 0.45 : 0);
    const step = speed * dt;
    const nx = this.pos.x + rightX * sign * step;
    const nz = this.pos.z + rightZ * sign * step;
    if (this.game.world.canStandAt(nx, nz, 0.27)) {
      this.pos.x = nx;
      this.pos.z = nz;
      this.moving = true;
      this.moveDir.set(rightX * sign, 0, rightZ * sign);
    } else {
      // Bounce off the wall / prop and try the other way.
      this.strafeDir = -sign;
    }
  }

  _walkStep(dt) {
    this.stepTimer -= dt;
    const interval = CONFIG.botStepSpeed * (5.4 / Math.max(1, this.profile.moveSpeed));
    if (this.stepTimer <= 0) {
      this.stepTimer = interval + rand(-0.04, 0.04);
      if (this.game.emitBotFootstep) this.game.emitBotFootstep(this);
    }
    this.walkPhase += dt * 8.2;
  }

  _maybeShoot(now) {
    const game = this.game;
    if (game.phase !== 'live') return;
    if (!this.target || !this.target.alive) return;
    if (now < this.targetAcquiredAt) return;
    if (now < this.blindUntil) return;
    if (now < this.reloadUntil) return;
    if (this.mag <= 0) return;
    if (now < this.nextShotAt) return;
    if (now < this.burstPauseUntil) return;
    if (this.mag <= 0) return;

    // Verify line of sight fresh, since the target may have moved behind cover.
    const eye = this.eyePos(_v1);
    const aim = game.getAimPoint(this.target, this.headAim, _v2);
    if (!game.hasLOS(eye, aim)) return;

    // Do not spray while still rotating onto the target.
    const dx = aim.x - eye.x;
    const dy = aim.y - eye.y;
    const dz = aim.z - eye.z;
    const hd = Math.hypot(dx, dz) || 1e-5;
    const wantYaw = yawForDirection(dx, dz) + this.aimErrYaw;
    const wantPitch = Math.atan2(dy, hd) + this.aimErrPitch;
    const yawErr = Math.abs(angleDelta(this.aimYaw, wantYaw));
    const pitchErr = Math.abs(this.aimPitch - wantPitch);
    if (yawErr > 0.035 || pitchErr > 0.035) return;

    if (this.shotsLeftInBurst <= 0) {
      const d = this.weaponDef;
      if (d.secondary === 'scope' && d.cycleTime > 1.0) this.shotsLeftInBurst = 1;
      else if (d.auto) this.shotsLeftInBurst = randInt(3, 7);
      else if (d.category === 'shotgun') this.shotsLeftInBurst = randInt(1, 2);
      else this.shotsLeftInBurst = randInt(2, 4);
    }

    this._fireOne(now);
  }

  _fireOne(now) {
    const game = this.game;
    const def = this.weaponDef;
    this.mag--;
    this.shotsLeftInBurst--;
    this.lastFireAt = now;

    const eye = this.eyePos(_v1);
    const noiseDeg = (0.28 + this.profile.burstNoise * 0.55) * (def.auto ? 1 : 0.65);
    const jYaw = gaussian() * noiseDeg * DEG2RAD;
    const jPitch = gaussian() * noiseDeg * DEG2RAD * 0.65;
    const dir = directionFromYawPitch(this.aimYaw + jYaw, clamp(this.aimPitch + jPitch, -1.45, 1.45), _v3);
    const suppressed = !!def.defaultSuppressed;
    game.hitscan(this, eye, dir, def, { suppressed });
    // Gunshot and muzzle flash.
    const placement = game.placementFor(eye);
    game.audio.shot(def.id, {
      suppressed,
      volume: 0.85,
      distance: placement.distance,
      pan: placement.pan,
      isLocal: false,
    });
    const muzzle = game.botMuzzlePos(this);
    game.fx.muzzleFlash(muzzle, def.category === 'sniper' ? 0.5 : 0.34);

    this.nextShotAt = now + def.cycleTime * rand(0.96, 1.1);
    if (this.shotsLeftInBurst <= 0) {
      const [a, b] = this.profile.burstPause;
      this.burstPauseUntil = now + rand(a, b) + (def.auto ? def.cycleTime * 0.35 : 0.06);
    }
    if (this.mag <= 0) this._startReload(now);
  }

  // ------------------------------------------------------------------ visuals
  _updateDeath(dt) {
    if (this.deathT < 1) {
      this.deathT = Math.min(1, this.deathT + dt / 0.45);
      const e = 1 - Math.pow(1 - this.deathT, 3);
      this.parts.root.rotation.x = this.deathDir * e * (Math.PI / 2) * 0.97;
      this.parts.root.position.y = 0.06 * e;
    }
  }

  _updateVisual(dt) {
    // Keep the mesh in sync with the logical position. The head/arms get a subtle idle motion,
    // and the legs animate while moving.
    const t = this.game.time;
    const move = this.moving ? 1 : 0;
    this.legPhase = (this.legPhase || 0) + (this.moving ? dt * 8.2 : 0);
    const swing = Math.sin(this.legPhase || 0) * 0.62 * move;
    this.parts.legL.rotation.x = swing;
    this.parts.legR.rotation.x = -swing;
    this.parts.root.position.y = this.moving ? Math.abs(Math.sin(this.legPhase || 0)) * 0.025 : 0;
    if (this.planting || this.defusing) {
      this.parts.armL.rotation.x = 1.45;
      this.parts.armR.rotation.x = 1.45;
      this.parts.head.rotation.x = 0.42;
    } else {
      this.parts.armL.rotation.x = 1.15 + Math.sin(t * 1.4 + this.phaseAngle) * 0.015;
      this.parts.armR.rotation.x = 1.3 + Math.sin(t * 1.4 + this.phaseAngle + 0.6) * 0.015;
      this.parts.head.rotation.x = 0;
    }
  }

  syncMesh() {
    const root = this.parts.root;
    root.position.x = this.pos.x;
    root.position.z = this.pos.z;
    root.rotation.y = this.aimYaw;
    root.rotation.y = wrapAngle(root.rotation.y);
  }

  resetForNewRound() {
    this.mesh.visible = false;
  }
}
