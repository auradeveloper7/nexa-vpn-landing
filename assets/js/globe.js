import * as THREE from "three";
import { OrbitControls } from "../vendor/three/OrbitControls.js";

const canvas = document.getElementById("globe");
const renderer = new THREE.WebGLRenderer({
  canvas,
  antialias: true,
  alpha: true,
  powerPreference: "high-performance",
});
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.55;
renderer.setClearColor(0x000000, 0);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 600);
camera.position.set(0.06, 0.2, 4.9);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.048;
controls.enablePan = false;
controls.autoRotate = true;
controls.autoRotateSpeed = 0.22;
controls.minDistance = 3.2;
controls.maxDistance = 6.5;
controls.minPolarAngle = 0.72;
controls.maxPolarAngle = Math.PI - 0.72;
controls.rotateSpeed = 0.48;
controls.zoomSpeed = 0.42;

const loader = new THREE.TextureLoader();
const maxAniso = renderer.capabilities.getMaxAnisotropy();

function prep(tex, srgb = true) {
  if (srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = maxAniso;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

function loadTex(path, srgb = true) {
  return new Promise((resolve, reject) => {
    loader.load(path, (tex) => resolve(prep(tex, srgb)), undefined, reject);
  });
}

const sunDir = new THREE.Vector3(5.0, 1.35, 2.1).normalize();

const [dayMap, lightsMap, bumpMap, specMap, cloudMap, normalMap] = await Promise.all([
  loadTex("assets/textures/earth-day-4k.jpg"),
  loadTex("assets/textures/earth-lights.png"),
  loadTex("assets/textures/earth-bump-4k.jpg", false),
  loadTex("assets/textures/earth-water-4k.png", false),
  loadTex("assets/textures/earth-clouds-4k.png"),
  loadTex("assets/textures/earth-normal.jpg", false),
]);
normalMap.colorSpace = THREE.NoColorSpace;

const earthMat = new THREE.ShaderMaterial({
  uniforms: {
    dayMap: { value: dayMap },
    lightsMap: { value: lightsMap },
    bumpMap: { value: bumpMap },
    specMap: { value: specMap },
    cloudMap: { value: cloudMap },
    normalMap: { value: normalMap },
    sunDirection: { value: sunDir },
  },
  vertexShader: `
    attribute vec4 tangent;
    varying vec2 vUv;
    varying vec3 vView;
    varying mat3 vTBN;
    void main() {
      vUv = uv;
      vec3 N = normalize(mat3(modelMatrix) * normal);
      vec3 T = normalize(mat3(modelMatrix) * tangent.xyz);
      T = normalize(T - N * dot(N, T));
      vec3 B = normalize(cross(N, T) * tangent.w);
      vTBN = mat3(T, B, N);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vView = normalize(cameraPosition - world.xyz);
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  fragmentShader: `
    uniform sampler2D dayMap;
    uniform sampler2D lightsMap;
    uniform sampler2D bumpMap;
    uniform sampler2D specMap;
    uniform sampler2D cloudMap;
    uniform sampler2D normalMap;
    uniform vec3 sunDirection;
    varying vec2 vUv;
    varying vec3 vView;
    varying mat3 vTBN;
    void main() {
      vec3 nTex = texture2D(normalMap, vUv).xyz * 2.0 - 1.0;
      nTex.xy *= 1.15;
      vec3 n = normalize(vTBN * nTex);
      float h = texture2D(bumpMap, vUv).r;
      n = normalize(n + vTBN[2] * (h - 0.5) * 0.35);

      vec3 l = normalize(sunDirection);
      vec3 v = normalize(vView);
      float ndl = clamp(dot(n, l), -1.0, 1.0);
      float dayFactor = smoothstep(-0.22, 0.18, ndl);
      float twilight = exp(-pow(ndl * 6.5, 2.0));

      vec3 albedo = texture2D(dayMap, vUv).rgb;
      albedo = pow(albedo, vec3(0.96));
      float ocean = texture2D(specMap, vUv).r;
      albedo = mix(albedo, albedo * vec3(0.78, 0.92, 1.12), ocean * 0.55);

      float clouds = texture2D(cloudMap, vUv).r;
      float shadow = 1.0 - clouds * 0.22 * dayFactor;
      albedo *= shadow;

      vec3 ambient = albedo * vec3(0.22, 0.26, 0.34);
      vec3 diffuse = albedo * vec3(1.12, 1.08, 1.02) * (0.18 + max(ndl, 0.0) * 0.95);
      vec3 r = reflect(-l, n);
      float spec = pow(max(dot(r, v), 0.0), mix(18.0, 90.0, ocean)) * ocean;
      vec3 specular = vec3(0.72, 0.84, 1.0) * spec * dayFactor;

      vec3 lights = texture2D(lightsMap, vUv).rgb;
      vec3 night = albedo * 0.16 + lights * vec3(2.1, 1.55, 0.9);

      vec3 color = mix(night, ambient + diffuse + specular, dayFactor);
      color += vec3(1.0, 0.42, 0.16) * twilight * 0.22;
      color += vec3(0.22, 0.52, 1.0) * twilight * 0.08;

      float fresnel = pow(1.0 - max(dot(n, v), 0.0), 4.2);
      color += vec3(0.3, 0.62, 1.0) * fresnel * 0.22;
      color *= 0.94 + h * 0.1;
      gl_FragColor = vec4(color, 1.0);
    }
  `,
});

const earthGroup = new THREE.Group();
scene.add(earthGroup);

const earthGeo = new THREE.SphereGeometry(1, 256, 256);
earthGeo.computeTangents();
earthGroup.add(new THREE.Mesh(earthGeo, earthMat));

const cloudMat = new THREE.ShaderMaterial({
  uniforms: {
    cloudMap: { value: cloudMap },
    sunDirection: { value: sunDir },
  },
  transparent: true,
  depthWrite: false,
  vertexShader: `
    varying vec2 vUv;
    varying vec3 vWorldNormal;
    varying vec3 vView;
    void main() {
      vUv = uv;
      vWorldNormal = normalize(mat3(modelMatrix) * normal);
      vec4 world = modelMatrix * vec4(position, 1.0);
      vView = normalize(cameraPosition - world.xyz);
      gl_Position = projectionMatrix * viewMatrix * world;
    }
  `,
  fragmentShader: `
    uniform sampler2D cloudMap;
    uniform vec3 sunDirection;
    varying vec2 vUv;
    varying vec3 vWorldNormal;
    varying vec3 vView;
    void main() {
      float cover = texture2D(cloudMap, vUv).r;
      cover = smoothstep(0.08, 0.85, cover);
      float light = smoothstep(-0.15, 0.55, dot(normalize(vWorldNormal), normalize(sunDirection)));
      vec3 col = mix(vec3(0.35, 0.38, 0.48), vec3(1.0), light);
      float fres = pow(1.0 - max(dot(normalize(vWorldNormal), normalize(vView)), 0.0), 3.0);
      gl_FragColor = vec4(col, cover * (0.18 + light * 0.42 + fres * 0.06));
    }
  `,
});
const clouds = new THREE.Mesh(new THREE.SphereGeometry(1.017, 192, 192), cloudMat);
earthGroup.add(clouds);

earthGroup.add(
  new THREE.Mesh(
    new THREE.SphereGeometry(1.004, 128, 128),
    new THREE.ShaderMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.FrontSide,
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          vec4 world = modelMatrix * vec4(position, 1.0);
          vNormal = normalize(mat3(modelMatrix) * normal);
          vView = normalize(cameraPosition - world.xyz);
          gl_Position = projectionMatrix * viewMatrix * world;
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        varying vec3 vView;
        void main() {
          float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 2.8);
          gl_FragColor = vec4(0.35, 0.65, 1.0, 1.0) * fres * 0.18;
        }
      `,
    })
  )
);

