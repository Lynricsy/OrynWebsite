import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, ClampToEdgeWrapping, CylinderGeometry,
  DoubleSide, Group, InstancedBufferAttribute, InstancedMesh, MirroredRepeatWrapping, Object3D, PlaneGeometry,
  Mesh, Points, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, TextureLoader, TorusGeometry, Vector2, Vector3,
  type Camera, type Texture, type WebGLRenderer, type WebGLRenderTarget,
} from 'three';
import { NOISE_GLSL } from '../../engine/glsl';

/**
 * E6 镜下倒置世界（t-plunge 的 B 侧、projects、memory 共用）。
 *
 * 水面是 y = 0 的平面。碑都是关于水面对称的一整块（-h..h）：从水面上看，下半截就是倒影；
 * 潜到水下，倒影成了真的——倒立的碑林、脚下的天（镜像天穹）、头顶一圆斯涅尔窗。
 * 仓库碑与水下道具只存在于镜中（"每一面镜子，都存着一份"），相机在水面上时隐藏。
 */

/** Afternoon sun (exterior) – ahead-right of the apex camera that looks down -z. */
export const SUN = new Vector3(0.452, 0.616, -0.645).normalize();
export const MAIN = { hw: 7, h: 64 } as const;

export interface Repo {
  name: string;
  x: number;
  z: number;
  w: number;
  h: number;
  /** 14 daily turn counts, oldest first (shape read off the /projects overview capture). */
  curve: number[];
}

/** The three repos of the mock workspace (projects-overview capture). */
export const REPOS: Repo[] = [
  { name: 'Oryn', x: -7.5, z: 248, w: 5.6, h: 40, curve: [2.2, 1.6, 1.8, 2.2, 2.4, 1.5, 2.5, 1.2, 1.1, 2.0, 1.4, 2.3, 1.9, 3.2] },
  { name: 'oryn-core', x: 9, z: 263, w: 6.2, h: 30, curve: [3.2, 2.0, 0.9, 2.0, 0.9, 1.6, 0.9, 0.9, 2.2, 3.2, 2.2, 0.9, 0.9, 1.8] },
  { name: 'notes', x: 1.8, z: 292, w: 5.6, h: 21, curve: [0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15, 0.15] },
];

/** Where memory's three plates and the SSH anchor chain live. */
export const MEM = {
  win: new Vector2(1, 330),
  plates: [new Vector3(-6.4, -7.2, 322), new Vector3(1.4, -4.6, 327), new Vector3(8.6, -8.4, 322)],
  chainEnd: new Vector3(34, -62, 440),
} as const;

/** projects ends / memory starts here (no transition between them: the cut must be invisible). */
export const HANDOFF = { x: -7.5, y: -7, z: 237.0, pitch: -1.5 * (Math.PI / 180), yaw: Math.PI } as const;
/** Inscription plates on the repo monoliths: top edge (y), width as a fraction of the body, height / width. */
export const INSCRIPTION = { top: -1.2, wFrac: 0.86, aspect: 372 / 560 } as const;
/** Oryn's project page set into its monolith's face at HANDOFF.y (world width, height / width). */
export const HOME_CARD = { w: 5.0, aspect: 390 / 1040 } as const;

