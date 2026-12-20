/**
 * de_dust2 — original procedural canvas textures.
 *
 * Everything here is generated in code at runtime (no network / no image assets).
 * Colours are tuned for a bright, sun-baked North-African town:
 *   sand #d7b77a → #b99862, walls #dcc495 / #c9a977 / #b98d5d,
 *   wood #725233, dark metal #3c3d3e, plus faded teal shutters and blue container.
 *
 * All wall / ground textures tile seamlessly (periodic value-noise base + wrapped
 * features) and are mapped with world-space UVs; fit textures (crates, doors,
 * signs, decals) keep 0..1 UVs.
 */
import * as THREE from 'three';
import { makeMosaic } from './courtyards.js';

/* ------------------------------------------------------------------------- */
/* Small utilities                                                           */
/* ------------------------------------------------------------------------- */

export function hash2(x, y, seed = 0) {
  let h = Math.imul(x | 0, 374761393) + Math.imul(y | 0, 668265263) + Math.imul(seed | 0, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Periodic value noise; lattice wraps every `period` cells → seamless tiles. */
function makePnoise(seed) {
  const w = (i, j, period) => hash2(((i % period) + period) % period, ((j % period) + period) % period, seed);
  return function (x, y, period) {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    const xf = x - xi;
    const yf = y - yi;
    const u = xf * xf * (3 - 2 * xf);
    const v = yf * yf * (3 - 2 * yf);
    const a = w(xi, yi, period);
    const b = w(xi + 1, yi, period);
    const c = w(xi, yi + 1, period);
    const d = w(xi + 1, yi + 1, period);
    return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
  };
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

function clamp255(v) {
  return v < 0 ? 0 : v > 255 ? 255 : v | 0;
}

const rgba = (r, g, b, a = 1) => `rgba(${r | 0},${g | 0},${b | 0},${a})`;
const hex = (s) => {
  const n = parseInt(s.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Fill a canvas with seamless fbm noise between two colours (+ fine grain). */
function fillNoise(ctx, w, h, { seed = 1, period = 4, octaves = 4, gain = 0.5, c0, c1, grain = 8, bias = 0 }) {
  const pn = makePnoise(seed);
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const rng = mulberry32(seed * 977 + 13);
  const [r0, g0, b0] = c0;
  const [r1, g1, b1] = c1;
  for (let y = 0; y < h; y++) {
    const v = y / h;
    for (let x = 0; x < w; x++) {
      const u = x / w;
      let n = 0;
      let amp = 0.55;
      let tot = 0;
      let per = period;
      for (let o = 0; o < octaves; o++) {
        n += amp * pn(u * per, v * per, per);
        tot += amp;
        amp *= gain;
        per *= 2;
      }
      let t = n / tot + bias;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const g = (rng() - 0.5) * grain;
      const i = (y * w + x) * 4;
      d[i] = clamp255(r0 + (r1 - r0) * t + g);
      d[i + 1] = clamp255(g0 + (g1 - g0) * t + g);
      d[i + 2] = clamp255(b0 + (b1 - b0) * t + g);
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
}

/** Draw a soft radial blob. */
function blob(ctx, x, y, r, color, alpha = 0.2) {
  const g = ctx.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, rgba(color[0], color[1], color[2], alpha));
  g.addColorStop(0.65, rgba(color[0], color[1], color[2], alpha * 0.55));
  g.addColorStop(1, rgba(color[0], color[1], color[2], 0));
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(x, y, r, 0, Math.PI * 2);
  ctx.fill();
}

/** Draw a jagged crack polyline. */
function crack(ctx, rng, x, y, len, angle, { color = 'rgba(70,52,32,0.55)', width = 1.6, branch = 0.6 } = {}) {
  ctx.strokeStyle = color;
  ctx.lineWidth = width;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.beginPath();
  let px = x;
  let py = y;
  let a = angle;
  ctx.moveTo(px, py);
  const steps = Math.max(4, Math.round(len / 14));
  for (let i = 0; i < steps; i++) {
    a += (rng() - 0.5) * 0.9;
    px += Math.cos(a) * (len / steps);
    py += Math.sin(a) * (len / steps);
    ctx.lineTo(px, py);
    if (branch > 0 && rng() < 0.18) {
      const bx = px;
      const by = py;
      const ba = a + (rng() < 0.5 ? 0.7 : -0.7);
      ctx.stroke();
      crack(ctx, rng, bx, by, len * 0.35, ba, { color, width: width * 0.7, branch: 0 });
      ctx.beginPath();
      ctx.moveTo(px, py);
    }
  }
  ctx.stroke();
}

/** Wrapped draw: run fn at 9 offsets so features cross tile edges seamlessly. */
function wrapDraw(ctx, size, x, y, radius, fn) {
  for (let ox = -1; ox <= 1; ox++) {
    for (let oy = -1; oy <= 1; oy++) {
      const px = x + ox * size;
      const py = y + oy * size;
      if (px + radius < 0 || px - radius > size || py + radius < 0 || py - radius > size) continue;
      fn(px, py);
    }
  }
}

/* ------------------------------------------------------------------------- */
/* Ground textures                                                           */
/* ------------------------------------------------------------------------- */

function makePaving() {
  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(101);
  // base sand-stone noise
  fillNoise(ctx, S, S, { seed: 11, period: 4, octaves: 4, c0: [219, 187, 126], c1: [178, 146, 94], grain: 10 });

  // flagstone rows with random slab widths, wrapped horizontally
  const rows = [186, 152, 214, 164, 140, 168]; // sum = 1024
  let y = 0;
  const joint = 'rgba(92,70,42,0.82)';
  const hi = 'rgba(246,224,176,0.28)';
  const slabs = [];
  rows.forEach((rh, ri) => {
    let x = -rng() * 120;
    while (x < S) {
      const w = 130 + Math.floor(rng() * 150);
      slabs.push({ x, y, w, h: rh, ri });
      x += w;
    }
    y += rh;
  });
  // sand drifts on joints first
  for (let i = 0; i < 18; i++) {
    const px = rng() * S;
    const py = rng() * S;
    wrapDraw(ctx, S, px, py, 220, (x, yy) => blob(ctx, x, yy, 140 + rng() * 110, [228, 204, 152], 0.26));
  }
  // slabs
  for (const s of slabs) {
    const tint = rng();
    const warm = rng();
    const shade = 0.06 + tint * 0.2;
    wrapDraw(ctx, S, s.x + s.w / 2, s.y + s.h / 2, Math.max(s.w, s.h), (px, py) => {
      const x0 = px - s.w / 2;
      const y0 = py - s.h / 2;
      // per-slab tint
      const col = warm > 0.5 ? [244, 222, 176] : [118, 92, 58];
      ctx.fillStyle = rgba(col[0], col[1], col[2], shade * 0.5);
      ctx.fillRect(x0 + 4, y0 + 4, s.w - 8, s.h - 8);
      // joints
      ctx.strokeStyle = joint;
      ctx.lineWidth = 5;
      ctx.strokeRect(x0 + 2.5, y0 + 2.5, s.w - 5, s.h - 5);
      ctx.strokeStyle = hi;
      ctx.lineWidth = 2;
      ctx.strokeRect(x0 + 6.5, y0 + 6.5, s.w - 13, s.h - 13);
    });
  }
  // cracks, chips & pebbles
  for (let i = 0; i < 26; i++) {
    const px = 40 + rng() * (S - 80);
    const py = 40 + rng() * (S - 80);
    wrapDraw(ctx, S, px, py, 80, (x, yy) => crack(ctx, rng, x, yy, 26 + rng() * 70, rng() * Math.PI * 2, { width: 1.3, color: 'rgba(80,60,36,0.5)' }));
  }
  for (let i = 0; i < 120; i++) {
    const px = rng() * S;
    const py = rng() * S;
    wrapDraw(ctx, S, px, py, 8, (x, yy) => {
      ctx.fillStyle = rng() > 0.4 ? 'rgba(96,78,52,0.4)' : 'rgba(238,220,180,0.45)';
      ctx.beginPath();
      ctx.ellipse(x, yy, 1.2 + rng() * 2.6, 1 + rng() * 1.8, rng() * 3, 0, Math.PI * 2);
      ctx.fill();
    });
  }
  // worn light patches
  for (let i = 0; i < 10; i++) {
    const px = rng() * S;
    const py = rng() * S;
    wrapDraw(ctx, S, px, py, 240, (x, yy) => blob(ctx, x, yy, 120 + rng() * 100, [242, 224, 184], 0.13));
  }
  // fine sand scattered over joints
  for (let i = 0; i < 28; i++) {
    const px = rng() * S;
    const py = rng() * S;
    wrapDraw(ctx, S, px, py, 140, (x, yy) => blob(ctx, x, yy, 60 + rng() * 70, [226, 202, 150], 0.2));
  }
  return c;
}

function makeSitePaving() {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(202);
  fillNoise(ctx, S, S, { seed: 21, period: 3, octaves: 3, c0: [214, 190, 140], c1: [168, 146, 104], grain: 9 });
  // large worn flagstones
  const rows = [128, 96, 144, 144];
  let y = 0;
  rows.forEach((rh, ri) => {
    let x = ri % 2 === 0 ? -30 : -110;
    while (x < S) {
      const w = 140 + Math.floor(rng() * 110);
      const x0 = x + 4;
      const y0 = y + 4;
      const t = rng();
      ctx.fillStyle = t > 0.5 ? 'rgba(236,214,168,0.16)' : 'rgba(102,82,54,0.16)';
      ctx.fillRect(x0, y0, w - 8, rh - 8);
      ctx.strokeStyle = 'rgba(88,68,42,0.75)';
      ctx.lineWidth = 4;
      ctx.strokeRect(x0, y0, w - 8, rh - 8);
      ctx.strokeStyle = 'rgba(250,232,196,0.22)';
      ctx.lineWidth = 1.6;
      ctx.strokeRect(x0 + 4, y0 + 4, w - 16, rh - 16);
      x += w;
    }
    y += rh;
  });
  for (let i = 0; i < 20; i++) {
    const px = 30 + rng() * (S - 60);
    const py = 30 + rng() * (S - 60);
    blob(ctx, px, py, 50 + rng() * 60, rng() > 0.5 ? [242, 224, 184] : [120, 98, 64], 0.14);
  }
  for (let i = 0; i < 10; i++) {
    crack(ctx, rng, 40 + rng() * (S - 80), 40 + rng() * (S - 80), 24 + rng() * 46, rng() * 6.28, { width: 1.1 });
  }
  for (let i = 0; i < 40; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(100,82,54,0.45)' : 'rgba(244,228,190,0.4)';
    ctx.beginPath();
    ctx.ellipse(rng() * S, rng() * S, 1 + rng() * 2, 1 + rng() * 1.5, rng() * 3, 0, 6.28);
    ctx.fill();
  }
  // dark wear ring hint at centre of tile
  blob(ctx, S * 0.5, S * 0.5, S * 0.36, [120, 100, 68], 0.1);
  return c;
}

function makeTunnelFloor() {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(303);
  fillNoise(ctx, S, S, { seed: 31, period: 4, octaves: 4, c0: [156, 131, 90], c1: [108, 88, 58], grain: 11 });
  const rows = [96, 120, 104, 96, 96];
  let y = 0;
  rows.forEach((rh, ri) => {
    let x = -rng() * 100;
    while (x < S) {
      const w = 90 + Math.floor(rng() * 90);
      const t = rng();
      ctx.fillStyle = t > 0.5 ? 'rgba(196,170,120,0.15)' : 'rgba(58,46,30,0.22)';
      ctx.fillRect(x + 3, y + 3, w - 6, rh - 6);
      ctx.strokeStyle = 'rgba(46,36,22,0.8)';
      ctx.lineWidth = 4;
      ctx.strokeRect(x + 2, y + 2, w - 4, rh - 4);
      ctx.strokeStyle = 'rgba(210,184,136,0.16)';
      ctx.lineWidth = 1.4;
      ctx.strokeRect(x + 5, y + 5, w - 10, rh - 10);
      x += w;
    }
    y += rh;
  });
  // dust & damp
  for (let i = 0; i < 16; i++) {
    blob(ctx, rng() * S, rng() * S, 50 + rng() * 70, rng() > 0.45 ? [190, 164, 116] : [62, 50, 32], 0.2);
  }
  for (let i = 0; i < 14; i++) crack(ctx, rng, 30 + rng() * (S - 60), 30 + rng() * (S - 60), 20 + rng() * 45, rng() * 6.28, { width: 1.1, color: 'rgba(40,30,18,0.55)' });
  // bottom grime
  const g = ctx.createLinearGradient(0, S * 0.72, 0, S);
  g.addColorStop(0, 'rgba(46,36,22,0)');
  g.addColorStop(1, 'rgba(46,36,22,0.32)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return c;
}

/* ------------------------------------------------------------------------- */
/* Plaster / brick wall textures                                             */
/* ------------------------------------------------------------------------- */

/** Draw an irregular exposed-brick patch with rough, stepped plaster edges. */
function brickPatch(ctx, rng, x, y, w, h, palette, mortar, bw = 44, bh = 20) {
  ctx.save();
  // jagged rectangle outline (mostly straight edges with small chips)
  const pts = [];
  const per = [
    [-w / 2, -h / 2, w, 0],
    [w / 2, -h / 2, 0, h],
    [w / 2, h / 2, -w, 0],
    [-w / 2, h / 2, 0, -h],
  ];
  const steps = 7;
  for (const [sx, sy, ex, ey] of per) {
    for (let i = 0; i < steps; i++) {
      const t = i / steps;
      const j = (rng() - 0.5) * Math.min(16, Math.min(w, h) * 0.22);
      const nx = ey !== 0 ? 1 : 0;
      const ny = ex !== 0 ? 1 : 0;
      pts.push([x + sx + ex * t + nx * j, y + sy + ey * t + ny * j]);
    }
  }
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.closePath();
  ctx.clip();
  ctx.fillStyle = mortar;
  ctx.fillRect(x - w, y - h, w * 2, h * 2);
  let row = 0;
  for (let yy = y - h / 2 - bh; yy < y + h / 2 + bh; yy += bh, row++) {
    const off = row % 2 ? bw / 2 : 0;
    for (let xx = x - w / 2 - off - bw; xx < x + w / 2 + bw; xx += bw) {
      const col = palette[Math.floor(rng() * palette.length)];
      const jitter = (rng() - 0.5) * 16;
      ctx.fillStyle = rgba(col[0] + jitter, col[1] + jitter * 0.85, col[2] + jitter * 0.65, 1);
      ctx.fillRect(xx + 2.5, yy + 2.5, bw - 5, bh - 5);
      // worn top highlight and dark under-edge on each brick
      ctx.fillStyle = 'rgba(248,224,180,0.14)';
      ctx.fillRect(xx + 3.5, yy + 3, bw - 7, 2.5);
      ctx.fillStyle = 'rgba(44,30,16,0.18)';
      ctx.fillRect(xx + 3.5, yy + bh - 6, bw - 7, 3);
      // occasional eroded brick face
      if (rng() < 0.16) {
        ctx.fillStyle = rgba(mortar[0] || 200, mortar[1] || 178, mortar[2] || 140, 0.4);
        ctx.fillRect(xx + 6 + rng() * 8, yy + 6, bw * 0.4, bh * 0.35);
      }
    }
  }
  // soot / damp inside the patch
  const g = ctx.createLinearGradient(x, y - h / 2, x, y + h / 2);
  g.addColorStop(0, 'rgba(60,42,22,0.18)');
  g.addColorStop(0.45, 'rgba(60,42,22,0)');
  g.addColorStop(1, 'rgba(60,42,22,0.12)');
  ctx.fillStyle = g;
  ctx.fillRect(x - w, y - h, w * 2, h * 2);
  ctx.restore();

  // chipped plaster rim: small body-coloured flakes biting into the patch edge
  for (let k = 0; k < 14; k++) {
    const side = Math.floor(rng() * 4);
    let px;
    let py;
    if (side === 0) {
      px = x - w / 2 + rng() * w;
      py = y - h / 2 + (rng() - 0.5) * 8;
    } else if (side === 1) {
      px = x - w / 2 + rng() * w;
      py = y + h / 2 + (rng() - 0.5) * 8;
    } else if (side === 2) {
      px = x - w / 2 + (rng() - 0.5) * 8;
      py = y - h / 2 + rng() * h;
    } else {
      px = x + w / 2 + (rng() - 0.5) * 8;
      py = y - h / 2 + rng() * h;
    }
    const r = 5 + rng() * 10;
    ctx.fillStyle = rgba(opts_plaster_hi[0], opts_plaster_hi[1], opts_plaster_hi[2], 0.92);
    ctx.beginPath();
    ctx.ellipse(px, py, r * 1.3, r * 0.8, rng() * 3, 0, 6.28);
    ctx.fill();
  }
}

// shared scratch colours for plaster flake rims (set by makePlaster before use)
let opts_plaster_hi = [224, 202, 158];

function makePlaster(opts) {
  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(opts.seed * 31 + 7);
  opts_plaster_hi = opts.flake || opts.hi;
  fillNoise(ctx, S, S, { seed: opts.seed, period: 3, octaves: 4, gain: 0.52, c0: opts.c0, c1: opts.c1, grain: 11, bias: opts.bias || 0 });

  // large, very soft tonal washes (sun-bleached vs. deeper ochre)
  for (let i = 0; i < 12; i++) {
    blob(ctx, 100 + rng() * (S - 200), 100 + rng() * (S - 200), 130 + rng() * 190, rng() > 0.5 ? opts.hi : opts.lo, 0.1 + rng() * 0.09);
  }
  // hand-trowelled plaster mottling: many tiny translucent patches
  for (let i = 0; i < 420; i++) {
    const px = 20 + rng() * (S - 40);
    const py = 20 + rng() * (S - 40);
    const light = rng() > 0.48;
    const col = light ? opts.hi : opts.lo;
    ctx.fillStyle = rgba(col[0], col[1], col[2], 0.035 + rng() * 0.055);
    ctx.beginPath();
    ctx.ellipse(px, py, 10 + rng() * 44, 5 + rng() * 20, rng() * 3.14, 0, 6.28);
    ctx.fill();
  }

  // irregular repair patches (large, subtle, hand-floated plaster)
  const nPatches = opts.patches ?? 3;
  for (let i = 0; i < nPatches; i++) {
    const px = 110 + rng() * (S - 260);
    const py = 90 + rng() * (S - 280);
    const pw = 130 + rng() * 170;
    const ph = 100 + rng() * 150;
    const pts = [];
    const n = 10;
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2;
      const rx = (pw / 2) * (0.78 + rng() * 0.34);
      const ry = (ph / 2) * (0.78 + rng() * 0.34);
      pts.push([px + Math.cos(a) * rx, py + Math.sin(a) * ry]);
    }
    ctx.save();
    ctx.globalAlpha = 0.16 + rng() * 0.14;
    ctx.fillStyle = rng() > 0.5 ? opts.patchA : opts.patchB;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < n; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
    // subtle trowel edge on one side
    ctx.strokeStyle = 'rgba(90,68,42,0.13)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < 5; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.stroke();
  }

  // exposed brick patches
  const bricks = opts.brickPatches ?? [];
  for (const bp of bricks) {
    brickPatch(ctx, rng, bp.x, bp.y, bp.w, bp.h, bp.palette || opts.brickPalette, bp.mortar || opts.mortar, bp.bw || 42, bp.bh || 19);
  }

  // small chipped spots revealing a brick or two (rectangular, no round dots)
  for (let i = 0; i < (opts.chips ?? 6); i++) {
    const px = 70 + rng() * (S - 140);
    const py = 70 + rng() * (S - 140);
    const col = opts.brickPalette[Math.floor(rng() * opts.brickPalette.length)];
    const w = 14 + rng() * 26;
    const h = 8 + rng() * 12;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate((rng() - 0.5) * 0.5);
    ctx.fillStyle = rgba(col[0], col[1], col[2], 0.9);
    ctx.beginPath();
    ctx.roundRect(-w / 2, -h / 2, w, h, 2.5);
    ctx.fill();
    ctx.fillStyle = 'rgba(50,34,18,0.22)';
    ctx.fillRect(-w / 2 + 1, h / 2 - 3, w - 2, 2.5);
    ctx.restore();
  }

  // cracks
  for (let i = 0; i < (opts.cracks ?? 6); i++) {
    crack(ctx, rng, 80 + rng() * (S - 160), 60 + rng() * (S - 160), 70 + rng() * 160, rng() * 6.28, {
      width: 1.1 + rng() * 1.0,
      color: 'rgba(72,54,34,0.42)',
      branch: 0.7,
    });
  }
  // vertical water streaks running down from the upper wall
  for (let i = 0; i < (opts.streaks ?? 6); i++) {
    const px = 60 + rng() * (S - 120);
    const len = 140 + rng() * 320;
    const g = ctx.createLinearGradient(px, 0, px, len);
    g.addColorStop(0, 'rgba(96,76,48,0.0)');
    g.addColorStop(0.22, `rgba(96,76,48,${0.09 + rng() * 0.1})`);
    g.addColorStop(1, 'rgba(96,76,48,0)');
    ctx.fillStyle = g;
    ctx.fillRect(px, 0, 10 + rng() * 26, len);
  }
  // bottom grime band (texture v=0 sits at ground level)
  const bg = ctx.createLinearGradient(0, S, 0, S - 150);
  bg.addColorStop(0, 'rgba(82,62,38,0.36)');
  bg.addColorStop(0.45, 'rgba(82,62,38,0.13)');
  bg.addColorStop(1, 'rgba(82,62,38,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, S - 150, S, 150);
  // faint top dirt
  const tg = ctx.createLinearGradient(0, 0, 0, 70);
  tg.addColorStop(0, 'rgba(84,64,40,0.2)');
  tg.addColorStop(1, 'rgba(84,64,40,0)');
  ctx.fillStyle = tg;
  ctx.fillRect(0, 0, S, 70);
  return c;
}

function makePlasterLight() {
  return makePlaster({
    seed: 41,
    c0: [228, 206, 160],
    c1: [194, 170, 124],
    hi: [244, 228, 192],
    lo: [170, 142, 98],
    flake: [228, 206, 160],
    patchA: '#efe0bc',
    patchB: '#d6bd92',
    patches: 3,
    brickPalette: [
      [176, 124, 82],
      [160, 110, 72],
      [188, 138, 94],
      [150, 102, 66],
    ],
    mortar: '#d3bb90',
    brickPatches: [
      { x: 250, y: 770, w: 190, h: 96 },
      { x: 790, y: 470, w: 150, h: 82 },
    ],
    chips: 7,
    cracks: 7,
    streaks: 6,
  });
}

function makePlasterWarm() {
  return makePlaster({
    seed: 47,
    c0: [216, 184, 134],
    c1: [176, 144, 98],
    hi: [236, 210, 166],
    lo: [148, 116, 76],
    flake: [212, 180, 130],
    patchA: '#e2c696',
    patchB: '#c4a272',
    patches: 3,
    brickPalette: [
      [172, 120, 78],
      [154, 104, 66],
      [186, 134, 88],
      [140, 94, 58],
    ],
    mortar: '#c6ab7e',
    brickPatches: [
      { x: 760, y: 800, w: 180, h: 88 },
      { x: 220, y: 260, w: 160, h: 90 },
    ],
    chips: 8,
    cracks: 8,
    streaks: 7,
  });
}

function makePlasterDeep() {
  return makePlaster({
    seed: 53,
    c0: [200, 162, 110],
    c1: [154, 120, 80],
    hi: [224, 194, 148],
    lo: [124, 94, 58],
    flake: [196, 158, 106],
    patchA: '#d9c59c',
    patchB: '#b28a58',
    patches: 4,
    brickPalette: [
      [160, 110, 68],
      [144, 96, 58],
      [176, 126, 80],
      [128, 84, 50],
    ],
    mortar: '#b49466',
    brickPatches: [
      { x: 300, y: 730, w: 200, h: 110 },
      { x: 810, y: 340, w: 160, h: 92 },
      { x: 140, y: 500, w: 130, h: 70 },
    ],
    chips: 10,
    cracks: 9,
    streaks: 8,
    bias: -0.04,
  });
}

function makeMudBrick() {
  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(404);
  fillNoise(ctx, S, S, { seed: 61, period: 4, octaves: 3, c0: [166, 138, 96], c1: [138, 110, 74], grain: 10 });
  const palette = [
    [194, 154, 102],
    [182, 142, 90],
    [202, 164, 112],
    [172, 132, 82],
    [186, 148, 96],
    [162, 124, 78],
    [176, 140, 90],
    [198, 160, 106],
  ];
  const rows = 20;
  const rowH = S / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const n = 6 + (r % 3 === 0 ? 0 : r % 3 === 1 ? 1 : 0) + (rng() > 0.72 ? 1 : 0);
    const bw = S / n;
    const off = rng() * bw;
    for (let k = 0; k < n + 1; k++) {
      const x = k * bw - off;
      const col = palette[Math.floor(rng() * palette.length)];
      const jit = (rng() - 0.5) * 16;
      const rr = () => (rng() - 0.5) * 12;
      wrapDraw(ctx, S, x + bw / 2, y + rowH / 2, bw, (px, py) => {
        ctx.fillStyle = rgba(col[0] + jit, col[1] + jit * 0.85, col[2] + jit * 0.65, 1);
        ctx.beginPath();
        ctx.roundRect(px - bw / 2 + 3 + rr(), py - rowH / 2 + 3 + rr(), bw - 7, rowH - 7, 4);
        ctx.fill();
        // light top edge, shadow bottom
        ctx.fillStyle = 'rgba(255,238,200,0.14)';
        ctx.fillRect(px - bw / 2 + 5, py - rowH / 2 + 4, bw - 12, 3);
        ctx.fillStyle = 'rgba(50,36,20,0.24)';
        ctx.fillRect(px - bw / 2 + 5, py + rowH / 2 - 9, bw - 12, 4);
      });
    }
    // mortar shadow line
    ctx.fillStyle = 'rgba(74,56,34,0.32)';
    ctx.fillRect(0, y - 2, S, 4);
  }
  // whitewash remnants / plaster wash patches
  for (let i = 0; i < 6; i++) {
    const px = 100 + rng() * (S - 200);
    const py = 100 + rng() * (S - 200);
    blob(ctx, px, py, 90 + rng() * 110, [226, 210, 176], 0.2 + rng() * 0.12);
  }
  // wear, straw, cracks
  for (let i = 0; i < 16; i++) blob(ctx, 60 + rng() * (S - 120), 60 + rng() * (S - 120), 40 + rng() * 70, rng() > 0.5 ? [92, 72, 44] : [228, 200, 148], 0.14);
  for (let i = 0; i < 10; i++) crack(ctx, rng, 60 + rng() * (S - 120), 60 + rng() * (S - 120), 40 + rng() * 100, rng() * 6.28, { width: 1.2, color: 'rgba(62,46,26,0.5)' });
  ctx.strokeStyle = 'rgba(228, 204, 150, 0.4)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 90; i++) {
    const px = rng() * S;
    const py = rng() * S;
    const a = rng() * 6.28;
    ctx.beginPath();
    ctx.moveTo(px, py);
    ctx.lineTo(px + Math.cos(a) * (4 + rng() * 9), py + Math.sin(a) * (4 + rng() * 9));
    ctx.stroke();
  }
  // bottom grime
  const bg = ctx.createLinearGradient(0, S, 0, S - 140);
  bg.addColorStop(0, 'rgba(66,48,28,0.34)');
  bg.addColorStop(1, 'rgba(66,48,28,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, S - 140, S, 140);
  return c;
}

function makeTunnelBrick() {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(505);
  fillNoise(ctx, S, S, { seed: 71, period: 4, octaves: 3, c0: [88, 72, 50], c1: [62, 50, 34], grain: 9 });
  const palette = [
    [158, 128, 86],
    [142, 112, 72],
    [168, 138, 94],
    [128, 100, 64],
    [150, 120, 80],
    [136, 106, 68],
  ];
  const rows = 8;
  const rowH = S / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const n = 5 + (r % 2);
    const bw = S / n;
    const off = rng() * bw;
    for (let k = 0; k < n + 1; k++) {
      const x = k * bw - off;
      const col = palette[Math.floor(rng() * palette.length)];
      const jit = (rng() - 0.5) * 14;
      wrapDraw(ctx, S, x + bw / 2, y + rowH / 2, bw, (px, py) => {
        ctx.fillStyle = rgba(col[0] + jit, col[1] + jit * 0.85, col[2] + jit * 0.65, 1);
        ctx.beginPath();
        ctx.roundRect(px - bw / 2 + 4 + (rng() - 0.5) * 8, py - rowH / 2 + 4 + (rng() - 0.5) * 6, bw - 9, rowH - 9, 5);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,232,190,0.12)';
        ctx.fillRect(px - bw / 2 + 7, py - rowH / 2 + 6, bw - 15, 3);
        ctx.fillStyle = 'rgba(32,24,14,0.32)';
        ctx.fillRect(px - bw / 2 + 7, py + rowH / 2 - 11, bw - 15, 4);
      });
    }
    ctx.fillStyle = 'rgba(34,26,16,0.5)';
    ctx.fillRect(0, y - 2, S, 5);
  }
  // damp / dust
  for (let i = 0; i < 16; i++) blob(ctx, rng() * S, rng() * S, 40 + rng() * 70, rng() > 0.5 ? [52, 42, 28] : [176, 150, 106], 0.22);
  for (let i = 0; i < 8; i++) crack(ctx, rng, 30 + rng() * (S - 60), 30 + rng() * (S - 60), 24 + rng() * 60, rng() * 6.28, { width: 1.2, color: 'rgba(30,22,12,0.6)' });
  // strong bottom damp
  const bg = ctx.createLinearGradient(0, S, 0, S - 150);
  bg.addColorStop(0, 'rgba(28,22,14,0.5)');
  bg.addColorStop(0.5, 'rgba(28,22,14,0.18)');
  bg.addColorStop(1, 'rgba(28,22,14,0)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, S - 150, S, 150);
  return c;
}

function makeTunnelStone() {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(606);
  fillNoise(ctx, S, S, { seed: 81, period: 3, octaves: 3, c0: [150, 122, 82], c1: [112, 90, 58], grain: 9 });
  const palette = [
    [180, 150, 104],
    [164, 136, 92],
    [192, 162, 114],
    [150, 124, 82],
    [172, 144, 98],
  ];
  const rows = 7;
  const rowH = S / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const n = 3 + (r % 2);
    const bw = S / n;
    const off = rng() * bw;
    for (let k = 0; k < n + 1; k++) {
      const x = k * bw - off;
      const col = palette[Math.floor(rng() * palette.length)];
      const jit = (rng() - 0.5) * 12;
      wrapDraw(ctx, S, x + bw / 2, y + rowH / 2, bw, (px, py) => {
        ctx.fillStyle = rgba(col[0] + jit, col[1] + jit * 0.85, col[2] + jit * 0.65, 1);
        ctx.beginPath();
        ctx.roundRect(px - bw / 2 + 4, py - rowH / 2 + 4, bw - 8, rowH - 8, 5);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,240,204,0.16)';
        ctx.fillRect(px - bw / 2 + 7, py - rowH / 2 + 6, bw - 14, 4);
        ctx.fillStyle = 'rgba(40,30,16,0.3)';
        ctx.fillRect(px - bw / 2 + 7, py + rowH / 2 - 11, bw - 14, 5);
      });
    }
    ctx.fillStyle = 'rgba(42,32,18,0.55)';
    ctx.fillRect(0, y - 2, S, 5);
  }
  for (let i = 0; i < 12; i++) blob(ctx, rng() * S, rng() * S, 40 + rng() * 60, rng() > 0.5 ? [64, 50, 30] : [204, 178, 130], 0.18);
  for (let i = 0; i < 6; i++) crack(ctx, rng, 40 + rng() * (S - 80), 40 + rng() * (S - 80), 20 + rng() * 44, rng() * 6.28, { width: 1.1, color: 'rgba(36,26,14,0.55)' });
  return c;
}

function makeStoneTrim() {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(707);
  fillNoise(ctx, S, S, { seed: 91, period: 3, octaves: 3, c0: [226, 201, 152], c1: [192, 164, 116], grain: 8 });
  const palette = [
    [232, 208, 162],
    [216, 190, 142],
    [222, 196, 148],
    [204, 178, 130],
    [212, 186, 138],
  ];
  const rows = 7;
  const rowH = S / rows;
  for (let r = 0; r < rows; r++) {
    const y = r * rowH;
    const n = 3 + (r % 2);
    const bw = S / n;
    const off = rng() * bw;
    for (let k = 0; k < n + 1; k++) {
      const x = k * bw - off;
      const col = palette[Math.floor(rng() * palette.length)];
      const jit = (rng() - 0.5) * 10;
      wrapDraw(ctx, S, x + bw / 2, y + rowH / 2, bw, (px, py) => {
        ctx.fillStyle = rgba(col[0] + jit, col[1] + jit * 0.9, col[2] + jit * 0.7, 1);
        ctx.beginPath();
        ctx.roundRect(px - bw / 2 + 3, py - rowH / 2 + 3, bw - 7, rowH - 7, 4);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,246,220,0.2)';
        ctx.fillRect(px - bw / 2 + 6, py - rowH / 2 + 5, bw - 12, 3);
        ctx.fillStyle = 'rgba(94,72,42,0.28)';
        ctx.fillRect(px - bw / 2 + 6, py + rowH / 2 - 9, bw - 12, 4);
      });
    }
    ctx.fillStyle = 'rgba(104,82,50,0.42)';
    ctx.fillRect(0, y - 2, S, 4);
  }
  // erosion & dust
  for (let i = 0; i < 14; i++) blob(ctx, rng() * S, rng() * S, 30 + rng() * 60, rng() > 0.5 ? [244, 226, 186] : [146, 118, 78], 0.16);
  for (let i = 0; i < 6; i++) crack(ctx, rng, 40 + rng() * (S - 80), 40 + rng() * (S - 80), 18 + rng() * 36, rng() * 6.28, { width: 1, color: 'rgba(96,74,42,0.45)' });
  return c;
}

function makeRoofTile() {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(808);
  fillNoise(ctx, S, S, { seed: 101, period: 3, octaves: 3, c0: [154, 92, 56], c1: [104, 60, 36], grain: 9 });
  const pal = [
    [186, 108, 66],
    [204, 126, 80],
    [166, 92, 54],
    [214, 138, 90],
    [152, 84, 50],
    [176, 100, 60],
  ];
  const tw = 32;
  const th = 32;
  for (let r = 0; r < S / th; r++) {
    const y = r * th;
    const off = r % 2 ? tw / 2 : 0;
    for (let k = -1; k < S / tw + 1; k++) {
      const x = k * tw + off;
      const col = pal[Math.floor(rng() * pal.length)];
      const jit = (rng() - 0.5) * 12;
      wrapDraw(ctx, S, x + tw / 2, y + th / 2, tw, (px, py) => {
        const g = ctx.createLinearGradient(px - tw / 2, 0, px + tw / 2, 0);
        g.addColorStop(0, rgba(col[0] * 0.62 + jit, col[1] * 0.62 + jit, col[2] * 0.62 + jit, 1));
        g.addColorStop(0.42, rgba(col[0] + jit, col[1] + jit, col[2] + jit, 1));
        g.addColorStop(0.75, rgba(col[0] * 1.08 + jit, col[1] * 1.08 + jit, col[2] * 1.08 + jit, 1));
        g.addColorStop(1, rgba(col[0] * 0.6 + jit, col[1] * 0.6 + jit, col[2] * 0.6 + jit, 1));
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.roundRect(px - tw / 2 + 1, py - th / 2 - 2, tw - 2, th + 2, 7);
        ctx.fill();
      });
    }
    ctx.fillStyle = 'rgba(52,30,16,0.4)';
    ctx.fillRect(0, y + th - 4, S, 5);
  }
  for (let i = 0; i < 10; i++) blob(ctx, rng() * S, rng() * S, 30 + rng() * 50, rng() > 0.5 ? [98, 78, 46] : [228, 176, 122], 0.18);
  return c;
}

/* ------------------------------------------------------------------------- */
/* Wood, doors, crates                                                       */
/* ------------------------------------------------------------------------- */

function woodGrain(ctx, rng, x, y, w, h, color, alpha = 0.35, lines = 7) {
  ctx.strokeStyle = rgba(color[0], color[1], color[2], alpha);
  ctx.lineWidth = 1.1;
  for (let l = 0; l < lines; l++) {
    let px = x;
    let py = y + (l + 0.5) * (h / lines) + (rng() - 0.5) * 5;
    ctx.beginPath();
    ctx.moveTo(px, py);
    while (px < x + w) {
      px += 10 + rng() * 26;
      py += (rng() - 0.5) * 3.2;
      ctx.lineTo(Math.min(px, x + w), py);
    }
    ctx.stroke();
  }
}

function makeWood() {
  // horizontal timber boards (for lintels, beams, tables, struts)
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(909);
  fillNoise(ctx, S, S, { seed: 111, period: 4, octaves: 3, c0: [154, 112, 70], c1: [104, 74, 44], grain: 10 });
  const rows = 5;
  for (let r = 0; r < rows; r++) {
    const y = (r * S) / rows;
    const h = S / rows;
    ctx.fillStyle = r % 2 ? 'rgba(60,40,22,0.16)' : 'rgba(220,180,124,0.1)';
    ctx.fillRect(0, y, S, h);
    ctx.fillStyle = 'rgba(40,26,14,0.72)';
    ctx.fillRect(0, y, S, 4);
    ctx.fillStyle = 'rgba(242,214,164,0.2)';
    ctx.fillRect(0, y + 4, S, 2);
    woodGrain(ctx, rng, 0, y + 6, S, h - 10, [56, 38, 20], 0.32, 6);
  }
  // knots
  for (let i = 0; i < 7; i++) {
    const x = 30 + rng() * (S - 60);
    const y = 30 + rng() * (S - 60);
    ctx.strokeStyle = 'rgba(54,36,18,0.55)';
    for (let k = 0; k < 4; k++) {
      ctx.lineWidth = 2 - k * 0.35;
      ctx.beginPath();
      ctx.ellipse(x, y, 4 + k * 4, 2.5 + k * 2.4, 0.3, 0, 6.28);
      ctx.stroke();
    }
  }
  // nails
  for (let i = 0; i < 14; i++) {
    const x = 20 + rng() * (S - 40);
    const y = 20 + rng() * (S - 40);
    ctx.fillStyle = 'rgba(44,40,36,0.8)';
    ctx.beginPath();
    ctx.arc(x, y, 2.6, 0, 6.28);
    ctx.fill();
    ctx.fillStyle = 'rgba(210,200,180,0.35)';
    ctx.beginPath();
    ctx.arc(x - 0.8, y - 0.8, 1, 0, 6.28);
    ctx.fill();
  }
  // wear/bleach
  for (let i = 0; i < 8; i++) blob(ctx, rng() * S, rng() * S, 40 + rng() * 60, [214, 178, 126], 0.13);
  return c;
}

function makeWoodDark() {
  // vertical planks / posts
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(910);
  fillNoise(ctx, S, S, { seed: 121, period: 4, octaves: 3, c0: [112, 82, 52], c1: [70, 50, 30], grain: 10 });
  const cols = 5;
  for (let k = 0; k < cols; k++) {
    const x = (k * S) / cols;
    const w = S / cols;
    ctx.fillStyle = k % 2 ? 'rgba(36,24,12,0.18)' : 'rgba(196,158,106,0.1)';
    ctx.fillRect(x, 0, w, S);
    ctx.fillStyle = 'rgba(30,20,10,0.72)';
    ctx.fillRect(x, 0, 4, S);
    ctx.fillStyle = 'rgba(224,192,144,0.18)';
    ctx.fillRect(x + 4, 0, 2, S);
    // vertical grain
    ctx.strokeStyle = 'rgba(42,28,14,0.3)';
    ctx.lineWidth = 1.1;
    for (let l = 0; l < 6; l++) {
      let px = x + 8 + rng() * (w - 16);
      let py = 0;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      while (py < S) {
        py += 14 + rng() * 30;
        px += (rng() - 0.5) * 4;
        ctx.lineTo(px, Math.min(py, S));
      }
      ctx.stroke();
    }
  }
  for (let i = 0; i < 8; i++) blob(ctx, rng() * S, rng() * S, 40 + rng() * 60, [184, 148, 98], 0.12);
  return c;
}

function makeDoorWood() {
  // fit-UV door leaf: vertical planks, frame, iron straps, ring handle, wear
  const W = 384;
  const H = 640;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const rng = mulberry32(1001);
  fillNoise(ctx, W, H, { seed: 131, period: 3, octaves: 3, c0: [118, 84, 52], c1: [74, 54, 32], grain: 10 });
  const planks = 5;
  const pw = W / planks;
  for (let k = 0; k < planks; k++) {
    const x = k * pw;
    ctx.fillStyle = k % 2 ? 'rgba(36,24,12,0.14)' : 'rgba(208,170,116,0.1)';
    ctx.fillRect(x, 0, pw, H);
    // seams
    ctx.fillStyle = 'rgba(24,16,8,0.78)';
    ctx.fillRect(x, 0, 4, H);
    ctx.fillStyle = 'rgba(226,194,148,0.2)';
    ctx.fillRect(x + 4, 0, 2, H);
    // vertical grain
    ctx.strokeStyle = 'rgba(46,30,16,0.32)';
    ctx.lineWidth = 1.2;
    for (let l = 0; l < 9; l++) {
      let px = x + 9 + rng() * (pw - 18);
      let py = 0;
      ctx.beginPath();
      ctx.moveTo(px, 0);
      while (py < H) {
        py += 16 + rng() * 36;
        px += (rng() - 0.5) * 4;
        ctx.lineTo(px, Math.min(py, H));
      }
      ctx.stroke();
    }
  }
  // frame border
  ctx.strokeStyle = 'rgba(38,26,14,0.8)';
  ctx.lineWidth = 22;
  ctx.strokeRect(11, 11, W - 22, H - 22);
  ctx.strokeStyle = 'rgba(202,166,114,0.22)';
  ctx.lineWidth = 4;
  ctx.strokeRect(24, 24, W - 48, H - 48);
  // iron straps
  const strap = (y) => {
    ctx.fillStyle = '#3b3731';
    ctx.fillRect(18, y, W - 36, 34);
    ctx.fillStyle = 'rgba(210,200,180,0.22)';
    ctx.fillRect(18, y + 2, W - 36, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(18, y + 29, W - 36, 5);
    // rivets
    for (let x = 44; x < W - 30; x += 48) {
      ctx.fillStyle = '#6b655b';
      ctx.beginPath();
      ctx.arc(x, y + 17, 6, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,245,220,0.4)';
      ctx.beginPath();
      ctx.arc(x - 1.6, y + 15.4, 2.2, 0, 6.28);
      ctx.fill();
    }
    // rust bleed
    const g = ctx.createLinearGradient(0, y + 34, 0, y + 82);
    g.addColorStop(0, 'rgba(128,70,32,0.4)');
    g.addColorStop(1, 'rgba(128,70,32,0)');
    ctx.fillStyle = g;
    ctx.fillRect(30, y + 34, W - 60, 48);
  };
  strap(100);
  strap(H - 200);
  // ring handle
  const hx = W - 86;
  const hy = H * 0.52;
  ctx.fillStyle = '#35322c';
  ctx.beginPath();
  ctx.arc(hx, hy - 22, 16, 0, 6.28);
  ctx.fill();
  ctx.strokeStyle = '#2f2c27';
  ctx.lineWidth = 11;
  ctx.beginPath();
  ctx.arc(hx, hy + 12, 27, 0, 6.28);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(228,214,184,0.4)';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.arc(hx - 2, hy + 9, 26, Math.PI * 0.9, Math.PI * 1.7);
  ctx.stroke();
  // wear & kicked bottom
  for (let i = 0; i < 14; i++) blob(ctx, rng() * W, rng() * H, 30 + rng() * 60, rng() > 0.5 ? [206, 172, 122] : [28, 20, 10], 0.14);
  const foot = ctx.createLinearGradient(0, H - 110, 0, H);
  foot.addColorStop(0, 'rgba(40,28,14,0)');
  foot.addColorStop(1, 'rgba(40,28,14,0.55)');
  ctx.fillStyle = foot;
  ctx.fillRect(0, H - 110, W, 110);
  // scratches
  ctx.strokeStyle = 'rgba(224,196,150,0.28)';
  ctx.lineWidth = 1.5;
  for (let i = 0; i < 20; i++) {
    const x = rng() * W;
    const y = rng() * H;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 50, y + (rng() - 0.5) * 16);
    ctx.stroke();
  }
  return c;
}

function makeShutter(painted) {
  const W = 128;
  const H = 384;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const rng = mulberry32(painted ? 1102 : 1101);
  fillNoise(ctx, W, H, { seed: painted ? 141 : 142, period: 3, octaves: 3, c0: painted ? [72, 130, 140] : [124, 90, 56], c1: painted ? [46, 92, 104] : [80, 58, 34], grain: 9 });
  const slats = 11;
  for (let k = 0; k < slats; k++) {
    const y = (k * H) / slats;
    const sh = H / slats;
    ctx.fillStyle = 'rgba(16,12,8,0.72)';
    ctx.fillRect(0, y + sh - 6, W, 6);
    ctx.fillStyle = painted ? 'rgba(190,226,228,0.28)' : 'rgba(230,200,156,0.26)';
    ctx.fillRect(0, y + 2, W, 4);
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    ctx.fillRect(0, y + 8, W, 2);
  }
  // side rails
  ctx.fillStyle = painted ? 'rgba(34,66,76,0.9)' : 'rgba(58,40,22,0.9)';
  ctx.fillRect(0, 0, 10, H);
  ctx.fillRect(W - 10, 0, 10, H);
  ctx.fillStyle = 'rgba(255,244,214,0.16)';
  ctx.fillRect(10, 0, 3, H);
  if (painted) {
    // peeling paint revealing wood
    for (let i = 0; i < 26; i++) {
      const x = 10 + rng() * (W - 20);
      const y = rng() * H;
      ctx.fillStyle = `rgba(${118 + rng() * 30},${84 + rng() * 24},${50 + rng() * 16},${0.5 + rng() * 0.4})`;
      ctx.beginPath();
      ctx.ellipse(x, y, 3 + rng() * 9, 2 + rng() * 7, rng() * 3, 0, 6.28);
      ctx.fill();
    }
    // faded highlight
    const g = ctx.createLinearGradient(0, 0, W, 0);
    g.addColorStop(0, 'rgba(255,255,255,0.14)');
    g.addColorStop(0.5, 'rgba(255,255,255,0)');
    g.addColorStop(1, 'rgba(0,0,0,0.16)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, W, H);
  }
  // weather bottom
  const bg = ctx.createLinearGradient(0, H - 60, 0, H);
  bg.addColorStop(0, 'rgba(24,18,10,0)');
  bg.addColorStop(1, 'rgba(24,18,10,0.45)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, H - 60, W, 60);
  return c;
}

function makeCrate(kind) {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(1200 + kind.length * 17);
  fillNoise(ctx, S, S, { seed: 151, period: 4, octaves: 3, c0: [184, 142, 90], c1: [130, 96, 56], grain: 10 });
  // horizontal planks
  const planks = 5;
  for (let k = 0; k < planks; k++) {
    const y = (k * S) / planks;
    const h = S / planks;
    ctx.fillStyle = k % 2 ? 'rgba(54,36,18,0.14)' : 'rgba(232,198,144,0.1)';
    ctx.fillRect(0, y, S, h);
    ctx.fillStyle = 'rgba(44,28,14,0.7)';
    ctx.fillRect(0, y, S, 4);
    woodGrain(ctx, rng, 0, y + 6, S, h - 10, [60, 40, 20], 0.3, 6);
  }
  // frame boards
  const fr = 46;
  ctx.fillStyle = 'rgba(144,108,66,0.92)';
  ctx.fillRect(0, 0, S, fr);
  ctx.fillRect(0, S - fr, S, fr);
  ctx.fillRect(0, 0, fr, S);
  ctx.fillRect(S - fr, 0, fr, S);
  // frame grain
  ctx.strokeStyle = 'rgba(58,38,18,0.4)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 20; i++) {
    const yy = 8 + rng() * (fr - 16);
    ctx.beginPath();
    ctx.moveTo(10, yy);
    ctx.lineTo(S - 10, yy + (rng() - 0.5) * 6);
    ctx.stroke();
    const xx = 8 + rng() * (fr - 16);
    ctx.beginPath();
    ctx.moveTo(xx, 10);
    ctx.lineTo(xx + (rng() - 0.5) * 6, S - 10);
    ctx.stroke();
  }
  // frame edge highlights/shadows
  ctx.strokeStyle = 'rgba(248,222,176,0.28)';
  ctx.lineWidth = 3;
  ctx.strokeRect(fr, fr, S - fr * 2, S - fr * 2);
  ctx.strokeStyle = 'rgba(34,22,10,0.6)';
  ctx.lineWidth = 5;
  ctx.strokeRect(fr - 2, fr - 2, S - fr * 2 + 4, S - fr * 2 + 4);
  // diagonal braces
  ctx.save();
  ctx.strokeStyle = 'rgba(120,86,50,0.95)';
  ctx.lineWidth = 36;
  ctx.beginPath();
  ctx.moveTo(fr + 8, fr + 8);
  ctx.lineTo(S - fr - 8, S - fr - 8);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(58,38,18,0.35)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(fr + 8, fr - 8);
  ctx.lineTo(S - fr - 8, S - fr - 24);
  ctx.stroke();
  ctx.restore();
  // nails on frame corners
  for (const [nx, ny] of [
    [22, 22],
    [S - 22, 22],
    [22, S - 22],
    [S - 22, S - 22],
    [S / 2, 22],
    [S / 2, S - 22],
    [22, S / 2],
    [S - 22, S / 2],
  ]) {
    ctx.fillStyle = '#3f3a33';
    ctx.beginPath();
    ctx.arc(nx, ny, 6, 0, 6.28);
    ctx.fill();
    ctx.fillStyle = 'rgba(246,234,208,0.42)';
    ctx.beginPath();
    ctx.arc(nx - 1.6, ny - 1.6, 2, 0, 6.28);
    ctx.fill();
  }
  // stencil
  const paint = kind === 'B' ? '#e37a1f' : '#d94e20';
  ctx.save();
  ctx.translate(S / 2, S / 2 + 8);
  ctx.fillStyle = paint;
  ctx.globalAlpha = 0.9;
  if (kind === 'A' || kind === 'B') {
    ctx.font = '900 230px "Arial Black", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(kind, 0, 0);
    ctx.font = '700 34px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    ctx.fillText(kind === 'A' ? 'BOMB SITE A' : 'BOMB SITE B', 0, 168);
    ctx.fillText('FRAGILE', 0, -140);
  } else {
    // plain crate: arrows + FRAGILE
    ctx.font = '700 46px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('FRAGILE', 0, -50);
    ctx.strokeStyle = paint;
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    for (const dx of [-70, 0, 70]) {
      ctx.beginPath();
      ctx.moveTo(dx, 90);
      ctx.lineTo(dx, 10);
      ctx.moveTo(dx - 26, 36);
      ctx.lineTo(dx, 8);
      ctx.lineTo(dx + 26, 36);
      ctx.stroke();
    }
    ctx.font = '700 30px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
    ctx.fillText('DE_DUST • CARGO', 0, 150);
  }
  ctx.restore();
  // stencil wear: scuff the paint with wood-coloured specks (keep texture opaque)
  for (let i = 0; i < 190; i++) {
    const sc = rng();
    ctx.fillStyle = sc > 0.5 ? `rgba(168,126,78,${0.35 + rng() * 0.5})` : `rgba(116,84,48,${0.35 + rng() * 0.5})`;
    ctx.beginPath();
    ctx.arc(S / 2 - 190 + rng() * 380, S / 2 - 150 + rng() * 320, 1 + rng() * 5, 0, 6.28);
    ctx.fill();
  }
  // grime & wear overall
  for (let i = 0; i < 16; i++) blob(ctx, rng() * S, rng() * S, 30 + rng() * 70, rng() > 0.5 ? [232, 206, 160] : [48, 34, 18], 0.13);
  // edge shading
  const vg = ctx.createLinearGradient(0, 0, 0, S);
  vg.addColorStop(0, 'rgba(30,20,10,0.16)');
  vg.addColorStop(0.18, 'rgba(30,20,10,0)');
  vg.addColorStop(0.82, 'rgba(30,20,10,0)');
  vg.addColorStop(1, 'rgba(30,20,10,0.26)');
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, S, S);
  return c;
}

/* ------------------------------------------------------------------------- */
/* Metal, container, drum, car paint                                         */
/* ------------------------------------------------------------------------- */

function makeContainerBlue() {
  // world mapped: vertical corrugation ribs (vary with u), rust streaks, faded paint
  const W = 512;
  const H = 512;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const rng = mulberry32(1301);
  fillNoise(ctx, W, H, { seed: 161, period: 4, octaves: 3, c0: [62, 112, 148], c1: [38, 78, 110], grain: 8 });
  // corrugation ribs: 20 ribs horizontally
  const ribs = 20;
  for (let k = 0; k < ribs; k++) {
    const x = (k * W) / ribs;
    const rw = W / ribs;
    const g = ctx.createLinearGradient(x, 0, x + rw, 0);
    g.addColorStop(0, 'rgba(10,26,40,0.55)');
    g.addColorStop(0.18, 'rgba(150,196,220,0.35)');
    g.addColorStop(0.42, 'rgba(200,228,240,0.22)');
    g.addColorStop(0.62, 'rgba(30,66,94,0.28)');
    g.addColorStop(0.86, 'rgba(8,22,36,0.6)');
    g.addColorStop(1, 'rgba(10,26,40,0.5)');
    ctx.fillStyle = g;
    ctx.fillRect(x, 0, rw, H);
  }
  // top & bottom rails
  ctx.fillStyle = 'rgba(16,32,46,0.6)';
  ctx.fillRect(0, 0, W, 16);
  ctx.fillRect(0, H - 22, W, 22);
  ctx.fillStyle = 'rgba(170,206,226,0.24)';
  ctx.fillRect(0, 16, W, 3);
  // rust streaks and blotches
  for (let i = 0; i < 22; i++) {
    const x = rng() * W;
    const y = rng() * H * 0.7;
    const len = 40 + rng() * 190;
    const g = ctx.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, `rgba(150,84,40,${0.25 + rng() * 0.35})`);
    g.addColorStop(1, 'rgba(150,84,40,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 4 + rng() * 14, len);
  }
  for (let i = 0; i < 12; i++) blob(ctx, rng() * W, rng() * H, 20 + rng() * 46, [138, 76, 36], 0.28);
  // scratches & scuffs
  ctx.strokeStyle = 'rgba(214,232,240,0.4)';
  ctx.lineWidth = 1.4;
  for (let i = 0; i < 26; i++) {
    const x = rng() * W;
    const y = rng() * H;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 50, y + (rng() - 0.5) * 14);
    ctx.stroke();
  }
  // dirt at bottom
  const bg = ctx.createLinearGradient(0, H - 120, 0, H);
  bg.addColorStop(0, 'rgba(62,44,28,0)');
  bg.addColorStop(1, 'rgba(62,44,28,0.55)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, H - 120, W, 120);
  // faded white stencil text
  ctx.save();
  ctx.globalAlpha = 0.62;
  ctx.fillStyle = '#e8e0cc';
  ctx.font = '900 54px "Arial Black", "Helvetica Neue", Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('CARGO 16', W * 0.5, H * 0.42);
  ctx.font = '700 26px "Arial Narrow", "Helvetica Neue", Arial, sans-serif';
  ctx.fillText('DE_DUST · LONG HAUL', W * 0.5, H * 0.5);
  ctx.restore();
  // erode the stencil
  for (let i = 0; i < 150; i++) {
    ctx.fillStyle = 'rgba(40,84,120,0.5)';
    ctx.beginPath();
    ctx.arc(W * 0.32 + rng() * W * 0.36, H * 0.34 + rng() * H * 0.2, 1 + rng() * 5, 0, 6.28);
    ctx.fill();
  }
  return c;
}

function makeMetal() {
  const S = 512;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(1401);
  fillNoise(ctx, S, S, { seed: 171, period: 4, octaves: 3, c0: [92, 92, 94], c1: [52, 52, 55], grain: 8 });
  // brushed streaks
  for (let i = 0; i < 70; i++) {
    const y = rng() * S;
    ctx.strokeStyle = rng() > 0.5 ? 'rgba(190,190,192,0.14)' : 'rgba(18,18,20,0.24)';
    ctx.lineWidth = 0.8 + rng() * 1.6;
    ctx.beginPath();
    ctx.moveTo(rng() * S * 0.4, y);
    ctx.lineTo(rng() * S * 0.6 + S * 0.4, y + (rng() - 0.5) * 8);
    ctx.stroke();
  }
  // rust patches
  for (let i = 0; i < 16; i++) blob(ctx, rng() * S, rng() * S, 20 + rng() * 50, [132, 78, 38], 0.3);
  for (let i = 0; i < 10; i++) blob(ctx, rng() * S, rng() * S, 20 + rng() * 40, [58, 52, 46], 0.3);
  // rivets grid
  for (let y = 32; y < S; y += 112) {
    for (let x = 32; x < S; x += 112) {
      ctx.fillStyle = 'rgba(22,22,24,0.8)';
      ctx.beginPath();
      ctx.arc(x, y, 7, 0, 6.28);
      ctx.fill();
      ctx.fillStyle = 'rgba(220,220,222,0.35)';
      ctx.beginPath();
      ctx.arc(x - 2, y - 2, 2.4, 0, 6.28);
      ctx.fill();
    }
  }
  return c;
}

function makeDrum() {
  // fit UV (cylinder): neutral light surface, tinted by material colour
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(1501);
  fillNoise(ctx, S, S, { seed: 181, period: 4, octaves: 3, c0: [244, 240, 230], c1: [204, 198, 184], grain: 7 });
  // ribs (horizontal bands)
  for (const v of [0.24, 0.52, 0.8]) {
    const y = S * v;
    ctx.fillStyle = 'rgba(30,28,26,0.42)';
    ctx.fillRect(0, y - 7, S, 5);
    ctx.fillStyle = 'rgba(255,255,255,0.5)';
    ctx.fillRect(0, y - 2, S, 5);
    ctx.fillStyle = 'rgba(30,28,26,0.32)';
    ctx.fillRect(0, y + 3, S, 5);
  }
  // top/bottom rims
  ctx.fillStyle = 'rgba(30,28,26,0.5)';
  ctx.fillRect(0, 0, S, 10);
  ctx.fillRect(0, S - 14, S, 14);
  ctx.fillStyle = 'rgba(255,255,255,0.35)';
  ctx.fillRect(0, 10, S, 4);
  // rust streaks & grime (multiplied by tint later)
  for (let i = 0; i < 16; i++) {
    const x = rng() * S;
    const y = rng() * S * 0.6;
    const g = ctx.createLinearGradient(0, y, 0, y + 40 + rng() * 70);
    g.addColorStop(0, 'rgba(118,70,36,0.45)');
    g.addColorStop(1, 'rgba(118,70,36,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, 3 + rng() * 8, 110);
  }
  for (let i = 0; i < 10; i++) blob(ctx, rng() * S, rng() * S, 14 + rng() * 26, [96, 62, 36], 0.36);
  // scratches
  ctx.strokeStyle = 'rgba(250,248,240,0.5)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 16; i++) {
    const x = rng() * S;
    const y = 20 + rng() * (S - 40);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 30, y + (rng() - 0.5) * 10);
    ctx.stroke();
  }
  return c;
}

function makeCarPaint() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(1601);
  fillNoise(ctx, S, S, { seed: 191, period: 3, octaves: 3, c0: [250, 248, 242], c1: [222, 218, 206], grain: 5 });
  // dust / grime more concentrated toward the bottom (canvas bottom = ground)
  for (let i = 0; i < 16; i++) blob(ctx, rng() * S, S * 0.6 + rng() * S * 0.4, 20 + rng() * 40, [150, 124, 86], 0.22);
  const bg = ctx.createLinearGradient(0, S * 0.62, 0, S);
  bg.addColorStop(0, 'rgba(132,104,64,0)');
  bg.addColorStop(1, 'rgba(132,104,64,0.42)');
  ctx.fillStyle = bg;
  ctx.fillRect(0, S * 0.62, S, S * 0.38);
  // rust spots & scratches
  for (let i = 0; i < 8; i++) blob(ctx, rng() * S, S * 0.55 + rng() * S * 0.45, 8 + rng() * 22, [130, 72, 34], 0.4);
  ctx.strokeStyle = 'rgba(90,72,48,0.35)';
  ctx.lineWidth = 1.2;
  for (let i = 0; i < 14; i++) {
    const x = rng() * S;
    const y = rng() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rng() - 0.5) * 40, y + (rng() - 0.5) * 12);
    ctx.stroke();
  }
  return c;
}

