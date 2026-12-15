/**
 * CS 1.6 Web — first-person viewmodel.
 *
 * A self-contained Three.js layer (own Scene, PerspectiveCamera, lights and
 * environment) that renders procedural weapon models in the lower-right of the
 * screen. Rendered by the lead after the main scene with a cleared depth buffer.
 *
 * Public API (see INTERFACES.md §2):
 *   new ViewModel()
 *   setAspect(aspect)
 *   setWeapon(weaponId, { suppressed })
 *   setSuppressed(weaponId, suppressed)
 *   setVisible(visible)
 *   triggerFire()
 *   triggerReload(durationSeconds)
 *   triggerEquip()
 *   triggerMelee(stab)
 *   triggerThrow()
 *   inspect()               // optional flourish
 *   update(dt, state)
 *   render(renderer)        // clearDepth + render (never clears colour)
 *   dispose()
 *
 * Also exports buildWorldWeapon(weaponId) (bots / dropped guns), see models.js.
 *
 * All 28 weapon ids have procedural models. Muzzle flash, kick, sway, bob,
 * reload dip + magazine swap, equip raise, knife slash/stab, grenade throw and
 * dual-elite alternating fire are all procedural; no external assets.
 */

import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WEAPONS, WEAPON_IDS, getWeapon } from './weapons.js';
import { buildViewModelModel, disposeViewModelModel, buildWorldWeapon } from './weapons/models.js';
import { disposeGroupGeometries } from './weapons/parts.js';
import { MAT } from './weapons/materials.js';

export { buildWorldWeapon };

/** Optional metadata for the lead / tools. */
export const VIEWMODEL_META = {
  fov: 55,
  near: 0.01,
  far: 10,
  /**
   * Representative idle anchor of the weapon origin in camera space (metres):
   * long guns sit around (0.34, −0.15, −0.66); pistols around (0.24, −0.10, −0.48);
   * knife/grenades/C4 around (0.21–0.29, −0.13–0.15, −0.50–0.58). All poses
   * keep the centre crosshair clear.
   */
  anchor: { x: 0.34, y: -0.15, z: -0.66 },
  modelIds: WEAPON_IDS.slice(),
  suppressorIds: WEAPON_IDS.filter((id) => WEAPONS[id].secondary === 'silencer'),
  burstIds: WEAPON_IDS.filter((id) => WEAPONS[id].secondary === 'burst'),
  scopedIds: WEAPON_IDS.filter((id) => WEAPONS[id].secondary === 'scope'),
  meleeIds: ['knife'],
  throwIds: ['hegrenade', 'flashbang', 'smokegrenade'],
  c4Ids: ['c4'],
  equipDuration: 0.36,
  throwDuration: 0.62,
  slashDuration: 0.44,
  stabDuration: 0.58,
};

// ---------------------------------------------------------------------------
// Small math helpers
// ---------------------------------------------------------------------------

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
/** Trapezoid envelope: 0 → 1 over [a,b], hold to c, 1 → 0 over [c,d]. */
const env = (p, a, b, c, d) => {
  if (p <= a || p >= d) return 0;
  if (p < b) return smoothstep(a, b, p);
  if (p <= c) return 1;
  return 1 - smoothstep(c, d, p);
};

const DEFAULT_EQUIP_DUR = 0.36;
const FLASH_DUR_DEFAULT = 0.06;

// ---------------------------------------------------------------------------
// ViewModel
// ---------------------------------------------------------------------------

