/**
 * PartBatch — a tiny procedural modelling helper for weapons.
 *
 * Collects primitive geometries per material and merges them into one mesh per
 * material when `build()` is called. That keeps viewmodels to a handful of
 * draw calls per weapon while still allowing rich silhouettes built from boxes,
 * cylinders, capsules, extrusions, etc.
 *
 * Conventions (weapon space):
 *   - +X = right, +Y = up, -Z = forward (muzzle direction)
 *   - All dimensions are metres, matching the 1 unit = 1 m world.
 *   - `profile()` takes 2D points as [forward, up] in metres; forward maps to -Z.
 *
 * Geometries are normalised to non-indexed position/normal/uv so anything can
 * be merged together. Built geometries are owned by the returned meshes; the
 * materials are shared and must NOT be disposed here.
 */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

const _m = new THREE.Matrix4();
const _p = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);

const KEEP_ATTRS = new Set(['position', 'normal', 'uv']);

function composeMatrix(x, y, z, rx, ry, rz, sx = 1, sy = 1, sz = 1) {
  _e.set(rx, ry, rz);
  _q.setFromEuler(_e);
  _p.set(x, y, z);
  _s.set(sx, sy, sz);
  return _m.compose(_p, _q, _s);
}

/** Normalise a geometry to non-indexed position/normal/uv (safe to merge). */
function normalizeGeometry(geo) {
  let g = geo;
  if (g.index) {
    const nonIndexed = g.toNonIndexed();
    g.dispose();
    g = nonIndexed;
  }
  for (const name of Object.keys(g.attributes)) {
    if (!KEEP_ATTRS.has(name)) g.deleteAttribute(name);
  }
  if (!g.attributes.uv && g.attributes.position) {
    const n = g.attributes.position.count;
    g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(n * 2), 2));
  }
  if (!g.attributes.normal) g.computeVertexNormals();
  return g;
}

export class PartBatch {
  constructor() {
    /** @type {Map<THREE.Material, THREE.BufferGeometry[]>} */
    this.buckets = new Map();
    this.count = 0;
  }

  get isEmpty() {
    return this.count === 0;
  }

  /** Push an already-created geometry (will be normalised + transformed). */
  addGeometry(geometry, material, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const g = normalizeGeometry(geometry);
    const m = composeMatrix(x, y, z, rx, ry, rz, sx, sy, sz);
    g.applyMatrix4(m);
    let arr = this.buckets.get(material);
    if (!arr) {
      arr = [];
      this.buckets.set(material, arr);
    }
    arr.push(g);
    this.count++;
    return this;
  }

  // --- Primitives ----------------------------------------------------------

  /** Axis-aligned (or Euler-rotated) box, centred at (x,y,z). */
  box(mat, w, h, d, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0) {
    const geo = new THREE.BoxGeometry(w, h, d);
    return this.addGeometry(geo, mat, x, y, z, rx, ry, rz);
  }

  /** Rounded box for softer organic parts (stocks, grips, C4 blocks). */
  rbox(mat, w, h, d, radius, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 2) {
    const r = Math.min(radius, Math.min(w, h, d) * 0.48);
    const geo = new RoundedBoxGeometry(w, h, d, seg, r);
    return this.addGeometry(geo, mat, x, y, z, rx, ry, rz);
  }

  /** Cylinder along Z. Radius `r` at the rear (+Z) end, `rFront` at the muzzle end. */
  cylZ(mat, r, len, x = 0, y = 0, z = 0, seg = 12, rFront = r) {
    const geo = new THREE.CylinderGeometry(r, rFront, len, seg, 1, false);
    return this.addGeometry(geo, mat, x, y, z, Math.PI / 2, 0, 0);
  }

  /** Cylinder along Y. Radius `r` at the bottom (−Y), `rTop` at the top (+Y). */
  cylY(mat, r, len, x = 0, y = 0, z = 0, seg = 10, rTop = r) {
    const geo = new THREE.CylinderGeometry(rTop, r, len, seg, 1, false);
    return this.addGeometry(geo, mat, x, y, z);
  }