/* ------------------------------------------------------------------------- */
/* Windows, foliage, fabric                                                  */
/* ------------------------------------------------------------------------- */

function makeWindowDark() {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  // dark interior glass with gradient
  const g = ctx.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, '#3a444a');
  g.addColorStop(0.35, '#232a2e');
  g.addColorStop(0.7, '#17171a');
  g.addColorStop(1, '#1d1812');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  // faint sky reflection
  ctx.save();
  ctx.globalAlpha = 0.16;
  ctx.fillStyle = '#cfe0e8';
  ctx.beginPath();
  ctx.moveTo(20, 30);
  ctx.lineTo(110, 30);
  ctx.lineTo(40, 200);
  ctx.lineTo(20, 200);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  // wooden frame + mullions (2x2 panes)
  ctx.fillStyle = '#4a3521';
  ctx.fillRect(0, 0, S, 18);
  ctx.fillRect(0, S - 18, S, 18);
  ctx.fillRect(0, 0, 18, S);
  ctx.fillRect(S - 18, 0, 18, S);
  ctx.fillRect(S / 2 - 7, 0, 14, S);
  ctx.fillRect(0, S / 2 - 7, S, 14);
  // frame highlight
  ctx.fillStyle = 'rgba(232,200,152,0.28)';
  ctx.fillRect(0, 2, S, 4);
  ctx.fillRect(2, 0, 4, S);
  ctx.fillRect(S / 2 - 7, 0, 3, S);
  ctx.fillRect(0, S / 2 - 7, S, 3);
  ctx.fillStyle = 'rgba(20,12,6,0.45)';
  ctx.fillRect(0, 16, S, 4);
  ctx.fillRect(S - 22, 0, 4, S);
  // grime at bottom corners
  for (const [x, y] of [
    [30, S - 30],
    [S - 30, S - 30],
    [30, 30],
  ])
    blob(ctx, x, y, 46, [30, 24, 16], 0.5);
  return c;
}