export class ViewModel {
  constructor() {
    /** @type {THREE.Scene} */
    this.scene = new THREE.Scene();
    this.scene.name = 'viewmodel-scene';

    /** @type {THREE.PerspectiveCamera} */
    this.camera = new THREE.PerspectiveCamera(55, 16 / 9, 0.01, 10);
    this.camera.position.set(0, 0, 0);
    this.camera.rotation.set(0, 0, 0);
    this.scene.add(this.camera);

    // ---- Warm-grey studio lighting (own lights, never touches the main scene)
    this.lights = {};
    const hemi = new THREE.HemisphereLight(0xfff3e0, 0x3a4048, 0.55);
    this.scene.add(hemi);
    this.lights.hemi = hemi;

    // Key: warm sun from upper-left/front so the left side of the gun (the side
    // facing the camera) reads clearly.
    const key = new THREE.DirectionalLight(0xfff0d6, 2.1);
    key.position.set(-0.9, 1.5, 1.1);
    this.scene.add(key);
    this.lights.key = key;

    // Cool fill from lower-right for shape separation.
    const fill = new THREE.DirectionalLight(0x9fb9db, 0.65);
    fill.position.set(1.6, 0.25, 0.9);
    this.scene.add(fill);
    this.lights.fill = fill;

    // Warm rim from the front-left to pick out barrel/scope edges.
    const rim = new THREE.DirectionalLight(0xffd9a8, 0.55);
    rim.position.set(-0.5, 0.6, -1.4);
    this.scene.add(rim);
    this.lights.rim = rim;

    // ---- Root transform (all weapon/pose motion is applied here)
    this.root = new THREE.Group();
    this.root.name = 'viewmodel-root';
    this.root.rotation.order = 'YXZ';
    this.root.position.set(0.25, -0.1, -0.46);
    this.scene.add(this.root);

    // ---- Muzzle flash (built once, repositioned per shot)
    this._buildFlash();

    // ---- Model cache + runtime state
    /** @type {Map<string, any>} */
    this._models = new Map();
    this._model = null;
    this._id = null;
    this._suppressed = false;
    /** @type {Map<string, boolean>} remembered user suppressor toggles */
    this._suppressedChoices = new Map();
    this._visible = true;
    this._aspect = 16 / 9;
    this._aspectX = 1;
    this._envTried = false;
    this._envRT = null;
    this._disposed = false;

    this._time = 0;
    this._equip = { active: false, t: 0, dur: DEFAULT_EQUIP_DUR };
    this._reload = { active: false, t: 0, dur: 1.5, duration: 1.5 };
    this._melee = { active: false, t: 0, dur: 0.44, stab: false };
    this._throw = { active: false, t: 0, dur: 0.62 };

    // Recoil spring (main kick) + decaying side/roll impulses.
    this._kick = 0;
    this._kickVel = 0;
    this._recoilSide = 0;
    this._recoilRoll = 0;
    this._partKick = [0, 0];
    this._shotIndex = 0;

    // Muzzle flash runtime.
    this._flashT = 0;
    this._flashDur = FLASH_DUR_DEFAULT;
    this._flashBaseScale = 0.22;
    this._flashPeak = 0;

    // Sway / bob.
    this._swayX = 0;
    this._swayY = 0;
    this._bobPhase = 0;
    this._bobAmp = 0;
    this._idleSeed = Math.random() * Math.PI * 2;

    // Optional inspect flourish.
    this._inspect = { active: false, t: 0, dur: 0.9 };
  }

  // -------------------------------------------------------------------------
  // Setup helpers
  // -------------------------------------------------------------------------

  _buildFlash() {
    const g = new THREE.Group();
    g.name = 'muzzle-flash';
    g.visible = false;
    g.renderOrder = 20;

    const plane = new THREE.PlaneGeometry(1, 1);
    const addPlane = (mat, rz, rx, ry, s) => {
      const m = new THREE.Mesh(plane, mat);
      m.rotation.set(rx, ry, rz);
      m.scale.setScalar(s);
      m.frustumCulled = false;
      m.renderOrder = 20;
      g.add(m);
    };
    // Camera-facing star + in-plane variants.
    addPlane(MAT.flashCore, 0, 0, 0, 0.82);
    addPlane(MAT.flashSide, 0.7, 0, 0, 1.3);
    addPlane(MAT.flashSide, -0.6, 0, 0, 1.1);
    // Crossed planes for depth from the side/above.
    addPlane(MAT.flashSide, 0, 0, Math.PI / 2, 1.15);
    addPlane(MAT.flashSide, 0, Math.PI / 2, 0, 1.0);

    // Forward flame tongue (additive cone pointing along −Z).
    const cone = new THREE.ConeGeometry(0.44, 1.35, 8, 1, true);
    const coneMesh = new THREE.Mesh(cone, MAT.flashCone);
    coneMesh.rotation.x = -Math.PI / 2;
    coneMesh.position.z = -0.5;
    coneMesh.frustumCulled = false;
    coneMesh.renderOrder = 21;
    g.add(coneMesh);

    this.root.add(g);
    this._flashGroup = g;
    this._flashCone = coneMesh;

    // Flash light: kept permanently in the graph at intensity 0 so the shader
    // program never needs recompiling when a shot is fired.
    const light = new THREE.PointLight(0xffc27a, 0, 2.8, 2);
    light.position.set(0.24, -0.05, -0.7);
    this.root.add(light);
    this._flashLight = light;
  }