  /** Cylinder along X. Radius `r` at the −X end, `rPos` at the +X end. */
  cylX(mat, r, len, x = 0, y = 0, z = 0, seg = 10, rPos = r) {
    const geo = new THREE.CylinderGeometry(rPos, r, len, seg, 1, false);
    return this.addGeometry(geo, mat, x, y, z, 0, 0, Math.PI / 2);
  }

  /** Cone pointing toward +Y (rotate with rx/ry/rz as needed). */
  cone(mat, r, h, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 10) {
    const geo = new THREE.ConeGeometry(r, h, seg);
    return this.addGeometry(geo, mat, x, y, z, rx, ry, rz);
  }

  /** Sphere (scaled by sx/sy/sz for ellipsoids). */
  sphere(mat, r, x = 0, y = 0, z = 0, sx = 1, sy = 1, sz = 1, seg = 10) {
    const geo = new THREE.SphereGeometry(r, seg, Math.max(4, seg - 2));
    return this.addGeometry(geo, mat, x, y, z, 0, 0, 0, sx, sy, sz);
  }

  /** Capsule along Y (total length = len + 2r). */
  capsule(mat, r, len, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 8) {
    const geo = new THREE.CapsuleGeometry(r, Math.max(0.0001, len), 4, seg);
    return this.addGeometry(geo, mat, x, y, z, rx, ry, rz);
  }

  /** Torus. Default ring lies in the XY plane (axis Z). */
  torus(mat, R, tube, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, seg = 12, tubeSeg = 6) {
    const geo = new THREE.TorusGeometry(R, tube, tubeSeg, seg);
    return this.addGeometry(geo, mat, x, y, z, rx, ry, rz);
  }

  /**
   * Tapered cylinder between two points (p1 radius r1 → p2 radius r2).
   * Great for forearms, fingers, bipod legs, cleaning rods, straps.
   */
  rod(mat, r1, r2, p1, p2, seg = 8) {
    _a.set(p1[0], p1[1], p1[2]);
    _b.set(p2[0], p2[1], p2[2]);
    _dir.subVectors(_b, _a);
    const len = _dir.length();
    if (len < 1e-6) return this;
    _dir.normalize();
    const geo = new THREE.CylinderGeometry(r2, r1, len, seg, 1, false);
    _q.setFromUnitVectors(_up, _dir);
    _p.addVectors(_a, _b).multiplyScalar(0.5);
    _s.set(1, 1, 1);
    _m.compose(_p, _q, _s);
    const g = normalizeGeometry(geo);
    g.applyMatrix4(_m);
    let arr = this.buckets.get(mat);
    if (!arr) {
      arr = [];
      this.buckets.set(mat, arr);
    }
    arr.push(g);
    this.count++;
    return this;
  }

  /** Rounded capsule between two points. */
  capsuleBetween(mat, r, p1, p2, seg = 8) {
    _a.set(p1[0], p1[1], p1[2]);
    _b.set(p2[0], p2[1], p2[2]);
    _dir.subVectors(_b, _a);
    const len = _dir.length();
    if (len < 1e-6) return this;
    _dir.normalize();
    const geo = new THREE.CapsuleGeometry(r, Math.max(0.0001, len), 4, seg);
    _q.setFromUnitVectors(_up, _dir);
    _p.addVectors(_a, _b).multiplyScalar(0.5);
    _s.set(1, 1, 1);
    _m.compose(_p, _q, _s);
    const g = normalizeGeometry(geo);
    g.applyMatrix4(_m);
    let arr = this.buckets.get(mat);
    if (!arr) {
      arr = [];
      this.buckets.set(mat, arr);
    }
    arr.push(g);
    this.count++;
    return this;
  }