function makePalmLeaf() {
  const W = 256;
  const H = 128;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  ctx.clearRect(0, 0, W, H);
  const rng = mulberry32(1701);
  const greens = [
    [84, 122, 58],
    [66, 104, 46],
    [104, 140, 66],
    [56, 92, 40],
    [118, 150, 76],
  ];
  // central rib
  ctx.strokeStyle = '#6f7f3e';
  ctx.lineWidth = 5;
  ctx.beginPath();
  ctx.moveTo(8, 66);
  ctx.quadraticCurveTo(120, 58, 248, 62);
  ctx.stroke();
  // leaflets both sides
  for (let i = 0; i < 22; i++) {
    const t = i / 21;
    const bx = 14 + t * 226;
    const by = 66 - Math.sin(t * Math.PI) * 5;
    const len = (34 + Math.sin(t * Math.PI) * 34) * (0.8 + rng() * 0.3);
    const col = greens[Math.floor(rng() * greens.length)];
    ctx.fillStyle = rgba(col[0], col[1], col[2], 1);
    for (const dir of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(bx, by);
      ctx.quadraticCurveTo(bx + 12 + t * 8, by + dir * len * 0.55, bx + 26 + t * 12, by + dir * len);
      ctx.quadraticCurveTo(bx + 16 + t * 6, by + dir * len * 0.5, bx + 6, by + dir * 3);
      ctx.closePath();
      ctx.fill();
      // vein highlight
      ctx.strokeStyle = 'rgba(190,214,130,0.3)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(bx + 2, by + dir * 2);
      ctx.lineTo(bx + 20 + t * 10, by + dir * len * 0.85);
      ctx.stroke();
    }
  }
  // tip
  ctx.fillStyle = '#8a9a52';
  ctx.beginPath();
  ctx.moveTo(240, 62);
  ctx.lineTo(256, 58);
  ctx.lineTo(246, 72);
  ctx.closePath();
  ctx.fill();
  return c;
}