  /** Lazily bake a neutral studio environment for realistic metal reflections. */
  _ensureEnvironment(renderer) {
    if (this._envTried || !renderer) return;
    this._envTried = true;
    try {
      if (typeof renderer.getRenderTarget !== 'function' || typeof renderer.setRenderTarget !== 'function') return;
      const pmrem = new THREE.PMREMGenerator(renderer);
      const room = new RoomEnvironment();
      const rt = pmrem.fromScene(room, 0.04);
      this.scene.environment = rt.texture;
      this.scene.environmentIntensity = 0.85;
      this._envRT = rt;
      pmrem.dispose();
      // The RoomEnvironment scene is only needed to bake the PMREM.
      room.traverse((o) => {
        if (o.isMesh) {
          if (o.geometry) o.geometry.dispose();
          if (o.material) o.material.dispose();
        }
      });
    } catch (err) {
      console.warn('[viewmodel] environment map unavailable; falling back to lights only', err);
    }
  }

  // -------------------------------------------------------------------------
  // Public configuration API
  // -------------------------------------------------------------------------

  /** Update projection for a new viewport aspect ratio. Call on resize. */
  setAspect(aspect) {
    const a = Number(aspect);
    if (!Number.isFinite(a) || a <= 0) return;
    this._aspect = a;
    this.camera.aspect = a;
    this.camera.updateProjectionMatrix();
    // Keep the weapon at roughly the same horizontal screen fraction at 16:9,
    // 16:10 and 4:3 instead of creeping toward the crosshair on narrow screens.
    this._aspectX = clamp(a / (16 / 9), 0.72, 1.06);
  }

  /** Resolve the effective suppressor state for a weapon id. */
  _resolveSuppressed(id, opts) {
    const def = WEAPONS[id];
    const supports = !!def && def.secondary === 'silencer';
    if (!supports) return false;
    if (opts && opts.suppressed !== undefined) {
      const val = !!opts.suppressed;
      this._suppressedChoices.set(id, val);
      return val;
    }
    if (this._suppressedChoices.has(id)) return this._suppressedChoices.get(id);
    return !!def.defaultSuppressed;
  }

  /**
   * Show the viewmodel for `weaponId` (accepts all 28 ids; unknown ids fall back
   * to the knife). `opts.suppressed` overrides the suppressor state for
   * USP / M4A1. Replays an equip raise (~0.36 s).
   */
  setWeapon(weaponId, opts = {}) {
    if (this._disposed) return;
    const o = opts && typeof opts === 'object' ? opts : {};
    const def = getWeapon(weaponId);
    const id = def && WEAPONS[def.id] ? def.id : 'knife';

    let model;
    try {
      model = this._getModel(id);
    } catch (err) {
      console.warn(`[viewmodel] failed to build model "${id}", using knife`, err);
      model = this._getModel('knife');
    }
    if (!model) return;

    if (this._model && this._model !== model) {
      this._resetModelParts(this._model);
      this._model.root.visible = false;
    }
    this._model = model;
    this._id = model.id;
    this._suppressed = this._resolveSuppressed(this._id, o);
    model.root.visible = true;
    if (model.root.parent !== this.root) this.root.add(model.root);
    this._applySuppressor(model, this._suppressed);
    this._resetTransient();
    this._resetModelParts(model);
    this.triggerEquip();
    // Compute initial pose immediately so a render before update() looks right.
    this.update(0, {});
  }

  /**
   * Toggle suppressor visuals for USP / M4A1. Safe for every weapon id and
   * never throws (non-suppressor weapons are a no-op). Remembers the choice if
   * the weapon is not currently equipped.
   */
  setSuppressed(weaponId, suppressed) {
    try {
      const def = getWeapon(weaponId);
      if (!def) return;
      const id = def.id;
      if (def.secondary !== 'silencer') return;
      const val = !!suppressed;
      this._suppressedChoices.set(id, val);
      if (id === this._id && this._model) {
        this._suppressed = val;
        this._applySuppressor(this._model, val);
      }
    } catch (err) {
      // Contract: never throw for any weapon id.
      console.warn('[viewmodel] setSuppressed failed safely', err);
    }
  }

  _applySuppressor(model, on) {
    if (!model) return;
    if (model.suppressor) model.suppressor.obj.visible = !!on;
    if (this._flashGroup) this._flashGroup.visible = false;
  }

  /** Completely hide the viewmodel (e.g. while scoped). */
  setVisible(visible) {
    this._visible = !!visible;
    if (this.root) this.root.visible = this._visible;
    if (!this._visible) {
      this._flashT = 0;
      if (this._flashGroup) this._flashGroup.visible = false;
      if (this._flashLight) this._flashLight.intensity = 0;
    }
  }

  // -------------------------------------------------------------------------
  // Triggered animations
  // -------------------------------------------------------------------------