earthGroup.add(
  new THREE.Mesh(
    new THREE.SphereGeometry(1.14, 96, 96),
    new THREE.ShaderMaterial({
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.BackSide,
      depthWrite: false,
      vertexShader: `
        varying vec3 vNormal;
        void main() {
          vNormal = normalize(normalMatrix * normal);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        varying vec3 vNormal;
        void main() {
          float intensity = pow(0.67 - dot(vNormal, vec3(0.0, 0.0, 1.0)), 6.2);
          gl_FragColor = vec4(0.28, 0.58, 1.0, 1.0) * intensity;
        }
      `,
    })
  )
);

const cities = [
  { lat: 50.11, lon: 8.68 },
  { lat: 52.52, lon: 13.4 },
  { lat: 48.85, lon: 2.35 },
  { lat: 52.37, lon: 4.9 },
  { lat: 51.5, lon: -0.12 },
  { lat: 40.71, lon: -74.0 },
  { lat: 35.68, lon: 139.69 },
  { lat: 41.01, lon: 28.97 },
  { lat: 25.2, lon: 55.27 },
  { lat: 1.35, lon: 103.82 },
  { lat: 55.75, lon: 37.62 },
  { lat: -33.86, lon: 151.2 },
];

function latLonToVec(lat, lon, r = 1.02) {
  const phi = (90 - lat) * (Math.PI / 180);
  const theta = (lon + 180) * (Math.PI / 180);
  return new THREE.Vector3(
    -r * Math.sin(phi) * Math.cos(theta),
    r * Math.cos(phi),
    r * Math.sin(phi) * Math.sin(theta)
  );
}

