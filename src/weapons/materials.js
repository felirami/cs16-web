/**
 * Shared material palette + procedural textures for weapons & viewmodels.
 *
 * Everything is generated in code (canvas textures included) — no external
 * assets, no network. Materials are shared across EVERY viewmodel and world
 * weapon so the WebGL program cache stays warm and draw state stays cheap.
 * They are intentionally NOT disposed per-weapon; only the merged geometries
 * built per model are owned by the models (see ViewModel.dispose()).
 */

import * as THREE from 'three';

// ---------------------------------------------------------------------------
// Procedural canvas textures (safe in Node: skipped when `document` is absent)
// ---------------------------------------------------------------------------

function makeWoodTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  // Warm walnut base with streaky grain.
  const grad = g.createLinearGradient(0, 0, 128, 128);
  grad.addColorStop(0, '#7e4d27');
  grad.addColorStop(0.45, '#6a3d1c');
  grad.addColorStop(1, '#553015');
  g.fillStyle = grad;
  g.fillRect(0, 0, 128, 128);
  // Grain: long, slightly wavy bands along X (maps to the long axis of stocks).
  for (let i = 0; i < 34; i++) {
    const y = (i / 34) * 128 + (i % 3) * 1.7;
    g.strokeStyle = i % 4 === 0 ? 'rgba(40,22,8,0.42)' : i % 3 === 0 ? 'rgba(190,130,70,0.20)' : 'rgba(70,40,16,0.30)';
    g.lineWidth = i % 5 === 0 ? 2.2 : 1.1;
    g.beginPath();
    for (let x = 0; x <= 128; x += 8) {
      const yy = y + Math.sin((x + i * 17) * 0.07) * 3.2 + Math.sin((x + i * 5) * 0.19) * 1.2;
      if (x === 0) g.moveTo(x, yy);
      else g.lineTo(x, yy);
    }
    g.stroke();
  }
  // A few dark knots.
  for (let k = 0; k < 3; k++) {
    const kx = 22 + k * 41;
    const ky = 26 + k * 33;
    const rg = g.createRadialGradient(kx, ky, 1, kx, ky, 10);
    rg.addColorStop(0, 'rgba(35,18,6,0.65)');
    rg.addColorStop(1, 'rgba(35,18,6,0)');
    g.fillStyle = rg;
    g.beginPath();
    g.ellipse(kx, ky, 13, 6, 0.3, 0, Math.PI * 2);
    g.fill();
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Radial muzzle-flash burst texture: hot white core, yellow-orange spikes,
 * soft alpha falloff. Used on additive cross-planes.
 */
function makeFlashTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const g = c.getContext('2d');
  if (!g) return null;
  g.clearRect(0, 0, 128, 128);
  g.translate(64, 64);
  // Soft glow halo.
  const halo = g.createRadialGradient(0, 0, 2, 0, 0, 62);
  halo.addColorStop(0, 'rgba(255,250,225,1)');
  halo.addColorStop(0.22, 'rgba(255,214,130,0.92)');
  halo.addColorStop(0.5, 'rgba(255,150,45,0.45)');
  halo.addColorStop(1, 'rgba(255,110,20,0)');
  g.fillStyle = halo;
  g.beginPath();
  g.arc(0, 0, 62, 0, Math.PI * 2);
  g.fill();
  // Star spikes (irregular, long/short alternating).
  const spikes = 11;
  for (let i = 0; i < spikes; i++) {
    const a = (i / spikes) * Math.PI * 2 + 0.22;
    const len = i % 2 === 0 ? 58 : 34;
    const wid = i % 2 === 0 ? 9 : 6;
    const x = Math.cos(a) * len;
    const y = Math.sin(a) * len;
    const px = Math.cos(a + Math.PI / 2) * wid;
    const py = Math.sin(a + Math.PI / 2) * wid;
    const gr = g.createLinearGradient(0, 0, x, y);
    gr.addColorStop(0, 'rgba(255,252,235,0.98)');
    gr.addColorStop(0.45, 'rgba(255,205,110,0.85)');
    gr.addColorStop(1, 'rgba(255,140,30,0)');
    g.fillStyle = gr;
    g.beginPath();
    g.moveTo(px, py);
    g.lineTo(x, y);
    g.lineTo(-px, -py);
    g.closePath();
    g.fill();
  }
  // Hot core.
  const core = g.createRadialGradient(0, 0, 0, 0, 0, 16);
  core.addColorStop(0, 'rgba(255,255,255,1)');
  core.addColorStop(0.6, 'rgba(255,245,210,0.9)');
  core.addColorStop(1, 'rgba(255,220,150,0)');
  g.fillStyle = core;
  g.beginPath();
  g.arc(0, 0, 16, 0, Math.PI * 2);
  g.fill();
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Tiny subtle fabric/leather noise for gloves & sleeves. */
function makeFabricTexture() {
  if (typeof document === 'undefined') return null;
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const g = c.getContext('2d');
  if (!g) return null;
  g.fillStyle = '#2a2d2a';
  g.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 900; i++) {
    const x = (i * 37) % 64;
    const y = (i * 53) % 64;
    const v = i % 3 === 0 ? 'rgba(90,96,88,0.16)' : 'rgba(8,10,8,0.22)';
    g.fillStyle = v;
    g.fillRect(x, y, 2, 1);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

function std(params) {
  const m = new THREE.MeshStandardMaterial(params);
  m.name = params.name || 'mat';
  return m;
}

// ---------------------------------------------------------------------------
// Materials
// ---------------------------------------------------------------------------

export const MAT = (() => {
  const woodTex = makeWoodTexture();
  const fabricTex = makeFabricTexture();
  const flashTex = makeFlashTexture();

  /** @type {Record<string, THREE.Material>} */
  const M = {
    // --- Steels & metals ---------------------------------------------------
    steel: std({ name: 'steel', color: 0x2f3338, metalness: 0.78, roughness: 0.46 }),
    steelDark: std({ name: 'steelDark', color: 0x202327, metalness: 0.74, roughness: 0.5 }),
    steelMid: std({ name: 'steelMid', color: 0x474c53, metalness: 0.8, roughness: 0.38 }),
    steelLight: std({ name: 'steelLight', color: 0x7d838b, metalness: 0.9, roughness: 0.3 }),
    chrome: std({ name: 'chrome', color: 0xc3c8cc, metalness: 1.0, roughness: 0.2 }),
    parkerized: std({ name: 'parkerized', color: 0x34383c, metalness: 0.52, roughness: 0.62 }),
    barrel: std({ name: 'barrel', color: 0x282b2e, metalness: 0.86, roughness: 0.38 }),
    brass: std({ name: 'brass', color: 0xb98a3e, metalness: 0.9, roughness: 0.32 }),
    knifeBlade: std({ name: 'knifeBlade', color: 0xd3d8dd, metalness: 1.0, roughness: 0.14 }),
    knifeEdge: std({ name: 'knifeEdge', color: 0xf0f2f4, metalness: 1.0, roughness: 0.08 }),

    // --- Polymer / furniture ----------------------------------------------
    blackPoly: std({ name: 'blackPoly', color: 0x191b1d, metalness: 0.05, roughness: 0.56 }),
    greyPoly: std({ name: 'greyPoly', color: 0x2c3034, metalness: 0.08, roughness: 0.54 }),
    darkPoly: std({ name: 'darkPoly', color: 0x222527, metalness: 0.06, roughness: 0.5 }),
    rubber: std({ name: 'rubber', color: 0x151617, metalness: 0.0, roughness: 0.94 }),
    olivePoly: std({ name: 'olivePoly', color: 0x4d553c, metalness: 0.1, roughness: 0.58 }),
    augGreen: std({ name: 'augGreen', color: 0x566040, metalness: 0.16, roughness: 0.54 }),
    augDark: std({ name: 'augDark', color: 0x343a2c, metalness: 0.2, roughness: 0.56 }),
    awpGreen: std({ name: 'awpGreen', color: 0x56653a, metalness: 0.1, roughness: 0.52 }),
    awpGreenDark: std({ name: 'awpGreenDark', color: 0x3f4b2c, metalness: 0.12, roughness: 0.56 }),
    famasGrey: std({ name: 'famasGrey', color: 0x484d50, metalness: 0.32, roughness: 0.56 }),
    scoutGreen: std({ name: 'scoutGreen', color: 0x3d493a, metalness: 0.22, roughness: 0.58 }),
    sg550Green: std({ name: 'sg550Green', color: 0x454d3c, metalness: 0.36, roughness: 0.55 }),
    p90Body: std({ name: 'p90Body', color: 0x232629, metalness: 0.1, roughness: 0.5 }),
    p90Mag: std({ name: 'p90Mag', color: 0x6c5b3c, metalness: 0.35, roughness: 0.34 }),

    // --- Wood & bakelite ---------------------------------------------------
    wood: std({ name: 'wood', color: woodTex ? 0xffffff : 0x7a4a24, map: woodTex, metalness: 0.02, roughness: 0.6 }),
    woodDark: std({ name: 'woodDark', color: woodTex ? 0xb9b0a8 : 0x5a361b, map: woodTex, metalness: 0.02, roughness: 0.66 }),
    bakelite: std({ name: 'bakelite', color: 0x8b4f25, metalness: 0.08, roughness: 0.46 }),
    bakeliteDark: std({ name: 'bakeliteDark', color: 0x6c3c1b, metalness: 0.08, roughness: 0.5 }),

    // --- Optics ------------------------------------------------------------
    scopeBody: std({ name: 'scopeBody', color: 0x1e2124, metalness: 0.58, roughness: 0.48 }),
    scopeRing: std({ name: 'scopeRing', color: 0x2c3034, metalness: 0.72, roughness: 0.4 }),
    lens: std({ name: 'lens', color: 0x0d1c28, metalness: 0.95, roughness: 0.06, emissive: 0x123a55, emissiveIntensity: 0.55 }),

    // --- Gloves & sleeves --------------------------------------------------
    glove: std({
      name: 'glove',
      color: fabricTex ? 0xc4c9c1 : 0x2b2f2c,
      map: fabricTex,
      metalness: 0.02,
      roughness: 0.86,
    }),
    glovePad: std({ name: 'glovePad', color: 0x343a35, metalness: 0.05, roughness: 0.82 }),
    gloveFinger: std({ name: 'gloveFinger', color: 0x2c302d, metalness: 0.02, roughness: 0.88 }),
    sleeve: std({
      name: 'sleeve',
      color: fabricTex ? 0x8a9385 : 0x282d29,
      map: fabricTex,
      metalness: 0.0,
      roughness: 0.93,
    }),
    sleeveCuff: std({ name: 'sleeveCuff', color: 0x232724, metalness: 0.04, roughness: 0.86 }),
    sleeveStrap: std({ name: 'sleeveStrap', color: 0x1b1e1b, metalness: 0.1, roughness: 0.7 }),

    // --- Grenades ----------------------------------------------------------
    heGreen: std({ name: 'heGreen', color: 0x505d39, metalness: 0.28, roughness: 0.58 }),
    heDark: std({ name: 'heDark', color: 0x3a442a, metalness: 0.3, roughness: 0.6 }),
    flashBody: std({ name: 'flashBody', color: 0x8d939a, metalness: 0.72, roughness: 0.34 }),
    flashBand: std({ name: 'flashBand', color: 0x3d6c9f, metalness: 0.3, roughness: 0.5 }),
    smokeBody: std({ name: 'smokeBody', color: 0x70766d, metalness: 0.52, roughness: 0.5 }),
    smokeBand: std({ name: 'smokeBand', color: 0xd2a83c, metalness: 0.25, roughness: 0.5 }),
    fuseMetal: std({ name: 'fuseMetal', color: 0xa7acb1, metalness: 0.86, roughness: 0.3 }),
    pinMetal: std({ name: 'pinMetal', color: 0xc8ccd0, metalness: 0.95, roughness: 0.22 }),

    // --- C4 ----------------------------------------------------------------
    c4Tan: std({ name: 'c4Tan', color: 0xb6a274, metalness: 0.02, roughness: 0.84 }),
    c4TanDark: std({ name: 'c4TanDark', color: 0x97855c, metalness: 0.02, roughness: 0.86 }),
    c4Tape: std({ name: 'c4Tape', color: 0x252523, metalness: 0.08, roughness: 0.82 }),
    c4Dark: std({ name: 'c4Dark', color: 0x3a3d3a, metalness: 0.35, roughness: 0.58 }),
    c4Key: std({ name: 'c4Key', color: 0x6d716c, metalness: 0.2, roughness: 0.62 }),
    c4Screen: std({ name: 'c4Screen', color: 0x06110a, metalness: 0.2, roughness: 0.25, emissive: 0x35e06a, emissiveIntensity: 1.5 }),
    c4Led: std({ name: 'c4Led', color: 0x3c0c08, metalness: 0.2, roughness: 0.35, emissive: 0xff3a24, emissiveIntensity: 1.8 }),
    c4WireRed: std({ name: 'c4WireRed', color: 0xa32822, metalness: 0.1, roughness: 0.6 }),
    c4WireYellow: std({ name: 'c4WireYellow', color: 0xd4b23a, metalness: 0.1, roughness: 0.6 }),
    c4WireBlue: std({ name: 'c4WireBlue', color: 0x3267a0, metalness: 0.1, roughness: 0.6 }),

    // --- Small accents -----------------------------------------------------
    accentRed: std({ name: 'accentRed', color: 0xa52d25, metalness: 0.2, roughness: 0.55 }),
    accentYellow: std({ name: 'accentYellow', color: 0xd4b23c, metalness: 0.25, roughness: 0.5 }),
    accentWhite: std({ name: 'accentWhite', color: 0xd6d2c4, metalness: 0.1, roughness: 0.6 }),
    tritium: std({ name: 'tritium', color: 0x103a20, metalness: 0.2, roughness: 0.4, emissive: 0x46ff8e, emissiveIntensity: 1.2 }),
  };

  // ---- Muzzle flash materials (additive, not lit) -------------------------
  M.flashCore = new THREE.MeshBasicMaterial({
    name: 'flashCore',
    map: flashTex || null,
    color: 0xfff2d0,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  M.flashSide = new THREE.MeshBasicMaterial({
    name: 'flashSide',
    map: flashTex || null,
    color: 0xffb45a,
    transparent: true,
    opacity: 0.7,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });
  // Forward flame tongue (no texture): a soft additive cone at the muzzle.
  M.flashCone = new THREE.MeshBasicMaterial({
    name: 'flashCone',
    color: 0xffb055,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
    toneMapped: false,
  });

  M.flashTex = flashTex;
  return M;
})();

/** Dispose shared textures (only needed on full teardown; materials stay usable). */
export function disposeSharedTextures() {
  for (const key of ['wood', 'woodDark', 'glove', 'sleeve', 'flashCore', 'flashSide']) {
    const m = MAT[key];
    if (m && m.map && m.map === MAT.flashTex) continue;
    if (m && m.map) m.map.dispose();
  }
  if (MAT.flashTex) MAT.flashTex.dispose();
}