  /** Fire: recoil spring kick + muzzle flash (firearms only) + slide/bolt + dual-elite hand alternation. */
  triggerFire() {
    const model = this._model;
    if (!model) return;

    const k = model.kick || {};
    const impulse = k.impulse ?? 11;
    // Under-damped spring: a crisp punch that settles in ~0.25 s.
    this._kickVel += impulse;
    this._kick = Math.max(this._kick, 0);

    // Side/roll impulses alternate direction for a lively spray pattern.
    const dir = (this._shotIndex % 2 === 0 ? 1 : -1) * (0.65 + Math.random() * 0.7);
    this._recoilSide += dir;
    this._recoilRoll += (Math.random() * 2 - 1) * 0.55 + dir * 0.35;

    // Dual-wield: kick the firing pistol and put the flash on its muzzle.
    const useFirePart = model.fireParts.length > 0;
    let shotIdx = 0;
    if (useFirePart) {
      shotIdx = this._shotIndex % model.fireParts.length;
      this._partKick[shotIdx] = 1;
    }

    // Muzzle flash (all firearms; knife/grenades/C4 have flashScale 0).
    if (model.flashScale > 0) {
      const sup = this._suppressed && model.muzzleSuppressed;
      let muzzle;
      if (sup) muzzle = model.muzzleSuppressed;
      else if (model.muzzles.length > 1) muzzle = model.muzzles[shotIdx % model.muzzles.length];
      else muzzle = model.muzzles[0];
      if (muzzle) {
        const fg = this._flashGroup;
        fg.position.set(muzzle.x, muzzle.y, muzzle.z - 0.018);
        fg.rotation.set(0, 0, Math.random() * Math.PI * 2);
        const sizeJitter = 0.82 + Math.random() * 0.42;
        const dim = sup ? 0.36 : 1;
        this._flashBaseScale = model.flashScale * sizeJitter * dim;
        fg.scale.setScalar(this._flashBaseScale);
        fg.visible = true;
        this._flashDur = (k.flashTime ?? FLASH_DUR_DEFAULT) * (0.8 + Math.random() * 0.4);
        this._flashT = this._flashDur;
        this._flashPeak = (sup ? 0.32 : 1.35) * clamp(model.flashScale / 0.22, 0.45, 1.7);
        this._flashLight.position.set(muzzle.x, muzzle.y, muzzle.z - 0.05);
        this._flashLight.intensity = this._flashPeak;
      }
    }

    this._shotIndex++;
  }

  /**
   * Reload animation, normalised to exactly `durationSeconds` (the lead calls
   * this when the reload starts and advances it via update(dt, state)).
   */
  triggerReload(durationSeconds) {
    const model = this._model;
    const def = this._id ? WEAPONS[this._id] : null;
    let dur = Number(durationSeconds);
    if (!Number.isFinite(dur) || dur <= 0.05) dur = def && def.reloadTime > 0 ? def.reloadTime : 1.5;
    dur = clamp(dur, 0.12, 12);
    this._reload.active = true;
    this._reload.t = 0;
    this._reload.dur = dur;
    this._reload.duration = dur;
    this._melee.active = false;
    this._throw.active = false;
    this._inspect.active = false;
    this._equip.active = false;
    if (model) this._resetReloadParts(model);
  }

  /** Equip / draw raise (~0.36 s). */
  triggerEquip() {
    this._equip.active = true;
    this._equip.t = 0;
    this._equip.dur = DEFAULT_EQUIP_DUR;
    this._reload.active = false;
    this._melee.active = false;
    this._throw.active = false;
    this._inspect.active = false;
    if (this._model) {
      this._resetReloadParts(this._model);
      this._resetThrowParts(this._model);
    }
  }

  /** Knife attack: slash (false) or stab (true). Safe on any model. */
  triggerMelee(stab = false) {
    this._melee.active = true;
    this._melee.t = 0;
    this._melee.stab = !!stab;
    this._melee.dur = stab ? 0.58 : 0.44;
    this._reload.active = false;
    this._throw.active = false;
    this._inspect.active = false;
    this._equip.active = false;
    if (this._model) {
      this._resetReloadParts(this._model);
      this._resetThrowParts(this._model);
    }
  }

  /** Grenade throw (also works harmlessly for C4 / other weapons). */
  triggerThrow() {
    this._throw.active = true;
    this._throw.t = 0;
    this._throw.dur = 0.62;
    this._reload.active = false;
    this._melee.active = false;
    this._inspect.active = false;
    this._equip.active = false;
    if (this._model) {
      this._resetReloadParts(this._model);
      this._resetThrowParts(this._model);
    }
  }