const markerMat = new THREE.MeshBasicMaterial({ color: 0xc4f0ff });
cities.forEach((c) => {
  const m = new THREE.Mesh(new THREE.SphereGeometry(0.005, 12, 12), markerMat);
  m.position.copy(latLonToVec(c.lat, c.lon, 1.021));
  earthGroup.add(m);
});

function arc(a, b) {
  const start = latLonToVec(a.lat, a.lon, 1.022);
  const end = latLonToVec(b.lat, b.lon, 1.022);
  const mid = start.clone().add(end).multiplyScalar(0.5).normalize().multiplyScalar(1.18);
  const curve = new THREE.QuadraticBezierCurve3(start, mid, end);
  earthGroup.add(
    new THREE.Line(
      new THREE.BufferGeometry().setFromPoints(curve.getPoints(64)),
      new THREE.LineBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.1 })
    )
  );
}
for (let i = 0; i < cities.length; i += 1) {
  arc(cities[i], cities[(i + 4) % cities.length]);
}

const starCount = 8000;
const starPos = new Float32Array(starCount * 3);
const starCol = new Float32Array(starCount * 3);
for (let i = 0; i < starCount; i += 1) {
  const r = 24 + Math.random() * 80;
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(2 * Math.random() - 1);
  starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
  starPos[i * 3 + 1] = r * Math.sin(phi) * Math.sin(theta);
  starPos[i * 3 + 2] = r * Math.cos(phi);
  const t = Math.random();
  starCol[i * 3] = 0.72 + t * 0.28;
  starCol[i * 3 + 1] = 0.8 + (1.0 - t) * 0.15;
  starCol[i * 3 + 2] = 1.0;
}
const starGeo = new THREE.BufferGeometry();
starGeo.setAttribute("position", new THREE.BufferAttribute(starPos, 3));
starGeo.setAttribute("color", new THREE.BufferAttribute(starCol, 3));
scene.add(new THREE.Points(starGeo, new THREE.PointsMaterial({
  vertexColors: true,
  size: 0.04,
  sizeAttenuation: true,
  transparent: true,
  opacity: 0.92,
})));

scene.add(new THREE.AmbientLight(0x8ea4d4, 0.55));
const sun = new THREE.DirectionalLight(0xfff6ea, 2.35);
sun.position.copy(sunDir).multiplyScalar(12);
scene.add(sun);

controls.addEventListener("start", () => {
  controls.autoRotate = false;
});
canvas.addEventListener("pointerup", () => {
  window.setTimeout(() => {
    controls.autoRotate = true;
  }, 1600);
});

function resize() {
  const parent = canvas.parentElement;
  const w = Math.max(1, parent.clientWidth);
  const h = Math.max(1, parent.clientHeight);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  renderer.setSize(w, h, false);
}
window.addEventListener("resize", resize);
if (window.ResizeObserver) new ResizeObserver(resize).observe(canvas.parentElement);
resize();

function tick() {
  clouds.rotation.y += 0.00016;
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(tick);
}
tick();
