import * as THREE from 'three';
import { addBox, addCone, addCylinder, addCylinderC, addSphere } from './geo.js';

function lantern(b, x, z, top) {
  addCylinder(b, 'metal', x, top, z, 0.009, 0.009, 2.81 - top, { radialSeg: 5 });
  const octagon = { radialSeg: 8 };
  addCone(b, 'metal', x, top - 0.12, z, 0.14, 0.12, octagon);
  addCylinder(b, 'lanternGlow', x, top - 0.32, z, 0.105, 0.09, 0.2, octagon);
  addCylinder(b, 'metal', x, top - 0.4, z, 0.12, 0.025, 0.08, octagon);
  for (let i = 0; i < 8; i++) {
    const a = i * Math.PI / 4;
    addBox(b, 'metal', x + 0.1 * Math.cos(a), top - 0.22, z + 0.1 * Math.sin(a), 0.016, 0.22, 0.016);
  }
}

function citrus(b, x, z, color) {
  addBox(b, 'woodDark', x, 1.025, z, 0.69, 0.05, 0.56);
  for (const side of [-1, 1]) {
    addBox(b, 'wood', x, 1.075, z + side * 0.27, 0.69, 0.13, 0.026);
    addBox(b, 'wood', x + side * 0.33, 1.075, z, 0.03, 0.13, 0.51);
  }
  for (let layer = 0; layer < 2; layer++) {
    for (let i = 0; i < 4 - layer; i++) {
      for (let j = 0; j < 3 - layer; j++) {
        const cx = x + (i - 1.5 + layer / 2) * 0.156;
        const cz = z + (j - 1 + layer / 2) * 0.156;
        addSphere(b, color, cx, 1.125 + layer * 0.11, cz, 0.08, { wSeg: 7, hSeg: 4 });
      }
    }
  }
}

function sunburst(b, x, y, z) {
  const face = { rotX: Math.PI / 2, radialSeg: 32 };
  addCylinderC(b, 'woodDark', x, y, z, 0.46, 0.46, 0.06, face);
  addCylinderC(b, 'domeTeal', x, y, z - 0.035, 0.43, 0.43, 0.025, face);
  addCylinderC(b, 'spiceYellow', x, y, z - 0.053, 0.145, 0.145, 0.02, face);
  for (let i = 0; i < 16; i++) {
    const a = i * Math.PI / 8;
    const ray = new THREE.CircleGeometry(0.105, 4);
    ray.scale(1, 0.42, 1);
    ray.rotateY(Math.PI);
    ray.rotateZ(a);
    ray.translate(x + Math.cos(a) * 0.28, y + Math.sin(a) * 0.28, z - 0.055);
    b.add(i % 2 ? 'dishCream' : 'spiceYellow', ray);
  }
}

export function addStall(b, { x, z, w, d }) {
  const front = z - d / 2;
  addBox(b, 'woodDark', x, 0.48, z, w, 0.96, d);
  addBox(b, 'wood', x, 0.96, z, w + 0.04, 0.08, d + 0.04);
  addBox(b, 'carpet', x, 0.49, front - 0.01, w - 0.15, 0.79, 0.025, { uvSwap: true });
  for (const side of [-1, 1]) {
    addBox(b, 'spiceYellow', x, 0.49 + side * 0.4, front - 0.02, w - 0.12, 0.025, 0.03);
    lantern(b, x + side * 0.87, z - 0.23, side > 0 ? 2.19 : 2.36);
    citrus(b, x - 0.35 + side * 0.37, z - 0.135, side > 0 ? 'fruitGreen' : 'fruitOrange');
  }
  for (const [dx, dz, color] of [[0.58, -0.22, 'spiceYellow'], [0.96, -0.22, 'spiceRed'], [0.77, 0.1, 'fruitOrange']]) {
    addCylinder(b, 'terracotta', x + dx, 1, z + dz, 0.175, 0.105, 0.12);
    addCylinder(b, 'dishCream', x + dx, 1.11, z + dz, 0.18, 0.18, 0.025);
    addCone(b, color, x + dx, 1.135, z + dz, 0.16, 0.16);
  }

  const back = z + d / 2;
  sunburst(b, x, 2.12, back + 0.255);
  addBox(b, 'woodDark', x, 1.52, back + 0.11, w, 0.07, 0.36);
  for (const side of [-1, 1]) {
    addBox(b, 'wood', x + side * 1.05, 1.25, back + 0.21, 0.08, 0.5, 0.13);
    for (let i = 0; i < 3; i++) {
      const cx = x + side * (0.59 + i * 0.25);
      const h = [0.24, 0.39, 0.29][i];
      const glaze = ['dishCream', 'domeTeal', 'terracotta'][i];
      addCylinder(b, glaze, cx, 1.555, back + 0.1, 0.115, 0.075, h * 0.7);
      addCylinder(b, glaze, cx, 1.555 + h * 0.7, back + 0.1, 0.055, 0.115, h * 0.3);
      addCylinder(b, 'spiceYellow', cx, 1.555 + h, back + 0.1, 0.07, 0.07, 0.025);
    }
  }
}