function makeAwning(kind) {
  const S = 256;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(1800 + (kind === 'teal' ? 5 : 1));
  const cols =
    kind === 'teal'
      ? [
          [46, 122, 120],
          [232, 220, 190],
        ]
      : [
          [176, 70, 46],
          [238, 224, 192],
        ];
  const stripes = 8;
  for (let i = 0; i < stripes; i++) {
    const x = (i * S) / stripes;
    const col = cols[i % 2];
    ctx.fillStyle = rgba(col[0], col[1], col[2], 1);
    ctx.fillRect(x, 0, S / stripes + 1, S);
  }
  fillNoiseOverlay(ctx, S, S, rng, 0.1);
  // weave lines
  ctx.strokeStyle = 'rgba(40,30,20,0.12)';
  ctx.lineWidth = 1;
  for (let x = 0; x < S; x += 5) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, S);
    ctx.stroke();
  }
  for (let y = 0; y < S; y += 5) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(S, y);
    ctx.stroke();
  }
  // sun fade & wear
  for (let i = 0; i < 10; i++) blob(ctx, rng() * S, rng() * S, 30 + rng() * 50, [246, 236, 214], 0.16);
  const g = ctx.createLinearGradient(0, 0, 0, S);
  g.addColorStop(0, 'rgba(40,30,20,0.12)');
  g.addColorStop(0.5, 'rgba(40,30,20,0)');
  g.addColorStop(1, 'rgba(40,30,20,0.34)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, S, S);
  return c;
}