  /** Optional inspect flourish (weapon rolls slightly toward the camera). */
  triggerInspect() {
    this._inspect.active = true;
    this._inspect.t = 0;
    this._inspect.dur = 0.9;
    this._reload.active = false;
    this._melee.active = false;
    this._throw.active = false;
  }

  // -------------------------------------------------------------------------
  // Model cache & part resets
  // -------------------------------------------------------------------------

  _getModel(id) {
    let model = this._models.get(id);
    if (model) return model;
    model = buildViewModelModel(id);
    this._models.set(id, model);
    return model;
  }

  _resetTransient() {
    this._kick = 0;
    this._kickVel = 0;
    this._recoilSide = 0;
    this._recoilRoll = 0;
    this._partKick[0] = 0;
    this._partKick[1] = 0;
    this._shotIndex = 0;
    this._flashT = 0;
    this._flashDur = FLASH_DUR_DEFAULT;
    this._swayX = 0;
    this._swayY = 0;
    this._bobPhase = 0;
    this._bobAmp = 0;
    this._equip.active = false;
    this._reload.active = false;
    this._melee.active = false;
    this._throw.active = false;
    this._inspect.active = false;
    this._equip.t = 0;
    this._reload.t = 0;
    this._melee.t = 0;
    this._throw.t = 0;
    if (this._flashGroup) {
      this._flashGroup.visible = false;
      this._flashLight.intensity = 0;
    }
  }

  _resetReloadParts(model) {
    if (!model) return;
    for (const m of model.mags) {
      m.obj.visible = true;
      m.obj.position.copy(m.basePos);
      m.obj.rotation.copy(m.baseRot);
    }
  }

  _resetThrowParts(model) {
    if (!model) return;
    if (model.grenade) {
      const g = model.grenade;
      g.obj.visible = true;
      g.obj.position.copy(g.basePos);
      g.obj.rotation.copy(g.baseRot);
    }
  }

  _resetModelParts(model) {
    if (!model) return;
    this._resetReloadParts(model);
    this._resetThrowParts(model);
    for (let i = 0; i < model.fireParts.length; i++) {
      const fp = model.fireParts[i];
      fp.obj.position.copy(fp.basePos);
      fp.obj.rotation.copy(fp.baseRot);
      if (this._partKick[i] !== undefined) this._partKick[i] = 0;
    }
    if (model.bolt) {
      model.bolt.obj.position.copy(model.bolt.basePos);
      model.bolt.obj.rotation.copy(model.bolt.baseRot);
    }
    if (model.suppressor) {
      model.suppressor.obj.position.copy(model.suppressor.basePos);
      model.suppressor.obj.rotation.copy(model.suppressor.baseRot);
    }
  }

  // -------------------------------------------------------------------------
  // Per-frame update
  // -------------------------------------------------------------------------

