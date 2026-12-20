/**
 * de_dust2 — material registry.
 *
 * Materials are MeshStandardMaterial tuned for warm sun + blue sky. Textured
 * materials declare either a world-UV tile size (`uvTile`, metres per texture
 * repeat) or `fit: true` (0..1 UVs per face/quad). Plain-colour materials have
 * no texture. `createMaterials()` wires the generated canvas textures into
 * THREE materials.
 */
import * as THREE from 'three';
import { buildTextures, SIGN_DEFS } from './textures.js';

/**
 * Material definitions.
 *  tex      : texture key from buildTextures()
 *  uvTile   : metres per world-UV texture repeat (omit for fit / plain)
 *  fit      : keep geometry UVs as-is
 *  color    : tint (multiplied with texture)
 *  roughness/metalness/emissive/... : standard material params
 *  transparent/alphaTest/side/polygonOffset : optional overrides
 */
export const MATERIAL_DEFS = {
  // ---- ground ----
  paving: { tex: 'paving', uvTile: 6.0, roughness: 0.97, metalness: 0.0 },
  sitePaving: { tex: 'sitePaving', uvTile: 5.0, roughness: 0.96, metalness: 0.0 },
  tunnelFloor: { tex: 'tunnelFloor', uvTile: 4.0, roughness: 0.96, metalness: 0.0 },

  // ---- walls ----
  plasterLight: { tex: 'plasterLight', uvTile: 6.0, roughness: 0.96, metalness: 0.0 },
  plasterWarm: { tex: 'plasterWarm', uvTile: 6.0, roughness: 0.96, metalness: 0.0 },
  plasterDeep: { tex: 'plasterDeep', uvTile: 6.0, roughness: 0.96, metalness: 0.0 },
  mudBrick: { tex: 'mudBrick', uvTile: 5.0, roughness: 0.97, metalness: 0.0 },
  tunnelBrick: { tex: 'tunnelBrick', uvTile: 4.8, roughness: 0.96, metalness: 0.0 },
  tunnelStone: { tex: 'tunnelStone', uvTile: 3.2, roughness: 0.95, metalness: 0.0 },
  stoneTrim: { tex: 'stoneTrim', uvTile: 2.4, roughness: 0.94, metalness: 0.0 },
  tileEast: { tex: 'tileEast', roughness: 0.62 },
  tileWest: { tex: 'tileWest', roughness: 0.62 },
  roofTile: { tex: 'roofTile', uvTile: 3.0, roughness: 0.92, metalness: 0.0 },

  // ---- wood ----
  wood: { tex: 'wood', uvTile: 2.2, roughness: 0.88, metalness: 0.0 },
  woodDark: { tex: 'woodDark', uvTile: 2.0, roughness: 0.9, metalness: 0.0 },
  doorWood: { tex: 'doorWood', fit: true, roughness: 0.84, metalness: 0.0 },
  shutterWood: { tex: 'shutterWood', fit: true, roughness: 0.88, metalness: 0.0 },
  shutterTeal: { tex: 'shutterTeal', fit: true, roughness: 0.86, metalness: 0.0 },

  // ---- crates ----
  cratePlain: { tex: 'cratePlain', fit: true, roughness: 0.88, metalness: 0.0 },
  crateA: { tex: 'crateA', fit: true, roughness: 0.88, metalness: 0.0 },
  crateB: { tex: 'crateB', fit: true, roughness: 0.88, metalness: 0.0 },

  // ---- metal ----
  containerBlue: { tex: 'containerBlue', uvTile: 2.6, roughness: 0.66, metalness: 0.35 },
  metal: { tex: 'metal', uvTile: 2.0, roughness: 0.56, metalness: 0.55 },
  drumRust: { tex: 'drum', fit: true, color: 0xb5673a, roughness: 0.62, metalness: 0.35 },
  drumOlive: { tex: 'drum', fit: true, color: 0x7c8550, roughness: 0.64, metalness: 0.32 },
  drumBlue: { tex: 'drum', fit: true, color: 0x3f7093, roughness: 0.64, metalness: 0.32 },

  // ---- cars ----
  carCream: { tex: 'carPaint', uvTile: 2.2, color: 0xc9b78e, roughness: 0.62, metalness: 0.28 },
  carTeal: { tex: 'carPaint', uvTile: 2.2, color: 0x4d7f86, roughness: 0.62, metalness: 0.28 },
  carRust: { tex: 'carPaint', uvTile: 2.2, color: 0xa2543a, roughness: 0.66, metalness: 0.26 },
  carGlass: { color: 0x1b2328, roughness: 0.22, metalness: 0.45 },
  tire: { color: 0x181716, roughness: 0.96, metalness: 0.0 },
  headlight: { color: 0xf2e4b8, roughness: 0.35, metalness: 0.2, emissive: 0x6b5520, emissiveIntensity: 0.35 },
  taillight: { color: 0xa6271e, roughness: 0.4, metalness: 0.15 },

  // ---- windows ----
  windowDark: { tex: 'windowDark', fit: true, roughness: 0.35, metalness: 0.15 },

  // ---- foliage / pots ----
  palmLeaf: {
    tex: 'palmLeaf',
    fit: true,
    alphaTest: 0.45,
    side: THREE.DoubleSide,
    roughness: 0.9,
    metalness: 0.0,
  },
  terracotta: { color: 0xaa5f3c, roughness: 0.93, metalness: 0.0 },
  soil: { color: 0x4a3826, roughness: 1.0, metalness: 0.0 },
  trunk: { color: 0x7a6240, roughness: 0.95, metalness: 0.0 },

  // ---- fabrics ----
  awningRed: { tex: 'awningRed', fit: true, roughness: 0.92, side: THREE.DoubleSide },
  awningTeal: { tex: 'awningTeal', fit: true, roughness: 0.92, side: THREE.DoubleSide },
  carpet: { tex: 'carpet', fit: true, roughness: 0.96, side: THREE.DoubleSide },

  // ---- emissive lamps ----
  lanternGlow: { color: 0xffdca6, emissive: 0xffb055, emissiveIntensity: 2.4, roughness: 0.6, metalness: 0.0 },

  // ---- skyline accents ----
  domeTeal: { color: 0x3f8a86, roughness: 0.72, metalness: 0.08 },
  domeSand: { color: 0xd8c08a, roughness: 0.9, metalness: 0.0 },
  aviationRed: { color: 0xff3a24, emissive: 0xff2a14, emissiveIntensity: 2.6, roughness: 0.5, metalness: 0.0 },
  dishCream: { color: 0xd9d5c8, roughness: 0.62, metalness: 0.28 },

  // ---- misc paints / produce ----
  fruitOrange: { color: 0xe08a2a, roughness: 0.72, metalness: 0.0 },
  fruitGreen: { color: 0x7f9a3a, roughness: 0.75, metalness: 0.0 },
  spiceRed: { color: 0xa63a22, roughness: 0.9, metalness: 0.0 },
  spiceYellow: { color: 0xd9a52c, roughness: 0.9, metalness: 0.0 },

  // ---- signs & painted markers (added below) ----
  decalA: { decal: 'A', roughness: 0.96 },
  decalB: { decal: 'B', roughness: 0.96 },
};
for (const name of Object.keys(SIGN_DEFS)) {
  const def = SIGN_DEFS[name];
  MATERIAL_DEFS[name] = def.kind === 'plaque' ? { sign: name, roughness: 0.8 } : { sign: name, paint: true, roughness: 0.9 };
}