const COMMON = /* glsl */`
  uniform sampler2D tSky; uniform vec3 uSun; uniform float uTime, uSkyI, uFogK;
  uniform vec2 uWinC; uniform float uWinR;
  ${NOISE_GLSL}
  const vec3 FOG_UP = vec3(0.105, 0.42, 0.44);
  const vec3 FOG_MID = vec3(0.026, 0.135, 0.15);
  const vec3 FOG_DN = vec3(0.005, 0.03, 0.036);
  /** The brine mirror gives back less than it receives: reflections sit clearly under the sky. */
  const vec3 REFL = vec3(0.5, 0.57, 0.6);
  uniform vec2 uRingC; uniform float uRingR, uRingA;
  /** Impact rings (signed height) at a point on the surface. */
  float ringAt(vec2 xz){
    float rr = length(xz - uRingC);
    float spread = 2.0 + uRingR * 0.18;
    return sin((rr - uRingR) * 2.4) * exp(-pow((rr - uRingR) / spread, 2.0)) * uRingA;
  }
  /** Schlick Fresnel; the clamp keeps pow() off negative bases (NaN that bloom would smear over the frame). */
  float schlick(float f0, float c){ float k = clamp(1.0 - c, 0.0, 1.0); float k2 = k * k; return f0 + (1.0 - f0) * k2 * k2 * k; }
  vec3 fogCol(vec3 d){
    return d.y > 0.0 ? mix(FOG_MID, FOG_UP, smoothstep(0.0, 0.85, d.y)) : mix(FOG_MID, FOG_DN, smoothstep(0.0, -0.7, d.y));
  }
  vec3 sky(vec3 d){
    float az = atan(d.x, -d.z);
    float el = asin(clamp(d.y, 0.0, 1.0));
    vec3 t = texture2D(tSky, vec2(az / 2.0944 + 0.5, 0.08 + el / 0.72 * 0.9)).rgb;
    // the plate is a cobalt postcard: grade it into the salt flat's grey-teal (hero sky); clouds stay neutral
    float l = dot(t, vec3(0.2126, 0.7152, 0.0722));
    float blue = smoothstep(0.05, 0.4, t.b - t.r);
    vec3 c = l * mix(vec3(1.0), vec3(0.6, 1.0, 1.1) * 1.35, blue);
    c = mix(c, vec3(0.022, 0.07, 0.08), smoothstep(0.45, 0.95, el));
    c = mix(c, vec3(0.9, 0.84, 0.72), exp(-el * 22.0) * 0.5);
    float s = max(dot(d, uSun), 0.0);
    c += vec3(1.0, 0.95, 0.86) * (pow(s, 3000.0) * 80.0 + pow(s, 80.0) * 0.7 + pow(s, 8.0) * 0.06);
    return c * uSkyI;
  }
  float caustic(vec2 uv, float t){
    vec2 p = mod(uv * 6.28318, 6.28318) - 250.0;
    vec2 i = p; float c = 1.0; float inten = 0.005;
    for (int n = 0; n < 4; n++){
      float tt = t * (1.0 - (3.5 / float(n + 1)));
      i = p + vec2(cos(tt - i.x) + sin(tt + i.y), sin(tt - i.y) + cos(tt + i.x));
      c += 1.0 / length(vec2(p.x / (sin(i.x + tt) / inten), p.y / (cos(i.y + tt) / inten)));
    }
    c /= 4.0; c = 1.17 - pow(c, 1.4);
    return min(pow(abs(c), 8.0), 4.0);
  }
  /** Aerial haze above the water; Beer–Lambert water + teal in-scatter when the camera is under. */
  vec3 medium(vec3 col, vec3 P){
    vec3 cam = cameraPosition;
    vec3 dv = P - cam; float L = length(dv); vec3 dir = dv / max(L, 1e-4);
    if (cam.y >= 0.0) {
      float haze = 1.0 - exp(-L / 2600.0);
      return mix(col, vec3(0.5, 0.62, 0.8) * uSkyI, haze * 0.3);
    }
    float w = P.y <= 0.0 ? L : L * (-cam.y) / max(P.y - cam.y, 1e-3);
    col *= exp(-w * vec3(0.05, 0.013, 0.011));
    return mix(col, fogCol(dir), 1.0 - exp(-w * uFogK));
  }`;