function fillNoiseOverlay(ctx, w, h, rng, alpha) {
  ctx.save();
  for (let i = 0; i < 800; i++) {
    const x = rng() * w;
    const y = rng() * h;
    ctx.fillStyle = rng() > 0.5 ? `rgba(255,250,235,${alpha * rng()})` : `rgba(30,22,12,${alpha * rng()})`;
    ctx.fillRect(x, y, 2 + rng() * 3, 2 + rng() * 3);
  }
  ctx.restore();
}

function makeCarpet() {
  const W = 256;
  const H = 384;
  const c = makeCanvas(W, H);
  const ctx = c.getContext('2d');
  const rng = mulberry32(1901);
  ctx.fillStyle = '#8a2f26';
  ctx.fillRect(0, 0, W, H);
  fillNoiseOverlay(ctx, W, H, rng, 0.14);
  const cream = '#e8d4a8';
  const teal = '#2e6e70';
  const ochre = '#d59a3c';
  // borders
  ctx.fillStyle = cream;
  ctx.fillRect(10, 10, W - 20, 8);
  ctx.fillRect(10, H - 18, W - 20, 8);
  ctx.fillRect(10, 10, 8, H - 20);
  ctx.fillRect(W - 18, 10, 8, H - 20);
  ctx.fillStyle = teal;
  ctx.fillRect(24, 24, W - 48, 6);
  ctx.fillRect(24, H - 30, W - 48, 6);
  ctx.fillRect(24, 24, 6, H - 48);
  ctx.fillRect(W - 30, 24, 6, H - 48);
  // central diamonds
  const diamond = (cx, cy, rw, rh, col) => {
    ctx.fillStyle = col;
    ctx.beginPath();
    ctx.moveTo(cx, cy - rh);
    ctx.lineTo(cx + rw, cy);
    ctx.lineTo(cx, cy + rh);
    ctx.lineTo(cx - rw, cy);
    ctx.closePath();
    ctx.fill();
  };
  for (let i = 0; i < 4; i++) {
    const cy = 70 + i * 78;
    diamond(W / 2, cy, 74, 34, cream);
    diamond(W / 2, cy, 58, 25, teal);
    diamond(W / 2, cy, 38, 16, ochre);
    diamond(W / 2, cy, 18, 8, '#8a2f26');
  }
  // zigzags on sides
  ctx.strokeStyle = cream;
  ctx.lineWidth = 5;
  for (const sx of [42, W - 42]) {
    ctx.beginPath();
    for (let y = 40; y < H - 40; y += 16) {
      const xx = sx + ((y / 16) % 2 === 0 ? -9 : 9);
      if (y === 40) ctx.moveTo(xx, y);
      else ctx.lineTo(xx, y);
    }
    ctx.stroke();
  }
  // fringe
  ctx.strokeStyle = cream;
  ctx.lineWidth = 3;
  for (let x = 8; x < W - 4; x += 9) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x + (rng() - 0.5) * 4, 10);
    ctx.moveTo(x, H);
    ctx.lineTo(x + (rng() - 0.5) * 4, H - 10);
    ctx.stroke();
  }
  // wear
  for (let i = 0; i < 12; i++) blob(ctx, rng() * W, rng() * H, 24 + rng() * 40, [50, 30, 18], 0.2);
  return c;
}

