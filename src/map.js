/**
 * de_dust2 — map module entry point.
 *
 * `buildDust2(scene)` builds an original, fully procedural, code-generated
 * de_dust2-inspired map (no Valve assets, no network): sandstone walls, shuttered
 * windows, arched gateways, door chokepoints, tunnels, crates/barrels/cars, a
 * blue long container, painted A/B markers, and an out-of-bounds skyline with a
 * minaret, watchtower and radio mast.
 *
 * It adds a single THREE.Group to `scene` and returns the MapData contract
 * described in INTERFACES.md (name, group, floorSet, floorRects, colliders,
 * spawns, buyZones, bombsites, callouts).
 *
 * The module never creates a renderer, sky, fog or scene lights, except for at
 * most three small warm PointLights inside the tunnels.
 */
import { MAP_NAME as _MAP_NAME, buildLayout } from './map/plan.js';
import { createMaterials } from './map/materials.js';
import { Batcher } from './map/geo.js';
import { buildBoundaryWalls, buildPartitions, buildPortals, buildTunnels } from './map/walls.js';
import { buildFloors, buildProps } from './map/props.js';
import { buildDecor, computeWallKeepouts, computePilasterSkips } from './map/decor.js';
import { buildSkyline, buildInteriorRoofs } from './map/skyline.js';
import { shadeFloors } from './map/courtyards.js';

export const MAP_NAME = 'de_dust2';

/**
 * Build the map into `scene`.
 * @param {import('three').Object3D} scene — the lead's main scene
 * @returns MapData
 */
export function buildDust2(scene) {
  if (!scene || typeof scene.add !== 'function') {
    throw new Error('buildDust2(scene): a THREE.Object3D scene is required');
  }
  const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());
  const t0 = now();

  const layout = buildLayout();
  const { materials, uvMeta } = createMaterials();
  const batcher = new Batcher(materials, uvMeta);
  const keepouts = computeWallKeepouts();
  const pilasterSkips = computePilasterSkips();

  // ---- geometry ----
  buildFloors(batcher, layout);
  buildBoundaryWalls(batcher, layout, keepouts, pilasterSkips);
  buildPartitions(batcher, layout);
  buildPortals(batcher, layout);
  const tunnelLights = buildTunnels(batcher);
  buildDecor(batcher);
  buildProps(batcher, layout);
  buildSkyline(batcher);
  const roofInfo = buildInteriorRoofs(batcher, layout);

  // ---- merge into a handful of draw calls ----
  const { group, stats } = batcher.finalize();
  shadeFloors(group, layout.colliders);
  for (const light of tunnelLights) group.add(light);
  scene.add(group);

  const buildMs = Math.round(now() - t0);
  group.userData.dust2Stats = {
    ...stats,
    buildMs,
    colliders: layout.colliders.length,
    floorCells: layout.floorSet.size,
    interiorRoofs: roofInfo,
  };

  // A compact one-line summary for the lead's console.
  if (typeof console !== 'undefined') {
    // eslint-disable-next-line no-console
    console.info(
      `[map] ${MAP_NAME}: ${layout.floorSet.size} walkable cells, ${layout.colliders.length} colliders, ` +
        `${stats.meshes} draw batches, ${stats.triangles} tris, built in ${buildMs} ms`
    );
  }

  // MapData — return defensive copies of the data so game code cannot mutate
  // the layout constants used by the verifier.
  return {
    name: _MAP_NAME,
    group,
    floorSet: new Set(layout.floorSet),
    floorRects: layout.floorRects.map((r) => ({ ...r })),
    colliders: layout.colliders.map((c) => ({ ...c })),
    spawns: {
      T: layout.spawns.T.map((s) => ({ ...s })),
      CT: layout.spawns.CT.map((s) => ({ ...s })),
    },
    buyZones: {
      T: { ...layout.buyZones.T },
      CT: { ...layout.buyZones.CT },
    },
    bombsites: {
      A: { ...layout.bombsites.A, center: { ...layout.bombsites.A.center } },
      B: { ...layout.bombsites.B, center: { ...layout.bombsites.B.center } },
    },
    callouts: layout.callouts.map((c) => ({ ...c })),
  };
}
