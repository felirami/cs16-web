import * as THREE from 'three';
import { clamp, rand } from './utils.js';

function makeCanvasTexture(size, draw) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  draw(ctx, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

function makePuffTexture() {
  return makeCanvasTexture(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 2, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,0.95)');
    g.addColorStop(0.35, 'rgba(255,255,255,0.55)');
    g.addColorStop(0.75, 'rgba(255,255,255,0.14)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

function makeSparkTexture() {
  return makeCanvasTexture(64, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,236,170,0.95)');
    g.addColorStop(0.6, 'rgba(255,160,50,0.35)');
    g.addColorStop(1, 'rgba(255,120,20,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
  });
}

function makeSmokeTexture() {
  return makeCanvasTexture(256, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    // Cloudy blobs, brightest in the middle, very soft edges.
    for (let i = 0; i < 42; i++) {
      const x = s * (0.5 + (Math.random() - 0.5) * 0.55);
      const y = s * (0.5 + (Math.random() - 0.5) * 0.55);
      const r = s * (0.12 + Math.random() * 0.2);
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, 'rgba(255,255,255,0.16)');
      g.addColorStop(0.6, 'rgba(255,255,255,0.07)');
      g.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    // Fade the square edges so multiple sprites blend without a visible boundary.
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(s / 2, s / 2, s * 0.15, s / 2, s / 2, s * 0.5);
    mask.addColorStop(0, 'rgba(0,0,0,1)');
    mask.addColorStop(0.65, 'rgba(0,0,0,0.75)');
    mask.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, s, s);
  });
}

function makeHoleTexture() {
  return makeCanvasTexture(64, (ctx, s) => {
    ctx.clearRect(0, 0, s, s);
    const g = ctx.createRadialGradient(s / 2, s / 2, 1, s / 2, s / 2, s * 0.42);
    g.addColorStop(0, 'rgba(8,7,6,0.95)');
    g.addColorStop(0.5, 'rgba(18,15,12,0.8)');
    g.addColorStop(0.8, 'rgba(40,32,24,0.35)');
    g.addColorStop(1, 'rgba(40,32,24,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(s / 2, s / 2, s * 0.42, 0, Math.PI * 2);
    ctx.fill();
    // A couple of radial cracks.
    ctx.strokeStyle = 'rgba(20,16,12,0.65)';
    ctx.lineWidth = 1.5;
    for (let i = 0; i < 5; i++) {
      const a = Math.random() * Math.PI * 2;
      const r0 = s * 0.12;
      const r1 = s * (0.25 + Math.random() * 0.16);
      ctx.beginPath();
      ctx.moveTo(s / 2 + Math.cos(a) * r0, s / 2 + Math.sin(a) * r0);
      ctx.lineTo(s / 2 + Math.cos(a) * r1, s / 2 + Math.sin(a) * r1);
      ctx.stroke();
    }
  });
}

function makeFlashTexture() {
  return makeCanvasTexture(128, (ctx, s) => {
    const g = ctx.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.2, 'rgba(255,245,205,0.95)');
    g.addColorStop(0.5, 'rgba(255,180,80,0.45)');
    g.addColorStop(1, 'rgba(255,120,30,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, s, s);
    // Rays.
    ctx.globalCompositeOperation = 'lighter';
    ctx.strokeStyle = 'rgba(255,235,190,0.45)';
    ctx.lineWidth = 3;
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2 + 0.2;
      ctx.beginPath();
      ctx.moveTo(s / 2 + Math.cos(a) * s * 0.12, s / 2 + Math.sin(a) * s * 0.12);
      ctx.lineTo(s / 2 + Math.cos(a) * s * 0.46, s / 2 + Math.sin(a) * s * 0.46);
      ctx.stroke();
    }
  });
}

/**
 * Visual effects: tracers, bullet impacts, blood, explosions, smoke clouds, flashes.
 */