const WORLD_VS = /* glsl */`
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const DOME_FS = /* glsl */`${COMMON}
  varying vec3 vW;
  void main(){
    vec3 d = normalize(vW - cameraPosition);
    vec3 col = sky(vec3(d.x, abs(d.y), d.z));
    if (d.y < 0.0) col *= cameraPosition.y >= 0.0 ? REFL : vec3(0.84, 0.9, 0.93);
    if (cameraPosition.y < 0.0) {
      // above: water path to the surface; below: the mirrored sky "beneath your feet", seen through ~40 m of brine
      float w = d.y > 0.0 ? (-cameraPosition.y) / max(d.y, 0.03) : 34.0;
      col *= exp(-w * vec3(0.05, 0.013, 0.011));
      col = mix(col, fogCol(d), 1.0 - exp(-w * uFogK));
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

const MONO_VS = /* glsl */`
  attribute vec4 aInfo;
  varying vec3 vW; varying vec3 vN; varying vec3 vO; varying vec3 vS; varying vec4 vInfo;
  void main(){
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vW = w.xyz; vO = position; vInfo = aInfo;
    vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    vS = vec3(length(instanceMatrix[0].xyz), length(instanceMatrix[1].xyz), length(instanceMatrix[2].xyz));
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const MONO_FS = /* glsl */`${COMMON}
  uniform float uOculus; uniform float uCurves[42]; uniform float uActivity;
  varying vec3 vW; varying vec3 vN; varying vec3 vO; varying vec3 vS; varying vec4 vInfo;
  float curveAt(float k, float v){
    float x = clamp(v, 0.0, 1.0) * 13.0;
    int i = int(floor(x)); int b = int(k + 0.5) * 14;
    return mix(uCurves[b + i], uCurves[b + min(i + 1, 13)], fract(x));
  }
  vec3 litStone(vec3 P, vec3 N, vec3 cam, float edge){
    vec3 V = normalize(cam - P); vec3 R = reflect(-V, N);
    float F = schlick(0.04, dot(N, V));
    vec3 env = min(sky(vec3(R.x, abs(R.y), R.z)), vec3(1.0));
    vec3 c = vec3(0.003, 0.0035, 0.004) * (0.5 + max(dot(N, uSun), 0.0)) * uSkyI;
    c += env * (F * 0.45 + 0.004);
    float s = max(dot(R, uSun), 0.0);
    c += vec3(1.0, 0.96, 0.9) * (pow(s, 300.0) * 3.0 + pow(s, 24.0) * 0.04) * uSkyI;
    c += env * edge * 0.35;
    return c;
  }
  void main(){
    vec3 P = vW, N = normalize(vN), cam = cameraPosition;
    vec3 nn = abs(N);
    vec3 dist = (0.5 - abs(vO)) * vS;
    float e = nn.x > 0.5 ? min(dist.y, dist.z) : nn.y > 0.5 ? min(dist.x, dist.z) : min(dist.x, dist.y);
    float edge = exp(-e * 12.0);
    vec3 col;
    if (cam.y >= 0.0 && P.y < 0.0) {
      col = litStone(vec3(P.x, -P.y, P.z), vec3(N.x, -N.y, N.z), vec3(cam.x, -cam.y, cam.z), edge) * REFL;
    } else if (cam.y < 0.0 && P.y < 0.0) {
      vec3 V = normalize(cam - P); vec3 R = reflect(-V, N);
      float F = schlick(0.04, dot(N, V));
      col = vec3(0.003, 0.007, 0.008) + fogCol(R) * (F * 1.3 + 0.05) + FOG_UP * edge * 0.35 * exp(P.y / 30.0);
      vec2 cuv = (nn.y > 0.5 ? P.xz : vec2(P.x + P.z, P.y * 0.8)) * 0.09;
      float c = caustic(cuv + vInfo.w * 3.7, uTime * 0.32);
      float act = 1.0;
      if (vInfo.y > -0.5) {
        // the repo's last 14 days run down the body: strong days ripple bright, quiet days stay dark
        act = mix(1.0, 0.15 + 2.6 * curveAt(vInfo.y, 1.0 - (-P.y / vInfo.z)) / 3.2, uActivity);
        // the inscription (and Oryn's project page) are set into a calm, dark slate: no caustics under the UI
        if (N.z < -0.5) {
          float hp = vS.x * ${(INSCRIPTION.wFrac * INSCRIPTION.aspect).toFixed(4)};
          float plate = (1.0 - smoothstep(${(INSCRIPTION.wFrac / 2).toFixed(3)}, ${(INSCRIPTION.wFrac / 2 + 0.04).toFixed(3)}, abs(vO.x)))
            * smoothstep(${INSCRIPTION.top.toFixed(2)} - hp - 0.6, ${INSCRIPTION.top.toFixed(2)} - hp - 0.15, P.y)
            * (1.0 - smoothstep(${INSCRIPTION.top.toFixed(2)} + 0.1, ${INSCRIPTION.top.toFixed(2)} + 0.5, P.y));
          float hh = ${(HOME_CARD.w * HOME_CARD.aspect / 2).toFixed(3)};
          float home = step(vInfo.y, 0.5) * (1.0 - smoothstep(hh + 0.15, hh + 0.6, abs(P.y - ${HANDOFF.y.toFixed(2)})));
          float calm = max(plate, home);
          act *= 1.0 - 0.94 * calm;
          col *= 1.0 - 0.55 * calm;
        }
      }
      col += vec3(0.42, 1.0, 0.9) * c * exp(P.y / 24.0) * 0.85 * act;
    } else {
      col = litStone(P, N, cam, edge);
    }
    // the impact rings slap against each body where it meets the surface
    col += vec3(0.7, 1.0, 0.96) * abs(ringAt(P.xz)) * exp(-abs(P.y) * 2.5) * 2.2;
    if (vInfo.x > 0.5 && nn.y > 0.9) {
      float r = length(P.xz);
      float disc = 1.0 - smoothstep(1.9, 2.2, r);
      col = mix(col, vec3(1.0, 0.7, 0.3) * 7.0 * uOculus, disc * min(uOculus, 1.0));
      col += vec3(1.0, 0.72, 0.36) * exp(-abs(r - 2.15) * 8.0) * 2.0 * uOculus;
    }
    col = medium(col, P);
    // thin grazing edges must never become bloom bombs (or NaN) in the half-float target
    gl_FragColor = vec4(any(isnan(col)) ? vec3(0.0) : clamp(col, 0.0, 12.0), 1.0);
  }`;

const SURFACE_FS = /* glsl */`${COMMON}
  varying vec3 vW;
  void main(){
    vec3 P = vW, cam = cameraPosition;
    vec3 d = normalize(P - cam);
    vec2 q = P.xz * 0.3 + uTime * 0.04;
    float h0 = fbm(q);
    vec2 gr = vec2(fbm(q + vec2(0.06, 0.0)) - h0, fbm(q + vec2(0.0, 0.06)) - h0) / 0.06;
    vec2 rv = P.xz - uRingC;
    float ring = ringAt(P.xz);
    vec2 nxz = gr * 0.05 + normalize(rv + 1e-4) * ring * 0.45;
    vec3 n = normalize(vec3(-nxz.x, 1.0, -nxz.y));
    if (cam.y >= 0.0) {
      vec3 R = reflect(d, n);
      float F = schlick(0.02, dot(-d, n));
      float s = max(dot(R, uSun), 0.0);
      vec3 glint = vec3(1.0, 0.96, 0.88) * (pow(s, 1400.0) * 60.0 + pow(s, 120.0) * 0.25) * uSkyI;
      float a = clamp((1.0 - F) * 0.3 + abs(ring) * 0.5, 0.0, 0.85);
      vec3 base = mix(vec3(0.07, 0.11, 0.13) * uSkyI, sky(vec3(R.x, abs(R.y), R.z)), clamp(abs(ring) * 1.2, 0.0, 1.0));
      vec3 col = medium(base, P);
      gl_FragColor = vec4(col * a + glint, a);
    } else {
      float wob = (noise(P.xz * 0.12 + uTime * 0.08) - 0.5) * 6.0 + (noise(P.xz * 0.5 - uTime * 0.1) - 0.5) * 1.5;
      float wd = length(P.xz - uWinC) + wob;
      float inside = 1.0 - smoothstep(uWinR - 3.5, uWinR, wd);
      vec3 tir = fogCol(vec3(d.x, -d.y, d.z)) * 1.35;
      // caustics flatten into stripes at grazing angles: let them fade there into the plain mirror of the deep
      float c = caustic(P.xz * 0.035 + gr * 0.02, uTime * 0.22) * smoothstep(0.04, 0.35, abs(d.y));
      tir += vec3(0.4, 0.95, 0.92) * (c * 0.4 + abs(ring) * 0.8 * mix(0.3, 1.0, smoothstep(0.05, 0.4, abs(d.y))));
      vec3 col = medium(tir, P);
      float a = 1.0 - inside;
      float rim = exp(-abs(wd - uWinR + 1.2) * 0.45);
      vec3 rimC = vec3(0.85, 1.0, 0.98) * rim * 0.13 * exp(-length(P - cam) * uFogK * 0.6);
      gl_FragColor = vec4(col * a + rimC, a);
    }
  }`;

const RAYS_FS = /* glsl */`${COMMON}
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec3 V = normalize(cameraPosition - vW);
    float ndv = abs(dot(normalize(vN), V));
    float ang = atan(vW.x - uWinC.x, vW.z - uWinC.y);
    float st = pow(fbm(vec2(ang * 9.0, uTime * 0.04)), 2.2) * 1.6;
    float depth = clamp(-vW.y / 75.0, 0.0, 1.0);
    float a = pow(ndv, 1.4) * st * pow(1.0 - depth, 1.6) * smoothstep(0.0, 3.0, -vW.y);
    a *= exp(-length(vW - cameraPosition) * uFogK * 0.7) * smoothstep(4.0, 14.0, length(vW - cameraPosition));
    gl_FragColor = vec4(vec3(0.55, 1.0, 0.94) * a * 0.32, 1.0);
  }`;

const MOTE_VS = /* glsl */`
  attribute float aSeed; uniform float uTime, uPx; varying float vB;
  void main(){
    vec3 p = position;
    p.y += sin(uTime * 0.21 + aSeed * 40.0) * 0.6 + uTime * 0.05 * fract(aSeed * 3.3);
    p.x += cos(uTime * 0.17 + aSeed * 23.0) * 0.5;
    vec4 mv = modelViewMatrix * vec4(p, 1.0);
    vB = (0.3 + 0.7 * fract(aSeed * 9.1)) * exp(mv.z * 0.03);
    gl_Position = projectionMatrix * mv;
    gl_PointSize = uPx * (0.4 + fract(aSeed * 5.7)) / max(-mv.z, 0.5);
  }`;
const MOTE_FS = /* glsl */`
  varying float vB;
  void main(){
    float a = smoothstep(0.5, 0.0, length(gl_PointCoord - 0.5));
    gl_FragColor = vec4(vec3(0.6, 1.0, 0.95) * a * a * vB * 0.35, 1.0);
  }`;

const SHARD_VS = /* glsl */`
  attribute vec4 aBase; uniform float uRise, uTime;
  varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying float vSeed; varying float vRecall;
  mat3 rotY(float a){ float c = cos(a), s = sin(a); return mat3(c, 0.0, -s, 0.0, 1.0, 0.0, s, 0.0, c); }
  mat3 rotX(float a){ float c = cos(a), s = sin(a); return mat3(1.0, 0.0, 0.0, 0.0, c, s, 0.0, -s, c); }
  void main(){
    float seed = aBase.w;
    float recall = step(0.62, fract(seed * 7.13));
    float up = uRise * (2.0 + 6.0 * fract(seed * 3.7)) * (0.35 + recall * 1.4);
    mat3 r = rotY(uTime * 0.12 * (fract(seed * 5.1) - 0.5) + seed * 6.28) * rotX(0.5 * sin(seed * 11.0) + uTime * 0.05);
    float s = 0.2 + 0.55 * fract(seed * 13.7);
    vec3 p = aBase.xyz + vec3(0.0, up, 0.0) + r * (position * s);
    vW = (modelMatrix * vec4(p, 1.0)).xyz;
    vN = normalize(mat3(modelMatrix) * (r * vec3(0.0, 0.0, 1.0)));
    vUv = uv; vSeed = seed; vRecall = recall * uRise;
    gl_Position = projectionMatrix * viewMatrix * vec4(vW, 1.0);
  }`;
const SHARD_FS = /* glsl */`${COMMON}
  varying vec3 vW; varying vec3 vN; varying vec2 vUv; varying float vSeed; varying float vRecall;
  void main(){
    vec2 p = vUv - 0.5;
    // irregular shard: three random half-planes
    float m = 1.0;
    for (int i = 0; i < 3; i++){
      float a = vSeed * 17.0 + float(i) * 2.2 + sin(vSeed * 31.0 + float(i));
      vec2 n = vec2(cos(a), sin(a));
      m = min(m, 0.36 - dot(p, n) + 0.06 * sin(vSeed * 9.0 + float(i) * 4.0));
    }
    if (m < 0.0) discard;
    vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
    if (dot(N, V) < 0.0) N = -N;
    vec3 R = reflect(-V, N);
    float F = schlick(0.08, dot(N, V));
    vec3 col = sky(vec3(R.x, abs(R.y), R.z)) * (0.35 + F) * vec3(0.8, 0.95, 1.0);
    col = mix(col, fogCol(R) * 1.4, 0.35);
    col += vec3(0.7, 1.0, 0.96) * exp(-m * 70.0) * (0.6 + 2.2 * vRecall);
    col *= 0.7 + 1.4 * vRecall;
    gl_FragColor = vec4(medium(col, vW), 1.0);
  }`;

const CHAIN_FS = /* glsl */`${COMMON}
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec3 N = normalize(vN), V = normalize(cameraPosition - vW);
    vec3 R = reflect(-V, N);
    float F = schlick(0.06, dot(N, V));
    vec3 col = vec3(0.01, 0.012, 0.012) + fogCol(R) * (F * 1.6 + 0.1);
    float c = caustic(vec2(vW.x + vW.z, vW.y) * 0.12, uTime * 0.3);
    col += vec3(0.5, 1.0, 0.92) * c * 0.6 * exp(vW.y / 30.0) * max(N.y, 0.0);
    gl_FragColor = vec4(medium(col, vW), 1.0);
  }`;

const CHAIN_VS = /* glsl */`
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec4 w = modelMatrix * instanceMatrix * vec4(position, 1.0);
    vW = w.xyz; vN = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