/* ------------------------------------------------------------------------- */
/* Painted signs / markers / floor decals                                    */
/* ------------------------------------------------------------------------- */

const FONT_BLACK = '"Arial Black", "Helvetica Neue", "Arial Narrow", Arial, sans-serif';
const FONT_COND = '"Arial Narrow", "Helvetica Neue", Arial, sans-serif';

export const SIGN_DEFS = {
  sign_cafe: { kind: 'plaque', text: 'CAFÉ', sub: 'DU SOUK', w: 512, h: 256, bg: '#e8d7ae', fg: '#8f2f22', border: '#6b4a2a', accent: '#2f6f72' },
  sign_hotel: { kind: 'plaque', text: 'HÔTEL', sub: 'DAR EL BAHR', w: 512, h: 256, bg: '#e7d6ae', fg: '#255f66', border: '#5a3f26', accent: '#a04a24' },
  sign_bazar: { kind: 'plaque', text: 'BAZAR', sub: 'TAPIS · ÉPICES', w: 512, h: 256, bg: '#e9d6ac', fg: '#a2481f', border: '#5a3f26', accent: '#2f6a5a' },
  sign_souk: { kind: 'plaque', text: 'SOUK', sub: 'EL JADID', w: 512, h: 256, bg: '#e4d2a8', fg: '#3b5f3a', border: '#5a3f26', accent: '#a04a24' },
  sign_long: { kind: 'paint', text: 'LONG A', arrow: 'right', w: 768, h: 256, fg: '#d9491f', big: false },
  paint_arrow_a: { kind: 'paint', text: 'A', arrow: 'right', w: 512, h: 384, fg: '#d9491f', big: true },
  paint_arrow_b: { kind: 'paint', text: 'B', arrow: 'left', w: 512, h: 384, fg: '#d9491f', big: true },
  paint_a: { kind: 'paint', text: 'A', sub: 'BOMB SITE', w: 512, h: 512, fg: '#d9491f', big: true },
  paint_b: { kind: 'paint', text: 'B', sub: 'BOMB SITE', w: 512, h: 512, fg: '#d9491f', big: true },
};