  /**
   * @param {number} dt seconds since last frame (clamped internally)
   * @param {{speed?:number,onGround?:boolean,crouch?:boolean,moving?:boolean,mouseDX?:number,mouseDY?:number,reloading?:boolean}} [state]
   */
  update(dt = 0.016, state = {}) {
    const model = this._model;
    if (!model) return;
    const st = state && typeof state === 'object' ? state : {};
    let step = Number(dt);
    if (!Number.isFinite(step)) step = 0.016;
    step = clamp(step, 0, 0.05);
    this._time += step;
    const t = this._time;

    // ---- advance timers ---------------------------------------------------
    // Equip
    if (this._equip.active) {
      this._equip.t += step;
      if (this._equip.t >= this._equip.dur) {
        this._equip.t = this._equip.dur;
        this._equip.active = false;
      }
    }
    const equipP = this._equip.active ? clamp(this._equip.t / this._equip.dur, 0, 1) : 1;
    const eq = 1 - Math.pow(1 - equipP, 3); // ease-out cubic, 0 → 1
    const eqInv = 1 - eq; // 1 at start → 0

    // Reload
    let reloadP = -1;
    if (this._reload.active) {
      this._reload.t += step;
      if (this._reload.t >= this._reload.dur) {
        this._reload.t = this._reload.dur;
        this._reload.active = false;
        this._resetReloadParts(model);
      } else {
        reloadP = clamp(this._reload.t / this._reload.dur, 0, 1);
      }
    }

    // Melee
    let meleeP = -1;
    if (this._melee.active) {
      this._melee.t += step;
      if (this._melee.t >= this._melee.dur) {
        this._melee.active = false;
      } else {
        meleeP = clamp(this._melee.t / this._melee.dur, 0, 1);
      }
    }

    // Throw
    let throwP = -1;
    if (this._throw.active) {
      this._throw.t += step;
      if (this._throw.t >= this._throw.dur) {
        this._throw.active = false;
        this._resetThrowParts(model);
      } else {
        throwP = clamp(this._throw.t / this._throw.dur, 0, 1);
      }
    }

    // Inspect (optional)
    let inspP = -1;
    if (this._inspect.active) {
      this._inspect.t += step;
      if (this._inspect.t >= this._inspect.dur) this._inspect.active = false;
      else inspP = clamp(this._inspect.t / this._inspect.dur, 0, 1);
    }

    // ---- recoil spring ----------------------------------------------------
    // Under-damped spring: ω ≈ 13.8, ζ ≈ 0.68 → punchy but settles fast.
    const kSpring = 190;
    const cDamp = 18.5;
    if (this._kick !== 0 || this._kickVel !== 0) {
      this._kickVel += (-kSpring * this._kick - cDamp * this._kickVel) * step;
      this._kick += this._kickVel * step;
      if (this._kick < 0) {
        this._kick = 0;
        if (this._kickVel < 0) this._kickVel = 0;
      }
      if (this._kick < 0.0002 && Math.abs(this._kickVel) < 0.002) {
        this._kick = 0;
        this._kickVel = 0;
      }
    }
    const kick = this._kick;
    // Side/roll decay impulses.
    const decaySide = Math.exp(-step * 10.5);
    const decayRoll = Math.exp(-step * 9.0);
    this._recoilSide *= decaySide;
    this._recoilRoll *= decayRoll;
    if (Math.abs(this._recoilSide) < 0.001) this._recoilSide = 0;
    if (Math.abs(this._recoilRoll) < 0.001) this._recoilRoll = 0;

    // ---- muzzle flash decay ----------------------------------------------
    if (this._flashT > 0) {
      this._flashT = Math.max(0, this._flashT - step);
      const fp = this._flashDur > 0 ? this._flashT / this._flashDur : 0;
      if (fp <= 0.001) {
        this._flashT = 0;
        this._flashGroup.visible = false;
        this._flashLight.intensity = 0;
      } else {
        // Slight bloom then shrink.
        const s = this._flashBaseScale * (0.78 + 0.5 * fp);
        this._flashGroup.scale.setScalar(s);
        this._flashGroup.visible = true;
        this._flashLight.intensity = this._flashPeak * fp;
      }
    }

    // ---- animated parts: bolt/slide, mags, dual pistols, grenade ---------
    // Bolt / slide: reciprocates with recoil, cycles during reload.
    if (model.bolt) {
      const b = model.bolt;
      const travel = b.travel ?? 0.03;
      let back = clamp(kick, 0, 1.6) * travel;
      if (reloadP >= 0) {
        const rack = env(reloadP, 0.66, 0.74, 0.76, 0.86);
        back = Math.max(back, rack * travel * 1.2);
      }
      b.obj.position.set(b.basePos.x, b.basePos.y, b.basePos.z + back);
    }

    // Magazines: drop out, swap, seat back in.
    if (model.mags.length) {
      if (reloadP >= 0) this._applyMagReload(model, reloadP);
      else this._resetReloadParts(model);
    }

    // Dual elites: per-pistol kick + base poses.
    for (let i = 0; i < model.fireParts.length; i++) {
      const fp = model.fireParts[i];
      let pk = this._partKick[i] || 0;
      pk *= Math.exp(-step * 14);
      if (pk < 0.002) pk = 0;
      this._partKick[i] = pk;
      fp.obj.position.set(fp.basePos.x, fp.basePos.y + pk * 0.011, fp.basePos.z + pk * 0.045);
      fp.obj.rotation.set(fp.baseRot.x + pk * 0.17, fp.baseRot.y, fp.baseRot.z + pk * 0.05);
    }

    // Grenade in flight during a throw.
    if (model.grenade) {
      if (throwP >= 0) this._applyGrenadeThrow(model, throwP);
      else if (!this._throw.active) this._resetThrowParts(model);
    }

    // ---- locomotion: bob + sway + idle -----------------------------------
    const speedRaw = Number.isFinite(st.speed) ? Math.abs(st.speed) : st.moving ? 5 : 0;
    const moving = st.moving !== undefined ? !!st.moving : speedRaw > 0.3;
    const onGround = st.onGround !== false;
    const crouch = !!st.crouch;
    const ampTarget = moving && onGround ? clamp(speedRaw / 5.4, 0, 1.15) * (crouch ? 0.62 : 1) : 0;
    this._bobAmp += (ampTarget - this._bobAmp) * Math.min(1, step * 9);
    if (this._bobAmp > 0.002) this._bobPhase += step * (5.4 + clamp(speedRaw, 0, 7) * 1.15) * (crouch ? 0.85 : 1);
    const bob = this._bobAmp;
    const bobX = Math.sin(this._bobPhase) * 0.014 * bob;
    const bobY = Math.sin(this._bobPhase * 2 + 0.5) * 0.008 * bob - 0.004 * bob;
    const bobRZ = Math.sin(this._bobPhase) * 0.024 * bob;
    const bobRX = Math.sin(this._bobPhase * 2 + 0.8) * 0.012 * bob;

    // Mouse-look lag sway (clamped so huge deltas can never fling the gun).
    const mdx = clamp(Number.isFinite(st.mouseDX) ? st.mouseDX : 0, -80, 80);
    const mdy = clamp(Number.isFinite(st.mouseDY) ? st.mouseDY : 0, -80, 80);
    const swayTX = clamp(-mdx * 0.00062, -0.028, 0.028);
    const swayTY = clamp(mdy * 0.00052, -0.022, 0.022);
    const swayLerp = Math.min(1, step * 9.5);
    this._swayX += (swayTX - this._swayX) * swayLerp;
    this._swayY += (swayTY - this._swayY) * swayLerp;

    // Idle breathing.
    const idleX = Math.sin(t * 0.72 + this._idleSeed) * 0.0032;
    const idleY = Math.sin(t * 1.08 + this._idleSeed * 1.7) * 0.0028;
    const idleRX = Math.sin(t * 1.02 + 0.6) * 0.0075;
    const idleRZ = Math.sin(t * 0.66 + 1.2) * 0.0085;

    // ---- compose pose offsets --------------------------------------------
    const pose = model.pose;
    const k = model.kick || {};
    const rl = model.reload || {};
    let px = pose.pos[0] * this._aspectX;
    let py = pose.pos[1];
    let pz = pose.pos[2];
    let rx = pose.rot[0];
    let ry = pose.rot[1];
    let rz = pose.rot[2];

    // Idle + bob + sway.
    px += idleX + bobX + this._swayX;
    py += idleY + bobY + this._swayY;
    rx += idleRX + bobRX + this._swayY * 1.5;
    ry -= this._swayX * 2.1;
    rz += idleRZ + bobRZ - this._swayX * 1.6;

    // Fire kick.
    px += kick * (k.side ?? 0.03) * 0.35 * this._recoilSide;
    py += kick * (k.up ?? 0.05) * 0.22;
    pz += kick * (k.back ?? 0.035);
    rx += kick * (k.up ?? 0.05);
    ry += this._recoilSide * (k.side ?? 0.03) * 1.5;
    rz += this._recoilRoll * (k.roll ?? 0.035);

    // Equip raise (eqInv = 1 at start → 0).
    if (eqInv > 0.0001) {
      px += eqInv * 0.055;
      py -= eqInv * 0.27;
      pz += eqInv * 0.06;
      rx -= eqInv * 0.58;
      ry += eqInv * 0.2;
      rz += eqInv * 0.36;
    }

    // Reload dip/tilt.
    if (reloadP >= 0) {
      const dip = env(reloadP, 0, 0.16, 0.84, 1);
      if (dip > 0) {
        px -= dip * 0.035;
        py -= dip * (rl.dip ?? 0.105);
        pz += dip * 0.035;
        rx += dip * 0.16;
        ry += dip * (rl.tilt ?? 0.32) * 0.7;
        rz += dip * (rl.tilt ?? 0.32);
      }
    }

    // Knife slash / stab.
    if (meleeP >= 0) {
      if (this._melee.stab) {
        const wind = env(meleeP, 0.0, 0.2, 0.22, 0.36);
        const thrust = env(meleeP, 0.24, 0.42, 0.48, 0.74);
        px += wind * 0.025 - thrust * 0.075;
        py += wind * 0.02 + thrust * 0.03;
        pz += wind * 0.09 - thrust * 0.27;
        rx += wind * -0.14 + thrust * 0.3;
        ry += wind * -0.14 + thrust * 0.32;
        rz += wind * -0.12 + thrust * 0.22;
      } else {
        const wind = env(meleeP, 0.0, 0.16, 0.17, 0.38);
        const hit = env(meleeP, 0.16, 0.4, 0.45, 0.76);
        px += wind * 0.075 - hit * 0.15;
        py += wind * 0.03 + hit * 0.015;
        pz += wind * 0.07 - hit * 0.12;
        rx += wind * -0.14 + hit * 0.34;
        ry += wind * -0.4 + hit * 0.92;
        rz += wind * -0.5 + hit * 0.82;
      }
    }

    // Grenade throw.
    if (throwP >= 0) {
      const wind = env(throwP, 0.02, 0.24, 0.26, 0.42);
      const rel = env(throwP, 0.3, 0.48, 0.5, 0.82);
      px += wind * 0.055 - rel * 0.085;
      py += wind * 0.085 + rel * 0.015;
      pz += wind * 0.11 - rel * 0.24;
      rx += wind * -0.4 + rel * 0.44;
      ry += wind * 0.3 - rel * 0.38;
      rz += wind * 0.28 - rel * 0.36;
    }

    // Optional inspect.
    if (inspP >= 0) {
      const w = env(inspP, 0, 0.22, 0.62, 1);
      px -= w * 0.06;
      py += w * 0.05;
      rz += w * 0.9;
      rx += w * 0.25;
      ry += w * 0.35;
    }

    this.root.position.set(px, py, pz);
    this.root.rotation.set(rx, ry, rz);
    // The flash light rides on the root, so its intensity/position stay relative.
    // (Position is set in root-local coordinates by triggerFire.)
  }