/** Resolve material for a batch key (prefixes control shadows). */
export function parseBatchKey(key) {
  if (key.startsWith('sky:')) return { material: key.slice(4), cast: false, receive: false };
  if (key.startsWith('flat:')) return { material: key.slice(5), cast: false, receive: true };
  if (key.startsWith('ns:')) return { material: key.slice(3), cast: false, receive: false };
  return { material: key, cast: true, receive: true };
}

/**
 * Build all materials. Returns:
 *  { materials: {name: THREE.Material}, uvMeta: {name: {uvTile, worldUV}} }
 */
export function createMaterials() {
  const textures = buildTextures();
  const materials = {};
  const uvMeta = {};

  for (const [name, def] of Object.entries(MATERIAL_DEFS)) {
    const params = {
      roughness: def.roughness ?? 0.9,
      metalness: def.metalness ?? 0.0,
    };
    let map = null;
    if (def.tex) map = textures[def.tex];
    else if (def.sign) map = textures.signs[def.sign];
    else if (def.decal) map = textures.decals[def.decal];

    if (map) params.map = map;
    if (def.color !== undefined) params.color = new THREE.Color(def.color);
    if (def.emissive !== undefined) {
      params.emissive = new THREE.Color(def.emissive);
      params.emissiveIntensity = def.emissiveIntensity ?? 1;
    }
    if (def.side !== undefined) params.side = def.side;
    if (def.alphaTest !== undefined) params.alphaTest = def.alphaTest;
    if (def.roughness !== undefined) params.roughness = def.roughness;
    if (def.metalness !== undefined) params.metalness = def.metalness;

    if (def.decal) {
      params.transparent = true;
      params.alphaTest = 0.02;
      params.depthWrite = false;
      params.polygonOffset = true;
      params.polygonOffsetFactor = -4;
      params.polygonOffsetUnits = -4;
    } else if (def.paint) {
      params.transparent = true;
      params.alphaTest = 0.06;
      params.depthWrite = false;
      params.polygonOffset = true;
      params.polygonOffsetFactor = -2;
      params.polygonOffsetUnits = -2;
    } else if (def.sign) {
      params.roughness = 0.82;
    }
    if (def.side === undefined && (def.sign || def.paint || def.decal)) {
      // opaque boards & painted markers are single-sided (front only)
      params.side = THREE.FrontSide;
    }

    materials[name] = new THREE.MeshStandardMaterial(params);
    materials[name].name = name;
    uvMeta[name] = {
      worldUV: def.uvTile !== undefined,
      uvTile: def.uvTile ?? 1,
    };
  }
  return { materials, uvMeta, textures };
}