function roughErode(ctx, w, h, rng, amount = 0.25) {
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 220; i++) {
    ctx.fillStyle = `rgba(0,0,0,${0.25 + rng() * 0.6})`;
    ctx.beginPath();
    ctx.arc(rng() * w, rng() * h, 1 + rng() * 6, 0, 6.28);
    ctx.fill();
  }
  ctx.restore();
  void amount;
}

function drawArrow(ctx, x, y, w, h, dir, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  if (dir === 'right') {
    ctx.moveTo(x, y + h * 0.28);
    ctx.lineTo(x + w * 0.62, y + h * 0.28);
    ctx.lineTo(x + w * 0.62, y);
    ctx.lineTo(x + w, y + h * 0.5);
    ctx.lineTo(x + w * 0.62, y + h);
    ctx.lineTo(x + w * 0.62, y + h * 0.72);
    ctx.lineTo(x, y + h * 0.72);
  } else {
    ctx.moveTo(x + w, y + h * 0.28);
    ctx.lineTo(x + w * 0.38, y + h * 0.28);
    ctx.lineTo(x + w * 0.38, y);
    ctx.lineTo(x, y + h * 0.5);
    ctx.lineTo(x + w * 0.38, y + h);
    ctx.lineTo(x + w * 0.38, y + h * 0.72);
    ctx.lineTo(x + w, y + h * 0.72);
  }
  ctx.closePath();
  ctx.fill();
}