  _applyMagReload(model, p) {
    for (let i = 0; i < model.mags.length; i++) {
      const m = model.mags[i];
      const delay = m.delay || 0;
      const pp = clamp((p - delay) / Math.max(0.2, 1 - delay), 0, 1);
      let dy = 0;
      let dz = 0;
      let drx = 0;
      let visible = true;
      if (pp < 0.36) {
        // Pull the magazine out and down.
        const d = smoothstep(0.1, 0.34, pp);
        dy = -0.17 * d;
        dz = 0.035 * d;
        drx = 0.3 * d;
      } else if (pp < 0.44) {
        // Swap: magazine is out of view for a beat.
        visible = false;
        dy = -0.2;
        dz = 0.04;
        drx = 0.35;
      } else {
        // Fresh magazine rises and seats.
        const r = smoothstep(0.44, 0.64, pp);
        const seat = env(pp, 0.68, 0.72, 0.74, 0.82);
        dy = -0.2 * (1 - r) + seat * 0.012;
        dz = 0.04 * (1 - r);
        drx = 0.35 * (1 - r);
      }
      m.obj.visible = visible;
      m.obj.position.set(m.basePos.x, m.basePos.y + dy, m.basePos.z + dz);
      m.obj.rotation.set(m.baseRot.x + drx, m.baseRot.y, m.baseRot.z);
    }
  }

