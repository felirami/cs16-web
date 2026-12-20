import * as THREE from 'three';

export function makeMosaic(glaze, inlay) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#d5be94';
  ctx.fillRect(0, 0, 128, 128);
  ctx.fillStyle = glaze;
  ctx.fillRect(2, 2, 124, 124);
  ctx.translate(64, 64);
  ctx.lineWidth = 5;
  ctx.strokeStyle = '#efd7ac';
  ctx.fillStyle = inlay;
  for (let i = 0; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(-44, -61);
    ctx.lineTo(-61, -44);
    ctx.lineTo(-61, -61);
    ctx.fill();
    ctx.beginPath();
    ctx.moveTo(0, -56);
    ctx.lineTo(13, -32);
    ctx.lineTo(38, -38);
    ctx.lineTo(32, -13);
    ctx.lineTo(56, 0);
    ctx.stroke();
    ctx.rotate(Math.PI / 2);
  }
  ctx.rotate(Math.PI / 4);
  ctx.fillRect(-16, -16, 32, 32);
  ctx.strokeRect(-16, -16, 32, 32);
  return canvas;
}

const atlasSize = 1024;
const extent = 48;
const scale = atlasSize / (2 * extent);

export function shadeFloors(group, colliders) {
  const pixels = new Uint8Array(atlasSize * atlasSize).fill(255);
  for (const c of colliders) {
    if (c.minY > 0.1) continue;
    const cx = (c.minX + c.maxX) * 0.5;
    const cz = (c.minZ + c.maxZ) * 0.5;
    const rx = (c.maxX - c.minX) * 0.5;
    const rz = (c.maxZ - c.minZ) * 0.5;
    const reach = Math.min(1.25, 0.45 + c.maxY * 0.18);
    const start = v => Math.max(0, Math.floor((v - reach + extent) * scale));
    const end = v => Math.min(atlasSize, Math.ceil((v + reach + extent) * scale));
    const x1 = end(c.maxX);
    const z1 = end(c.maxZ);
    for (let z = start(c.minZ); z < z1; z++) {
      const dz = Math.abs((z + 0.5) / scale - extent - cz);
      for (let x = start(c.minX); x < x1; x++) {
        const dx = Math.abs((x + 0.5) / scale - extent - cx);
        const distance = c.kind === 'barrel'
          ? Math.max(0, Math.sqrt(dx * dx + dz * dz) - rx)
          : Math.sqrt(Math.max(0, dx - rx) ** 2 + Math.max(0, dz - rz) ** 2);
        const weight = Math.max(0, 1 - distance / reach);
        const index = z * atlasSize + x;
        pixels[index] = Math.min(pixels[index], 255 - 214 * weight ** 3);
      }
    }
  }
  const ao = new THREE.DataTexture(pixels, atlasSize, atlasSize, THREE.RedFormat);
  ao.channel = 1;
  ao.magFilter = ao.minFilter = THREE.LinearFilter;
  ao.needsUpdate = true;
  const floors = new Set(['paving', 'sitePaving', 'tunnelFloor', 'decalA', 'decalB']);
  for (const mesh of group.children) {
    if (!floors.has(mesh.material?.name)) continue;
    const pos = mesh.geometry.attributes.position;
    const uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
    for (let i = 0; i < pos.count; i++) {
      uv.setXY(i, 0.5 + pos.getX(i) / (2 * extent), 0.5 + pos.getZ(i) / (2 * extent));
    }
    mesh.geometry.setAttribute('uv1', uv);
    mesh.material.aoMap = ao;
  }
}