/** Build a sign / painted marker canvas from a SIGN_DEFS entry. */
export function makeSignCanvas(def) {
  const { w, h } = def;
  const c = makeCanvas(w, h);
  const ctx = c.getContext('2d');
  const rng = mulberry32(2000 + def.text.length * 31 + (def.kind === 'paint' ? 7 : 0));
  if (def.kind === 'plaque') {
    // painted wooden board
    fillNoise(ctx, w, h, { seed: 211, period: 3, octaves: 3, c0: hex(def.bg), c1: [hex(def.bg)[0] * 0.82, hex(def.bg)[1] * 0.8, hex(def.bg)[2] * 0.74], grain: 8 });
    // wood grain lines
    ctx.strokeStyle = 'rgba(110,82,48,0.16)';
    ctx.lineWidth = 1.4;
    for (let i = 0; i < 14; i++) {
      const y = 14 + rng() * (h - 28);
      ctx.beginPath();
      ctx.moveTo(0, y);
      for (let x = 0; x <= w; x += 28) ctx.lineTo(x, y + (rng() - 0.5) * 6);
      ctx.stroke();
    }
    // border
    ctx.strokeStyle = def.border;
    ctx.lineWidth = 16;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.strokeStyle = def.accent;
    ctx.lineWidth = 5;
    ctx.strokeRect(26, 26, w - 52, h - 52);
    // corner ornaments
    for (const [cx, cy] of [
      [42, 42],
      [w - 42, 42],
      [42, h - 42],
      [w - 42, h - 42],
    ]) {
      ctx.fillStyle = def.accent;
      ctx.beginPath();
      ctx.arc(cx, cy, 9, 0, 6.28);
      ctx.fill();
    }
    // main text
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    let fs = 108;
    ctx.font = `900 ${fs}px ${FONT_BLACK}`;
    let tw = ctx.measureText(def.text).width;
    if (tw > w - 130) {
      fs = Math.floor((fs * (w - 130)) / tw);
      ctx.font = `900 ${fs}px ${FONT_BLACK}`;
    }
    ctx.fillStyle = 'rgba(40,26,12,0.35)';
    ctx.fillText(def.text, w / 2 + 4, h / 2 - 10 + 4);
    ctx.fillStyle = def.fg;
    ctx.fillText(def.text, w / 2, h / 2 - 10);
    if (def.sub) {
      ctx.font = `700 30px ${FONT_COND}`;
      ctx.fillStyle = def.fg;
      ctx.globalAlpha = 0.85;
      ctx.fillText(def.sub, w / 2, h - 66);
      ctx.globalAlpha = 1;
    }
    // nails on border
    for (const [nx, ny] of [
      [20, 20],
      [w - 20, 20],
      [20, h - 20],
      [w - 20, h - 20],
    ]) {
      ctx.fillStyle = '#413a32';
      ctx.beginPath();
      ctx.arc(nx, ny, 5, 0, 6.28);
      ctx.fill();
    }
    // chipped paint / wear
    for (let i = 0; i < 24; i++) {
      ctx.fillStyle = `rgba(${120 + rng() * 40},${92 + rng() * 30},${56 + rng() * 20},${0.3 + rng() * 0.3})`;
      ctx.beginPath();
      ctx.ellipse(rng() * w, rng() * h, 3 + rng() * 12, 2 + rng() * 7, rng() * 3, 0, 6.28);
      ctx.fill();
    }
    const g = ctx.createLinearGradient(0, 0, 0, h);
    g.addColorStop(0, 'rgba(255,244,214,0.16)');
    g.addColorStop(0.5, 'rgba(0,0,0,0)');
    g.addColorStop(1, 'rgba(40,26,12,0.26)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);
    // scuffs: board-coloured flecks (keep the board opaque)
    for (let i = 0; i < 70; i++) {
      const bg = hex(def.bg);
      ctx.fillStyle = `rgba(${bg[0] * 0.88},${bg[1] * 0.86},${bg[2] * 0.8},${0.3 + rng() * 0.4})`;
      ctx.beginPath();
      ctx.ellipse(rng() * w, rng() * h, 2 + rng() * 9, 1.5 + rng() * 5, rng() * 3, 0, 6.28);
      ctx.fill();
    }
    return c;
  }
  // ----- painted-on-wall marker (transparent background) -----
  ctx.clearRect(0, 0, w, h);
  const color = def.fg;
  const paintLayer = (drawFn) => {
    for (const [ox, oy, a] of [
      [0, 0, 0.92],
      [2.5, -1.5, 0.4],
      [-2, 2, 0.35],
      [1.5, 2.5, 0.3],
    ]) {
      ctx.save();
      ctx.globalAlpha = a;
      ctx.translate(ox, oy);
      drawFn();
      ctx.restore();
    }
  };
  if (def.big && def.arrow) {
    // letter + arrow side by side
    paintLayer(() => {
      ctx.fillStyle = color;
      ctx.font = `900 280px ${FONT_BLACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const lx = def.arrow === 'right' ? w * 0.34 : w * 0.66;
      ctx.fillText(def.text, lx, h * 0.52);
      if (def.arrow === 'right') drawArrow(ctx, w * 0.56, h * 0.32, w * 0.36, h * 0.36, 'right', color);
      else drawArrow(ctx, w * 0.08, h * 0.32, w * 0.36, h * 0.36, 'left', color);
    });
  } else if (def.arrow) {
    paintLayer(() => {
      ctx.fillStyle = color;
      // size the text so the arrow always fits on the right
      let fs = 150;
      ctx.font = `900 ${fs}px ${FONT_BLACK}`;
      const maxTextW = w * 0.62;
      const tw = ctx.measureText(def.text).width;
      if (tw > maxTextW) {
        fs = Math.floor((fs * maxTextW) / tw);
        ctx.font = `900 ${fs}px ${FONT_BLACK}`;
      }
      ctx.textAlign = 'left';
      ctx.textBaseline = 'middle';
      ctx.fillText(def.text, w * 0.06, h * 0.52);
      const arrowH = h * 0.44;
      const arrowW = Math.min(h * 0.82, w * 0.27);
      drawArrow(ctx, w - arrowW - w * 0.05, (h - arrowH) / 2, arrowW, arrowH, def.arrow, color);
    });
  } else {
    paintLayer(() => {
      ctx.fillStyle = color;
      ctx.font = `900 360px ${FONT_BLACK}`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(def.text, w / 2, def.sub ? h * 0.44 : h * 0.52);
      if (def.sub) {
        ctx.font = `900 62px ${FONT_BLACK}`;
        ctx.fillText(def.sub, w / 2, h * 0.83);
      }
    });
    // rough painted border ring
    paintLayer(() => {
      ctx.strokeStyle = color;
      ctx.lineWidth = 16;
      ctx.setLineDash([34, 14, 70, 20]);
      ctx.strokeRect(26, 26, w - 52, h - 52);
      ctx.setLineDash([]);
    });
  }
  // spray dots + drips
  for (let i = 0; i < 260; i++) {
    const a = rng();
    ctx.fillStyle = rgba(hex(color)[0], hex(color)[1], hex(color)[2], 0.15 + a * 0.4);
    ctx.beginPath();
    ctx.arc(rng() * w, rng() * h, 1 + rng() * 3.4, 0, 6.28);
    ctx.fill();
  }
  // worn patches
  roughErode(ctx, w, h, rng, 0.3);
  return c;
}

/**
 * Floor decal for a bombsite: rough spray-painted boundary + big letter + label.
 * Transparent background; mapped 1:1 onto the bombsite rectangle.
 */
export function makeSiteDecalCanvas(letter) {
  const S = 1024;
  const c = makeCanvas(S, S);
  const ctx = c.getContext('2d');
  const rng = mulberry32(letter === 'A' ? 2101 : 2102);
  const color = letter === 'A' ? '#d8461c' : '#d8501c';
  ctx.clearRect(0, 0, S, S);
  const rgb = hex(color);

  // rough double spray boundary rectangle, inset from the plant-zone rect
  const inset = 58;
  const strokeRoughRect = (insetPx, width, dash) => {
    const corners = [
      [insetPx, insetPx],
      [S - insetPx, insetPx],
      [S - insetPx, S - insetPx],
      [insetPx, S - insetPx],
    ];
    for (let e = 0; e < 4; e++) {
      const [x0, y0] = corners[e];
      const [x1, y1] = corners[(e + 1) % 4];
      const len = Math.hypot(x1 - x0, y1 - y0);
      const steps = Math.ceil(len / 26);
      for (let s = 0; s < steps; s++) {
        if (dash && s % 5 === 4) continue;
        const t0 = s / steps;
        const t1 = (s + 1.02) / steps;
        const jx = () => (rng() - 0.5) * 7;
        ctx.strokeStyle = rgba(rgb[0], rgb[1], rgb[2], 0.72 + rng() * 0.22);
        ctx.lineWidth = width * (0.8 + rng() * 0.45);
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(x0 + (x1 - x0) * t0 + jx(), y0 + (y1 - y0) * t0 + jx());
        ctx.lineTo(x0 + (x1 - x0) * t1 + jx(), y0 + (y1 - y0) * t1 + jx());
        ctx.stroke();
      }
    }
  };
  strokeRoughRect(inset, 26, true);
  strokeRoughRect(inset + 40, 10, false);

  // corner crosses / ticks
  for (const [cx, cy] of [
    [inset + 4, inset + 4],
    [S - inset - 4, inset + 4],
    [inset + 4, S - inset - 4],
    [S - inset - 4, S - inset - 4],
  ]) {
    ctx.strokeStyle = rgba(rgb[0], rgb[1], rgb[2], 0.9);
    ctx.lineWidth = 14;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(cx - 26, cy);
    ctx.lineTo(cx + 26, cy);
    ctx.moveTo(cx, cy - 26);
    ctx.lineTo(cx, cy + 26);
    ctx.stroke();
  }

  // big letter, sprayed in several passes (slightly smaller so it reads on the floor)
  ctx.save();
  ctx.translate(S / 2, S * 0.47);
  for (const [ox, oy, a] of [
    [0, 0, 0.82],
    [5, -3, 0.3],
    [-4, 4, 0.26],
    [3, 5, 0.24],
  ]) {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.globalAlpha = a;
    ctx.fillStyle = color;
    ctx.font = `900 450px ${FONT_BLACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(letter, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  // small label
  ctx.save();
  ctx.translate(S / 2, S * 0.87);
  for (const [ox, oy, a] of [
    [0, 0, 0.88],
    [3, 2, 0.3],
  ]) {
    ctx.save();
    ctx.translate(ox, oy);
    ctx.globalAlpha = a;
    ctx.fillStyle = color;
    ctx.font = `900 74px ${FONT_BLACK}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(`BOMB SITE ${letter}`, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  // spray speckle around strokes
  for (let i = 0; i < 1400; i++) {
    const x = rng() * S;
    const y = rng() * S;
    const edge = Math.min(x, y, S - x, S - y);
    let p = 0.08;
    // more speckle near boundary / centre
    if (edge < 150) p = 0.35;
    if (Math.hypot(x - S / 2, y - S * 0.48) < 340) p = Math.max(p, 0.3);
    if (rng() > p) continue;
    ctx.fillStyle = rgba(rgb[0], rgb[1], rgb[2], 0.12 + rng() * 0.42);
    ctx.beginPath();
    ctx.arc(x, y, 1 + rng() * 3.6, 0, 6.28);
    ctx.fill();
  }
  // worn / scuffed patches (erase)
  ctx.save();
  ctx.globalCompositeOperation = 'destination-out';
  for (let i = 0; i < 420; i++) {
    const x = rng() * S;
    const y = rng() * S;
    ctx.fillStyle = `rgba(0,0,0,${0.22 + rng() * 0.55})`;
    ctx.beginPath();
    ctx.ellipse(x, y, 3 + rng() * 24, 2 + rng() * 10, rng() * 3, 0, 6.28);
    ctx.fill();
  }
  // scratched parallel scuffs
  ctx.strokeStyle = 'rgba(0,0,0,0.5)';
  ctx.lineWidth = 3;
  for (let i = 0; i < 40; i++) {
    const x = rng() * S;
    const y = rng() * S;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + 20 + rng() * 70, y + (rng() - 0.5) * 16);
    ctx.stroke();
  }
  ctx.restore();
  return c;
}

/* ------------------------------------------------------------------------- */
/* Texture registry                                                           */
/* ------------------------------------------------------------------------- */

function tex(canvas) {
  const t = new THREE.CanvasTexture(canvas);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/**
 * Generate every procedural texture once.
 * Returns a plain object keyed by texture name (all THREE.CanvasTexture).
 */
export function buildTextures() {
  const t = {};
  // ground
  t.paving = tex(makePaving());
  t.sitePaving = tex(makeSitePaving());
  t.tunnelFloor = tex(makeTunnelFloor());
  // walls
  t.plasterLight = tex(makePlasterLight());
  t.plasterWarm = tex(makePlasterWarm());
  t.plasterDeep = tex(makePlasterDeep());
  t.mudBrick = tex(makeMudBrick());
  t.tunnelBrick = tex(makeTunnelBrick());
  t.tunnelStone = tex(makeTunnelStone());
  t.stoneTrim = tex(makeStoneTrim());
  t.tileEast = tex(makeMosaic('#99442a', '#edab50'));
  t.tileWest = tex(makeMosaic('#175860', '#58bab0'));
  t.roofTile = tex(makeRoofTile());
  // wood & crates
  t.wood = tex(makeWood());
  t.woodDark = tex(makeWoodDark());
  t.doorWood = tex(makeDoorWood());
  t.shutterWood = tex(makeShutter(false));
  t.shutterTeal = tex(makeShutter(true));
  t.cratePlain = tex(makeCrate('plain'));
  t.crateA = tex(makeCrate('A'));
  t.crateB = tex(makeCrate('B'));
  // metal & car
  t.containerBlue = tex(makeContainerBlue());
  t.metal = tex(makeMetal());
  t.drum = tex(makeDrum());
  t.carPaint = tex(makeCarPaint());
  // windows, foliage, fabric
  t.windowDark = tex(makeWindowDark());
  t.palmLeaf = tex(makePalmLeaf());
  t.awningRed = tex(makeAwning('red'));
  t.awningTeal = tex(makeAwning('teal'));
  t.carpet = tex(makeCarpet());
  // signs & markers
  t.signs = {};
  for (const [name, def] of Object.entries(SIGN_DEFS)) t.signs[name] = tex(makeSignCanvas(def));
  t.decals = {
    A: tex(makeSiteDecalCanvas('A')),
    B: tex(makeSiteDecalCanvas('B')),
  };
  // signs / decals: clamp vertically, no repeat
  for (const s of Object.values(t.signs)) {
    s.wrapS = THREE.ClampToEdgeWrapping;
    s.wrapT = THREE.ClampToEdgeWrapping;
  }
  for (const s of Object.values(t.decals)) {
    s.wrapS = THREE.ClampToEdgeWrapping;
    s.wrapT = THREE.ClampToEdgeWrapping;
  }
  return t;
}