function lcg(seed: number): () => number {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
}

export class MirrorWorld {
  readonly scene = new Scene();
  /** Everything that exists only inside the mirror (hidden while the camera is above the water). */
  readonly under = new Group();
  readonly u = {
    tSky: { value: null as Texture | null },
    uSun: { value: SUN.clone() }, uTime: { value: 0 }, uSkyI: { value: 1 }, uFogK: { value: 1 / 55 },
    uWinC: { value: new Vector2(0, 268) }, uWinR: { value: 30 },
    uRingC: { value: new Vector2(0, 200) }, uRingR: { value: 0 }, uRingA: { value: 0 },
    uOculus: { value: 0 }, uActivity: { value: 1 },
    uCurves: { value: REPOS.flatMap(r => r.curve) },
    uRise: { value: 0 }, uPx: { value: 30 },
  };
  readonly shards: InstancedMesh;
  readonly chain: InstancedMesh;
  readonly rays: Group;
  /** Resolves once the sky plate is decoded (the world owns it: it outlives either chapter). */
  readonly ready: Promise<void>;
  private readonly dome: Mesh;
  private readonly disposables: { dispose(): void }[] = [];
  private readonly owned: [Object3D, string][] = [];

  constructor() {
    const { promise, resolve, reject } = Promise.withResolvers<void>();
    this.ready = promise;
    const sky = new TextureLoader().load('/env/g3-goldmirror/sky.jpg', () => resolve(), undefined, e => reject(new Error(`sky plate: ${String(e)}`)));
    sky.colorSpace = SRGBColorSpace;
    sky.wrapS = MirroredRepeatWrapping;
    sky.wrapT = ClampToEdgeWrapping;
    sky.anisotropy = 4;
    this.disposables.push(sky);
    this.u.tSky.value = sky;
    const U = this.u;
    const mat = (vs: string, fs: string, extra: Partial<ConstructorParameters<typeof ShaderMaterial>[0]> = {}) => {
      const m = new ShaderMaterial({ uniforms: U, vertexShader: vs, fragmentShader: fs, ...extra });
      this.disposables.push(m);
      return m;
    };
    const geo = <G extends BufferGeometry>(g: G): G => (this.disposables.push(g), g);

    /* sky dome: follows the camera, shading is direction-only */
    this.dome = new Mesh(geo(new SphereGeometry(3000, 48, 24)), mat(WORLD_VS, DOME_FS, { side: BackSide, depthWrite: false }));
    this.dome.renderOrder = -1;
    this.dome.frustumCulled = false;
    this.scene.add(this.dome);

    /* monoliths: one symmetric box each (-h..h), the main one carries the oculus */
    const monoMat = mat(MONO_VS, MONO_FS);
    const o = new Object3D();
    /** One InstancedMesh of boxes; rows = [x, z, w, h, d, kind, curve, seed]. */
    const monoliths = (rows: number[][]): InstancedMesh => {
      const g = geo(new BoxGeometry(1, 1, 1));
      const info = new Float32Array(rows.length * 4);
      const mesh = new InstancedMesh(g, monoMat, rows.length);
      rows.forEach(([x, z, w, h, d, kind, curve, seed], i) => {
        o.position.set(x!, 0, z!);
        o.scale.set(w!, 2 * h!, d!);
        o.updateMatrix();
        mesh.setMatrixAt(i, o.matrix);
        info.set([kind!, curve!, h!, seed!], i * 4);
      });
      g.setAttribute('aInfo', new InstancedBufferAttribute(info, 4));
      mesh.frustumCulled = false;
      return mesh;
    };
    const far = [
      [-900, -1500, 30, 60], [1300, -2100, 40, 80], [-1900, -900, 26, 50], [2300, -600, 34, 70],
      [-2600, -2600, 50, 110], [800, -3000, 44, 96], [-500, -3300, 50, 120], [2900, -1700, 30, 64],
    ];
    this.scene.add(monoliths([
      [0, 0, MAIN.hw * 2, MAIN.h, MAIN.hw * 2, 1, -1, 0.1],
      ...far.map(([x, z, w, h], i) => [x!, z!, w!, h!, w! * 0.8, 0, -1, 0.3 + i * 0.07]),
    ]));

    // the mirror's own forest: three named repos + unnamed clones around them
    const rnd = lcg(3141);
    const forest: [number, number, number, number][] = [];
    while (forest.length < 30) {
      const x = (rnd() - 0.5) * 150, z = 130 + rnd() * 360;
      if (Math.abs(x) < 6 && z < 340) continue;
      if (REPOS.some(r => Math.hypot(r.x - x, r.z - z) < 12)) continue;
      if (MEM.plates.some(p => Math.hypot(p.x - x, p.z - z) < 14)) continue;
      if (forest.some(f => Math.hypot(f[0] - x, f[1] - z) < 9)) continue;
      forest.push([x, z, 2.4 + rnd() * 5, 12 + rnd() * 40]);
    }
    const mir = monoliths([
      ...REPOS.map((r, i) => [r.x, r.z, r.w, r.h, r.w, 0, i, 0.5 + i * 0.13]),
      ...forest.map(([x, z, w, h]) => [x, z, w, h, w * (0.7 + 0.3 * rnd()), 0, -1, rnd()]),
      // a clone right off the plunge's impact point: the first rings visibly slap its foot before the roll
      [5, 172, 3, 22, 2.6, 0, -1, 0.77],
    ]);
    this.under.add(mir);

    /* the water */
    const surf = new Mesh(geo(new PlaneGeometry(6000, 6000)), mat(WORLD_VS, SURFACE_FS, {
      transparent: true, premultipliedAlpha: true, depthWrite: false, side: DoubleSide,
    }));
    surf.rotation.x = -Math.PI / 2;
    surf.renderOrder = 4;
    surf.frustumCulled = false;
    this.scene.add(surf);

    /* god rays falling from the Snell window */
    this.rays = new Group();
    const rayMat = mat(WORLD_VS, RAYS_FS, { transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
    for (const [rt, rb] of [[0.85, 1.9], [0.45, 1.2]] as const) {
      const m = new Mesh(geo(new CylinderGeometry(rt, rb, 1, 64, 1, true)), rayMat);
      m.renderOrder = 5;
      this.rays.add(m);
    }
    this.under.add(this.rays);

    /* marine motes, sparse and dim */
    const NM = 700;
    const mp = new Float32Array(NM * 3), ms = new Float32Array(NM);
    for (let i = 0; i < NM; i++) {
      mp.set([(rnd() - 0.5) * 90, -1 - rnd() * 45, 170 + rnd() * 190], i * 3);
      ms[i] = rnd();
    }
    const mg = geo(new BufferGeometry());
    mg.setAttribute('position', new BufferAttribute(mp, 3));
    mg.setAttribute('aSeed', new BufferAttribute(ms, 1));
    const motes = new Points(mg, mat(MOTE_VS, MOTE_FS, { transparent: true, depthWrite: false, blending: AdditiveBlending }));
    motes.frustumCulled = false;
    motes.renderOrder = 6;
    this.under.add(motes);

    /* memory: reflection shards around the memory plate, recalled ones rise toward the window */
    const NS = 46;
    const sb = new Float32Array(NS * 4);
    const c0 = MEM.plates[0]!;
    for (let i = 0; i < NS; i++) {
      // behind and around the plate, never between it and the camera
      sb.set([c0.x + (rnd() - 0.5) * 16, c0.y - 5 + rnd() * 8, c0.z + 1.5 + rnd() * 9, rnd()], i * 4);
    }
    const sg = geo(new PlaneGeometry(1, 1));
    this.shards = new InstancedMesh(sg, mat(SHARD_VS, SHARD_FS, { side: DoubleSide }), NS);
    sg.setAttribute('aBase', new InstancedBufferAttribute(sb, 4));
    this.shards.frustumCulled = false;
    this.under.add(this.shards);

    /* SSH anchor chain: from the machine plate down into the deep */
    const a0 = MEM.plates[2]!.clone().add(new Vector3(0.4, -1.4, 0.4));
    const a1 = MEM.chainEnd;
    const links = 120;
    const tg = geo(new TorusGeometry(0.34, 0.075, 8, 18));
    this.chain = new InstancedMesh(tg, mat(CHAIN_VS, CHAIN_FS), links);
    const p = new Vector3(), q = new Vector3();
    const at = (t: number, out: Vector3) => out.lerpVectors(a0, a1, t).setY(a0.y + (a1.y - a0.y) * t - Math.sin(Math.PI * t) * 9);
    for (let i = 0; i < links; i++) {
      const t = i / links;
      at(t, p);
      at(t + 0.002, q);
      o.position.copy(p);
      o.scale.setScalar(1);
      o.lookAt(q);
      o.rotateY(Math.PI / 2);
      o.rotateX(i % 2 ? Math.PI / 2 : 0);
      o.updateMatrix();
      this.chain.setMatrixAt(i, o.matrix);
    }
    this.chain.frustumCulled = false;
    this.under.add(this.chain);

    this.scene.add(this.under);
    this.setWindow(new Vector2(0, 268), 30);
  }

  /** Snell window (a calm circle of sky in the rippling underside) + the rays hanging from it. */
  setWindow(c: Vector2, r: number): void {
    this.u.uWinC.value.copy(c);
    this.u.uWinR.value = r;
    const [outer, inner] = this.rays.children;
    for (const [m, k] of [[outer, 1], [inner, 0.55]] as const) {
      if (!m) continue;
      m.scale.set(r * k, 80, r * k);
      m.position.set(c.x, -40, c.y);
    }
  }

  setPointScale(viewportHeight: number, dpr: number): void {
    this.u.uPx.value = viewportHeight * dpr * 0.02;
  }

  /** Add a chapter's own prop (e.g. vitrine glow); it is only drawn while that chapter renders. */
  attach(o: Object3D, owner: string): void {
    this.scene.add(o);
    this.owned.push([o, owner]);
  }

  detach(o: Object3D): void {
    o.removeFromParent();
    const i = this.owned.findIndex(([x]) => x === o);
    if (i >= 0) this.owned.splice(i, 1);
  }

  /**
   * Draw into the HDR target for chapter `owner`. `split` (0..1 of the frame height, from the bottom) renders
   * a half-submerged lens: below the line the camera is a little under the surface, above it a little over.
   */
  render(r: WebGLRenderer, camera: Camera, target: WebGLRenderTarget, owner: string, split: number | null = null): void {
    for (const [o, id] of this.owned) o.visible = id === owner;
    r.setRenderTarget(target);
    r.clear();
    this.dome.position.copy(camera.position);
    if (split === null) {
      this.under.visible = camera.position.y < 0;
      r.render(this.scene, camera);
      return;
    }
    const y0 = camera.position.y;
    const H = target.height, W = target.width;
    const cut = Math.round(split * H);
    target.scissorTest = true;
    for (const below of [true, false]) {
      const h = below ? cut : H - cut;
      if (h <= 0) continue;
      target.scissor.set(0, below ? 0 : cut, W, h);
      r.setRenderTarget(target);
      camera.position.y = below ? -0.4 : 0.4;
      camera.updateMatrixWorld();
      this.under.visible = below;
      r.render(this.scene, camera);
    }
    target.scissorTest = false;
    target.scissor.set(0, 0, W, H);
    r.setRenderTarget(target);
    camera.position.y = y0;
    camera.updateMatrixWorld();
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.scene.clear();
  }
}