  _applyGrenadeThrow(model, p) {
    const g = model.grenade;
    if (!g) return;
    // The grenade stays in the hand through the wind-up, then leaves at release.
    const rel = clamp((p - 0.44) / 0.56, 0, 1);
    if (rel <= 0) {
      g.obj.visible = true;
      g.obj.position.copy(g.basePos);
      g.obj.rotation.copy(g.baseRot);
      return;
    }
    const ease = rel * rel * (3 - 2 * rel);
    const tFly = clamp((p - 0.44) / 0.56, 0, 1.4);
    g.obj.visible = p < 0.94;
    g.obj.position.set(
      g.basePos.x - 0.04 * ease,
      g.basePos.y + 0.14 * ease + 0.16 * tFly * tFly,
      g.basePos.z - 0.95 * tFly,
    );
    g.obj.rotation.set(g.baseRot.x + tFly * 7.5, g.baseRot.y + tFly * 2.2, g.baseRot.z + tFly * 4.5);
  }

  // -------------------------------------------------------------------------
  // Render / teardown
  // -------------------------------------------------------------------------

  /**
   * Draw the viewmodel over the current frame. The main renderer is expected to
   * have `autoClear = false` and already contain the scene; we clear only depth
   * (never colour) and render our own scene/camera.
   */
  render(renderer) {
    if (!renderer) return;
    this._ensureEnvironment(renderer);
    renderer.clearDepth();
    renderer.render(this.scene, this.camera);
  }

  /** Dispose model geometries, environment and scene contents. Safe to call once. */
  dispose() {
    if (this._disposed) return;
    this._disposed = true;
    for (const model of this._models.values()) {
      disposeViewModelModel(model);
    }
    this._models.clear();
    this._model = null;
    this._id = null;
    if (this._flashGroup) disposeGroupGeometries(this._flashGroup);
    if (this._envRT) {
      try {
        this._envRT.dispose();
      } catch (err) {
        /* ignore */
      }
      this._envRT = null;
    }
    this.scene.environment = null;
    this.scene.clear();
  }
}

export default ViewModel;
