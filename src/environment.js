import * as THREE from 'three';

/** Build a procedural sand texture for the out-of-bounds desert. */
function makeDesertTexture() {
  const size = 512;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  // Warm base.
  ctx.fillStyle = '#c9a76c';
  ctx.fillRect(0, 0, size, size);
  // Soft dune streaks.
  for (let i = 0; i < 80; i++) {
    const y = Math.random() * size;
    const h = 2 + Math.random() * 14;
    const alpha = 0.035 + Math.random() * 0.05;
    ctx.fillStyle = Math.random() < 0.5 ? `rgba(255,236,190,${alpha})` : `rgba(110,80,45,${alpha})`;
    ctx.beginPath();
    ctx.ellipse(Math.random() * size, y, size * (0.3 + Math.random() * 0.5), h, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // Fine speckle.
  for (let i = 0; i < 9000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const a = 0.03 + Math.random() * 0.08;
    ctx.fillStyle = Math.random() < 0.5 ? `rgba(255,240,205,${a})` : `rgba(80,58,30,${a})`;
    ctx.fillRect(x, y, 1 + Math.random() * 2, 1 + Math.random() * 2);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(18, 18);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

/**
 * Adds sky, sun, ambient light, desert backdrop and fog to the scene.
 * Returns handles used by the render loop.
 */
export function createEnvironment(scene, renderer) {
  scene.fog = new THREE.FogExp2(0xe0caa4, 0.0036);

  // ---------------------------------------------------------------- sky dome
  const sunDir = new THREE.Vector3(52, 76, 32).normalize();
  const skyUniforms = {
    topColor: { value: new THREE.Color(0x205090) },
    midColor: { value: new THREE.Color(0x609bd2) },
    horizonColor: { value: new THREE.Color(0xf2dfbd) },
    groundColor: { value: new THREE.Color(0xc4a374) },
    sunColor: { value: new THREE.Color(0xfff3d0) },
    sunDir: { value: sunDir.clone() },
  };
  const skyMat = new THREE.ShaderMaterial({
    uniforms: skyUniforms,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    vertexShader: /* glsl */ `
      varying vec3 vWorldPosition;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPosition = wp.xyz;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 topColor;
      uniform vec3 midColor;
      uniform vec3 horizonColor;
      uniform vec3 groundColor;
      uniform vec3 sunColor;
      uniform vec3 sunDir;
      varying vec3 vWorldPosition;
      void main() {
        vec3 dir = normalize(vWorldPosition - cameraPosition);
        float h = dir.y;
        vec3 col;
        if (h > 0.0) {
          float t = pow(clamp(h, 0.0, 1.0), 0.62);
          col = mix(mix(horizonColor, midColor, smoothstep(0.0, 0.46, t)), topColor, smoothstep(0.38, 0.98, t));
        } else {
          col = mix(horizonColor, groundColor, smoothstep(0.0, 0.12, -h));
        }
        // Warm sun bloom.
        float s = max(dot(dir, normalize(sunDir)), 0.0);
        col += sunColor * (pow(s, 1400.0) * 3.6 + pow(s, 90.0) * 0.28 + pow(s, 8.0) * 0.055);
        // Subtle horizon haze.
        col = mix(col, vec3(0.93, 0.83, 0.66), (1.0 - smoothstep(-0.02, 0.10, h)) * 0.36);
        gl_FragColor = vec4(col, 1.0);
        #include <colorspace_fragment>
      }
    `,
  });
  const sky = new THREE.Mesh(new THREE.SphereGeometry(420, 40, 24), skyMat);
  sky.renderOrder = -100;
  sky.frustumCulled = false;
  scene.add(sky);

  // ---------------------------------------------------------------- lighting
  const hemi = new THREE.HemisphereLight(0xbcd6f6, 0xb89062, 1.22);
  scene.add(hemi);

  const sun = new THREE.DirectionalLight(0xffe7bf, 2.75);
  sun.position.set(52, 76, 30);
  sun.target.position.set(0, 0, -2);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  sun.shadow.camera.left = -46;
  sun.shadow.camera.right = 46;
  sun.shadow.camera.top = 46;
  sun.shadow.camera.bottom = -46;
  sun.shadow.camera.near = 5;
  sun.shadow.camera.far = 180;
  sun.shadow.bias = -0.00045;
  sun.shadow.normalBias = 0.025;
  sun.shadow.radius = 2;
  scene.add(sun);
  scene.add(sun.target);

  // Cool bounce/fill from the opposite side (no shadows).
  const fill = new THREE.DirectionalLight(0xbcd2f0, 0.34);
  fill.position.set(-40, 28, -36);
  scene.add(fill);

  // Ambient lift, kept low so dark corners still read as shaded.
  const ambient = new THREE.AmbientLight(0xffe2bd, 0.16);
  scene.add(ambient);

  // ---------------------------------------------------------------- backdrop
  const desertTex = makeDesertTexture();
  const desert = new THREE.Mesh(
    new THREE.PlaneGeometry(900, 900),
    new THREE.MeshStandardMaterial({
      map: desertTex,
      color: 0xffffff,
      roughness: 1,
      metalness: 0,
    }),
  );
  desert.rotation.x = -Math.PI / 2;
  desert.position.y = -0.07;
  desert.receiveShadow = true;
  scene.add(desert);

  return {
    sky,
    sun,
    hemi,
    fill,
    ambient,
    desert,
    sunDir,
    skyUniforms,
  };
}