  /**
   * Extruded side-profile (a flat 2D outline extruded across X).
   *
   * `pts`: array of [forward, up] in metres relative to (x, y, z). Forward maps
   * to −Z. `thickness` is the total width along X (centred on x).
   * `opts.holes`: array of hole outlines (same [forward, up] format).
   * `opts.bevel`: small bevel size in metres (0 = crisp edges).
   */
  profile(mat, pts, thickness, x = 0, y = 0, z = 0, opts = {}) {
    const { holes = [], bevel = 0, bevelSegments = 1, curveSegments = 6 } = opts;
    const shape = new THREE.Shape();
    pts.forEach(([u, v], i) => (i === 0 ? shape.moveTo(u, v) : shape.lineTo(u, v)));
    shape.closePath();
    for (const hole of holes) {
      const path = new THREE.Path();
      hole.forEach(([u, v], i) => (i === 0 ? path.moveTo(u, v) : path.lineTo(u, v)));
      path.closePath();
      shape.holes.push(path);
    }
    const depth = Math.max(0.0005, thickness - bevel * 2);
    const geo = new THREE.ExtrudeGeometry(shape, {
      depth,
      steps: 1,
      curveSegments,
      bevelEnabled: bevel > 0,
      bevelThickness: bevel,
      bevelSize: bevel,
      bevelSegments,
    });
    // Shape (u, v, w) -> weapon (w, v, -u): forward becomes -Z, extrusion becomes X.
    geo.rotateY(Math.PI / 2);
    geo.translate(-thickness / 2 + x, y, z);
    return this.addGeometry(geo, mat, 0, 0, 0);
  }

  /**
   * Merge another PartBatch into this one, applying a transform to all of its
   * geometry (used to stamp hand poses / sub-assemblies into a gun).
   */
  addBatch(other, x = 0, y = 0, z = 0, rx = 0, ry = 0, rz = 0, sx = 1, sy = 1, sz = 1) {
    const m = composeMatrix(x, y, z, rx, ry, rz, sx, sy, sz);
    for (const [mat, geos] of other.buckets) {
      let arr = this.buckets.get(mat);
      if (!arr) {
        arr = [];
        this.buckets.set(mat, arr);
      }
      for (const g of geos) {
        g.applyMatrix4(m);
        arr.push(g);
        this.count++;
      }
    }
    other.buckets.clear();
    other.count = 0;
    return this;
  }

  /** Dispose any unbuilt geometries (e.g. on failure). */
  dispose() {
    for (const geos of this.buckets.values()) for (const g of geos) g.dispose();
    this.buckets.clear();
    this.count = 0;
  }

  /**
   * Merge everything into a Group with one mesh per material.
   * @param {string} name
   * @param {{ frustumCulled?: boolean }} [opts]
   */
  build(name = 'batch', opts = {}) {
    const { frustumCulled = false } = opts;
    const group = new THREE.Group();
    group.name = name;
    for (const [mat, geos] of this.buckets) {
      if (!geos.length) continue;
      let merged;
      if (geos.length === 1) {
        merged = geos[0];
      } else {
        merged = mergeGeometries(geos, false);
        if (!merged) {
          // Extremely defensive fallback: keep separate meshes.
          for (let i = 0; i < geos.length; i++) {
            const mesh = new THREE.Mesh(geos[i], mat);
            mesh.name = `${name}:${mat.name || 'mat'}#${i}`;
            mesh.frustumCulled = frustumCulled;
            group.add(mesh);
          }
          continue;
        }
        for (const g of geos) g.dispose();
      }
      const mesh = new THREE.Mesh(merged, mat);
      mesh.name = `${name}:${mat.name || 'mat'}`;
      mesh.frustumCulled = frustumCulled;
      mesh.castShadow = false;
      mesh.receiveShadow = false;
      group.add(mesh);
    }
    this.buckets.clear();
    this.count = 0;
    return group;
  }
}

/** Recursively dispose geometries of a built group (materials are shared). */
export function disposeGroupGeometries(group) {
  if (!group) return;
  group.traverse((obj) => {
    if (obj.isMesh && obj.geometry) obj.geometry.dispose();
  });
}