export class FX {
  constructor(scene) {
    this.scene = scene;
    this.tex = {
      puff: makePuffTexture(),
      spark: makeSparkTexture(),
      smoke: makeSmokeTexture(),
      hole: makeHoleTexture(),
      flash: makeFlashTexture(),
    };

    this.tracers = [];
    this.particles = [];
    this.decals = [];
    this.explosions = [];
    this.flashes = [];
    this.smokes = [];
    this.lights = [];

    this.tracerPool = [];
    const tracerGeo = new THREE.BufferGeometry();
    tracerGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(6), 3));
    for (let i = 0; i < 28; i++) {
      const mat = new THREE.LineBasicMaterial({
        color: 0xffe2a0,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
      });
      const line = new THREE.Line(tracerGeo.clone(), mat);
      line.frustumCulled = false;
      line.visible = false;
      line.renderOrder = 4;
      scene.add(line);
      this.tracerPool.push({ line, material: mat, life: 0, maxLife: 0, active: false });
    }

    this._tmpColor = new THREE.Color();
    this.decalGeo = new THREE.PlaneGeometry(0.18, 0.18);
  }

  // ------------------------------------------------------------------ tracers
  tracer(from, to, color = 0xffe2a0) {
    const slot = this.tracerPool.find((t) => !t.active) || this.tracerPool[0];
    const arr = slot.line.geometry.attributes.position.array;
    arr[0] = from.x;
    arr[1] = from.y;
    arr[2] = from.z;
    arr[3] = to.x;
    arr[4] = to.y;
    arr[5] = to.z;
    slot.line.geometry.attributes.position.needsUpdate = true;
    slot.material.color.setHex(color);
    slot.material.opacity = 0.85;
    slot.line.visible = true;
    slot.active = true;
    slot.life = 0.075;
    slot.maxLife = 0.075;
  }

  // --------------------------------------------------------------- particles
  _spawnSprite({ tex, color = 0xffffff, position, velocity = null, gravity = 0, life = 0.4, size = 0.15, endSize = 0.4, opacity = 0.8, endOpacity = 0, additive = false, drag = 1.5 }) {
    const mat = new THREE.SpriteMaterial({
      map: tex,
      color,
      transparent: true,
      opacity,
      depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(position);
    sprite.scale.setScalar(size);
    sprite.renderOrder = additive ? 6 : 3;
    this.scene.add(sprite);
    this.particles.push({
      sprite,
      mat,
      velocity: velocity ? velocity.clone() : new THREE.Vector3(),
      gravity,
      life,
      maxLife: life,
      size,
      endSize,
      opacity,
      endOpacity,
      drag,
    });
    return sprite;
  }

  /** Sparks + dust puff at a world impact. `surface`: 'stone'|'wood'|'metal'|'sand'|'flesh' */
  impact(point, normal, surface = 'stone') {
    const n = normal || new THREE.Vector3(0, 1, 0);
    // Bullet hole decal (not for flesh).
    if (surface !== 'flesh') {
      this._spawnDecal(point, n);
    }
    const isMetal = surface === 'metal';
    const isWood = surface === 'wood';
    const isFlesh = surface === 'flesh';
    const dustColor = isFlesh ? 0x8f1310 : isWood ? 0xb69262 : isMetal ? 0x8e8e8e : 0xcbb589;
    const sparkColor = isFlesh ? 0xc41b16 : 0xffcc78;

    // Small dust puff.
    const count = isFlesh ? 3 : 3;
    for (let i = 0; i < count; i++) {
      const vel = new THREE.Vector3(
        n.x * rand(0.4, 1.3) + rand(-0.6, 0.6),
        n.y * rand(0.3, 1.0) + rand(0.1, 0.8),
        n.z * rand(0.4, 1.3) + rand(-0.6, 0.6),
      );
      const p = new THREE.Vector3().copy(point).addScaledVector(n, 0.05);
      if (isFlesh) p.y -= 0.1;
      this._spawnSprite({
        tex: this.tex.puff,
        color: dustColor,
        position: p,
        velocity: vel,
        gravity: isFlesh ? -2.5 : -0.5,
        life: isFlesh ? 0.35 : rand(0.35, 0.65),
        size: isFlesh ? 0.2 : 0.16,
        endSize: isFlesh ? 0.7 : 0.55,
        opacity: isFlesh ? 0.6 : 0.42,
        endOpacity: 0,
        drag: 2.2,
      });
    }
    // Hot sparks (skip for flesh/wood).
    if (!isFlesh && !isWood) {
      const sparks = isMetal ? 5 : 2;
      for (let i = 0; i < sparks; i++) {
        const vel = new THREE.Vector3(
          n.x * rand(0.5, 2.6) + rand(-2.2, 2.2),
          n.y * rand(0.2, 1.6) + rand(0.2, 2.2),
          n.z * rand(0.5, 2.6) + rand(-2.2, 2.2),
        );
        this._spawnSprite({
          tex: this.tex.spark,
          color: sparkColor,
          position: point,
          velocity: vel,
          gravity: -6,
          life: rand(0.12, 0.3),
          size: rand(0.06, 0.12),
          endSize: 0.01,
          opacity: 0.95,
          endOpacity: 0,
          additive: true,
          drag: 0.5,
        });
      }
    }
  }

  blood(point, dir, amount = 1) {
    const d = dir || new THREE.Vector3(0, 0, -1);
    const base = new THREE.Color(0x8c1210);
    for (let i = 0; i < 3 + Math.round(amount); i++) {
      const vel = new THREE.Vector3(
        d.x * rand(0.5, 2.4) + rand(-1, 1),
        rand(0.3, 1.6),
        d.z * rand(0.5, 2.4) + rand(-1, 1),
      );
      this._spawnSprite({
        tex: this.tex.puff,
        color: base.getHex(),
        position: point.clone().add(new THREE.Vector3(rand(-0.1, 0.1), rand(-0.15, 0.15), rand(-0.1, 0.1))),
        velocity: vel,
        gravity: -7,
        life: rand(0.25, 0.5),
        size: rand(0.14, 0.22),
        endSize: rand(0.35, 0.6),
        opacity: 0.72,
        endOpacity: 0,
        drag: 1.2,
      });
    }
  }

  _spawnDecal(point, normal) {
    const mat = new THREE.MeshBasicMaterial({
      map: this.tex.hole,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    });
    const mesh = new THREE.Mesh(this.decalGeo, mat);
    const n = normal.clone().normalize();
    mesh.position.copy(point).addScaledVector(n, 0.012);
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    mesh.rotateZ(Math.random() * Math.PI * 2);
    mesh.renderOrder = 2;
    this.scene.add(mesh);
    this.decals.push({ mesh, mat, life: 24 });
    while (this.decals.length > 82) {
      const old = this.decals.shift();
      this.scene.remove(old.mesh);
      old.mat.dispose();
    }
  }

  // ------------------------------------------------------------- explosions
  explosion(pos, opts = {}) {
    const scale = opts.scale ?? 1;
    const light = new THREE.PointLight(0xffb45a, 380 * scale, 22 * scale, 2);
    light.position.copy(pos).add(new THREE.Vector3(0, 1.1, 0));
    this.scene.add(light);
    this.lights.push({ light, life: 0.28, maxLife: 0.28, intensity: 380 * scale });

    const flashMat = new THREE.SpriteMaterial({
      map: this.tex.flash,
      color: 0xffe4b0,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      depthTest: true,
      blending: THREE.AdditiveBlending,
    });
    const flash = new THREE.Sprite(flashMat);
    flash.position.copy(pos).add(new THREE.Vector3(0, 0.9, 0));
    flash.scale.setScalar(2.4 * scale);
    this.scene.add(flash);
    this.flashes.push({ sprite: flash, mat: flashMat, life: 0.22, maxLife: 0.22, maxScale: 9 * scale });

    // Smoke + sparks.
    const smokeColor = 0x4a463f;
    for (let i = 0; i < 12; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = rand(0.2, 1.6) * scale;
      const p = new THREE.Vector3(pos.x + Math.cos(a) * r, pos.y + rand(0.2, 0.9), pos.z + Math.sin(a) * r);
      const vel = new THREE.Vector3(Math.cos(a) * rand(0.5, 2.2), rand(0.8, 2.8), Math.sin(a) * rand(0.5, 2.2));
      this._spawnSprite({
        tex: this.tex.puff,
        color: smokeColor,
        position: p,
        velocity: vel,
        gravity: 0.4,
        life: rand(0.9, 1.8),
        size: rand(0.7, 1.2) * scale,
        endSize: rand(2.4, 3.6) * scale,
        opacity: 0.55,
        endOpacity: 0,
        drag: 1.2,
      });
    }
    for (let i = 0; i < 22; i++) {
      const a = Math.random() * Math.PI * 2;
      const el = rand(0.2, 1.3);
      const sp = rand(2, 9) * scale;
      const vel = new THREE.Vector3(Math.cos(a) * Math.cos(el) * sp, Math.sin(el) * sp, Math.sin(a) * Math.cos(el) * sp);
      this._spawnSprite({
        tex: this.tex.spark,
        color: 0xffc06a,
        position: pos.clone().add(new THREE.Vector3(0, 0.25, 0)),
        velocity: vel,
        gravity: -9,
        life: rand(0.25, 0.6),
        size: rand(0.1, 0.2) * scale,
        endSize: 0.01,
        opacity: 0.95,
        endOpacity: 0,
        additive: true,
        drag: 0.4,
      });
    }
    // Scorch mark on the ground.
    const scorchMat = new THREE.MeshBasicMaterial({
      map: this.tex.puff,
      color: 0x151310,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
    });
    const scorch = new THREE.Mesh(new THREE.PlaneGeometry(3.2 * scale, 3.2 * scale), scorchMat);
    scorch.rotation.x = -Math.PI / 2;
    scorch.position.set(pos.x, 0.035, pos.z);
    this.scene.add(scorch);
    this.decals.push({ mesh: scorch, mat: scorchMat, life: 25 });
  }

  /** A bang/flash for flashbangs (bright burst, no explosion smoke). */
  bang(pos) {
    const flashMat = new THREE.SpriteMaterial({
      map: this.tex.flash,
      color: 0xfff6e0,
      transparent: true,
      opacity: 1,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const flash = new THREE.Sprite(flashMat);
    flash.position.copy(pos).add(new THREE.Vector3(0, 1.0, 0));
    flash.scale.setScalar(3.0);
    this.scene.add(flash);
    this.flashes.push({ sprite: flash, mat: flashMat, life: 0.28, maxLife: 0.28, maxScale: 13 });

    const light = new THREE.PointLight(0xffffff, 130, 20, 2);
    light.position.copy(pos).add(new THREE.Vector3(0, 1.2, 0));
    this.scene.add(light);
    this.lights.push({ light, life: 0.2, maxLife: 0.2, intensity: 130 });
  }

  /** Add a small muzzle flash sprite in the world (used for bots). */
  muzzleFlash(pos, scale = 0.35) {
    const mat = new THREE.SpriteMaterial({
      map: this.tex.flash,
      color: 0xffd58e,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    });
    const sprite = new THREE.Sprite(mat);
    sprite.position.copy(pos);
    sprite.scale.setScalar(scale);
    this.scene.add(sprite);
    this.flashes.push({ sprite, mat, life: 0.055, maxLife: 0.055, maxScale: scale * 1.7 });
  }

  // ------------------------------------------------------------------ smoke
  spawnSmoke(center, radius = 3.4, life = 15) {
    const group = new THREE.Group();
    const spriteCount = 16;
    const sprites = [];
    for (let i = 0; i < spriteCount; i++) {
      const mat = new THREE.SpriteMaterial({
        map: this.tex.smoke,
        color: 0x918d84,
        transparent: true,
        opacity: 0,
        depthWrite: false,
        depthTest: true,
      });
      const sprite = new THREE.Sprite(mat);
      const a = Math.random() * Math.PI * 2;
      const rr = Math.sqrt(Math.random()) * radius * 0.72;
      const off = new THREE.Vector3(Math.cos(a) * rr, rand(-0.3, 1.6), Math.sin(a) * rr);
      sprite.position.copy(center).add(off);
      const baseScale = rand(2.6, 4.3) * (radius / 3.4);
      sprite.scale.setScalar(0.4);
      sprite.material.rotation = Math.random() * Math.PI * 2;
      sprite.renderOrder = 5;
      group.add(sprite);
      sprites.push({
        sprite,
        mat,
        baseScale,
        offset: off,
        spin: rand(-0.12, 0.12),
        phase: Math.random() * Math.PI * 2,
        drift: new THREE.Vector3(rand(-0.14, 0.14), rand(0.02, 0.12), rand(-0.14, 0.14)),
      });
    }
    this.scene.add(group);
    this.smokes.push({
      group,
      sprites,
      pos: center.clone(),
      radius,
      age: 0,
      life,
      grow: 1.1,
      fade: 3.0,
    });
  }

  /** True while a smoke volume blocks sight between a and b. */
  isLineBlockedBySmoke(a, b) {
    for (const sm of this.smokes) {
      if (sm.age < 0.3) continue;
      const growT = clamp(sm.age / sm.grow, 0, 1);
      const eff = sm.radius * (0.45 + 0.55 * growT);
      const cx = sm.pos.x;
      const cy = sm.pos.y + 1.15;
      const cz = sm.pos.z;
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dz = b.z - a.z;
      const fx = a.x - cx;
      const fy = a.y - cy;
      const fz = a.z - cz;
      const lenSq = dx * dx + dy * dy + dz * dz;
      let t = lenSq > 1e-6 ? -(fx * dx + fy * dy + fz * dz) / lenSq : 0;
      t = clamp(t, 0, 1);
      const px = fx + dx * t;
      const py = fy + dy * t;
      const pz = fz + dz * t;
      if (px * px + py * py + pz * pz < eff * eff) return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    // Tracers
    for (const t of this.tracerPool) {
      if (!t.active) continue;
      t.life -= dt;
      if (t.life <= 0) {
        t.active = false;
        t.line.visible = false;
      } else {
        t.material.opacity = 0.85 * (t.life / t.maxLife);
      }
    }

    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        this.scene.remove(p.sprite);
        p.mat.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.velocity.y += p.gravity * dt;
      if (p.drag > 0) {
        const damp = Math.exp(-p.drag * dt);
        p.velocity.x *= damp;
        p.velocity.z *= damp;
      }
      p.sprite.position.addScaledVector(p.velocity, dt);
      const s = p.size + (p.endSize - p.size) * t;
      p.sprite.scale.setScalar(s);
      p.mat.opacity = p.opacity + (p.endOpacity - p.opacity) * t;
    }

    // Decals
    for (let i = this.decals.length - 1; i >= 0; i--) {
      const d = this.decals[i];
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        d.mat.dispose();
        this.decals.splice(i, 1);
      } else if (d.life < 4) {
        d.mat.opacity = clamp(d.life / 4, 0, 1) * (d.mesh.material.opacity > 0.9 ? 0.95 : 0.65);
      }
    }

    // Flashes
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i];
      f.life -= dt;
      if (f.life <= 0) {
        this.scene.remove(f.sprite);
        f.mat.dispose();
        this.flashes.splice(i, 1);
        continue;
      }
      const t = 1 - f.life / f.maxLife;
      f.mat.opacity = 1 - t;
      const s = f.maxScale * (0.25 + 0.75 * Math.sqrt(t));
      f.sprite.scale.setScalar(s);
    }

    // Point lights
    for (let i = this.lights.length - 1; i >= 0; i--) {
      const l = this.lights[i];
      l.life -= dt;
      if (l.life <= 0) {
        this.scene.remove(l.light);
        l.light.dispose?.();
        this.lights.splice(i, 1);
        continue;
      }
      l.light.intensity = l.intensity * (l.life / l.maxLife);
    }

    // Smoke clouds
    for (let i = this.smokes.length - 1; i >= 0; i--) {
      const sm = this.smokes[i];
      sm.age += dt;
      if (sm.age >= sm.life) {
        this._disposeSmoke(sm);
        this.smokes.splice(i, 1);
        continue;
      }
      const growT = clamp(sm.age / sm.grow, 0, 1);
      const ease = 1 - Math.pow(1 - growT, 3);
      const fadeT = clamp((sm.life - sm.age) / sm.fade, 0, 1);
      for (const sp of sm.sprites) {
        const c = Math.cos(sp.phase) * 0.3 + sp.offset.x * (0.3 + 0.7 * ease);
        const y = sp.offset.y * (0.3 + 0.65 * ease) + Math.sin(sm.age * 0.35 + sp.phase) * 0.06;
        const z = sp.offset.z * (0.3 + 0.7 * ease);
        sp.sprite.position.set(sm.pos.x + c + sp.drift.x * sm.age, sm.pos.y + 1.0 + y + sp.drift.y * sm.age, sm.pos.z + z + sp.drift.z * sm.age);
        const scale = sp.baseScale * (0.25 + 0.75 * ease) * (0.92 + 0.08 * fadeT);
        sp.sprite.scale.setScalar(scale);
        sp.mat.opacity = (0.4 + 0.24 * ease) * fadeT;
        sp.mat.rotation += sp.spin * dt;
      }
    }
  }

  _disposeSmoke(sm) {
    for (const sp of sm.sprites) sp.mat.dispose();
    this.scene.remove(sm.group);
  }

  /** Remove every transient effect (new round / return to menu). */
  reset() {
    for (const t of this.tracerPool) {
      t.active = false;
      t.line.visible = false;
    }
    for (const p of this.particles) {
      this.scene.remove(p.sprite);
      p.mat.dispose();
    }
    this.particles.length = 0;
    for (const d of this.decals) {
      this.scene.remove(d.mesh);
      d.mat.dispose();
    }
    this.decals.length = 0;
    for (const f of this.flashes) {
      this.scene.remove(f.sprite);
      f.mat.dispose();
    }
    this.flashes.length = 0;
    for (const l of this.lights) {
      this.scene.remove(l.light);
      l.light.dispose?.();
    }
    this.lights.length = 0;
    for (const sm of this.smokes) this._disposeSmoke(sm);
    this.smokes.length = 0;
  }
}
