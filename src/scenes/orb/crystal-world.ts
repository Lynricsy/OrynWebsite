import {
  AdditiveBlending, BackSide, BoxGeometry, CatmullRomCurve3, Color, CustomBlending, DoubleSide, Group,
  HalfFloatType, InstancedBufferAttribute, InstancedMesh, Matrix4, Mesh, OneFactor, OneMinusSrcAlphaFactor,
  PlaneGeometry, Plane, Quaternion, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, TubeGeometry, Vector2,
  Vector3, Vector4, WebGLRenderTarget, Euler, type Camera, type Texture, type WebGLRenderer,
} from 'three';
import { Assets } from '../../engine/assets';
import { NOISE_GLSL, UV_VS } from '../../engine/glsl';
import type { Disposable, Viewport } from '../../engine/types';

/**
 * E7 盐晶层 · the salt-crystal cavern under the crust, shared by orb / sandbox / boxes / config
 * (`ctx.shared('crystal-world', …)`). Cubic halite crystals with an analytic interior (growth layers,
 * inclusions, bubbles), frost that grows on frozen ones, a brine pool mirroring them (half-res pass),
 * a lattice of salt veins on the floor that carries config pulses, and the chapter props:
 * the sandbox bubble with its filaments, the resident Boxes pillar with app lamps, crust cracks for the breach.
 *
 * Coordinates: metres, y up, floor y = 0. The gallery runs from z = +8 down to z = -90.
 */

export type Kind = 0 | 1 | 2 | 3 | 4 | 5;
/** 0 rose halite (thread / Docker) · 1 Sysbox (nested cube) · 2 Firecracker (own core) · 3 Runner mirror · 4 standby (dark) · 5 cave mass */
export const ROSE: [number, number, number] = [1.0, 0.46, 0.38];
export const TEAL: [number, number, number] = [0.32, 0.86, 0.80];
export const PALE: [number, number, number] = [0.92, 0.80, 0.76];
export const AMBER: [number, number, number] = [1.0, 0.62, 0.34];

export interface HeroDef {
  id: string;
  p: [number, number, number];
  s: [number, number, number];
  ry?: number;
  kind?: Kind;
  tint?: [number, number, number];
  seed?: number;
}

/** Hand-placed crystals the chapters act on (thread cluster, backends, snapshot pool, sandbox host). */
export const HEROES: HeroDef[] = [
  // thread cluster (orb)
  { id: 'c0', p: [0, 1.02, -9], s: [1.75, 2.05, 1.75], ry: 0.32, tint: ROSE },
  { id: 't1', p: [-2.45, 0.62, -10.4], s: [1.25, 1.25, 1.25], ry: -0.4, tint: ROSE },
  { id: 't2', p: [2.2, 0.56, -8.2], s: [1.1, 1.1, 1.1], ry: 0.7, tint: ROSE },
  { id: 't3', p: [-1.45, 0.36, -7.2], s: [0.72, 0.72, 0.72], ry: 0.15, tint: ROSE },
  { id: 't4', p: [3.6, 0.85, -11.4], s: [1.6, 1.7, 1.6], ry: -0.2, tint: ROSE },
  { id: 't5', p: [-4.0, 0.95, -12.6], s: [1.8, 1.9, 1.8], ry: 0.5, tint: ROSE },
  { id: 't6', p: [1.15, 0.29, -6.4], s: [0.58, 0.58, 0.58], ry: -0.6, tint: ROSE },
  // four backends (orb beat 2): row at z = -12.6, x 7.6 … 14.8
  { id: 'docker', p: [7.6, 0.78, -12.6], s: [1.45, 1.56, 1.45], ry: 0.12, kind: 0, tint: ROSE },
  { id: 'sysbox', p: [10.0, 0.78, -12.6], s: [1.5, 1.56, 1.5], ry: -0.1, kind: 1, tint: [1.0, 0.56, 0.44] },
  { id: 'fc', p: [12.4, 0.78, -12.6], s: [1.45, 1.56, 1.45], ry: 0.08, kind: 2, tint: [0.95, 0.5, 0.42] },
  { id: 'runner', p: [14.8, 0.82, -12.6], s: [1.5, 1.64, 0.5], ry: -0.06, kind: 3, tint: [0.8, 0.86, 0.9] },
  // snapshot + prewarm pool (orb beat 3): z = -22
  { id: 'snap', p: [7.6, 0.82, -22], s: [1.5, 1.64, 1.5], ry: 0.2, tint: PALE },
  { id: 'w1', p: [10.2, 0.72, -22.4], s: [1.3, 1.44, 1.3], ry: 0, kind: 4, tint: [0.6, 0.2, 0.18] },
  { id: 'w2', p: [12.2, 0.72, -22.4], s: [1.3, 1.44, 1.3], ry: 0, kind: 4, tint: [0.6, 0.2, 0.18] },
  { id: 'w3', p: [14.2, 0.72, -22.4], s: [1.3, 1.44, 1.3], ry: 0, kind: 4, tint: [0.6, 0.2, 0.18] },
];

/** The sandbox host: a clear crystal drawn as glass so the bubble inside is real geometry. */
export const SB = { p: new Vector3(8.4, 1.1, -31.5), s: new Vector3(2.1, 2.2, 2.1), ry: 0.5 };
/** The bubble (sandbox) inside SB. */
export const BUBBLE = { p: new Vector3(8.35, 1.2, -31.45), r: 0.3 };

/** Boxes pillar: stacked growth layers. */
export const PILLAR = { x: 0.5, z: -50, w: 6.2, layer: 3.1, layers: 7 } as const;
export const CEIL = 27.5;
/** App lamps on the pillar's front face: layer index, x offset, colour. */
export const LAMPS = [
  { id: 'bug-tracker', layer: 1, x: -1.35, c: [1.0, 0.78, 0.52] as [number, number, number] },
  { id: 'team-wiki', layer: 3, x: 1.2, c: [0.45, 0.95, 0.88] as [number, number, number] },
  { id: 'tiny-crm', layer: 5, x: -0.6, c: [1.0, 0.7, 0.28] as [number, number, number] },
] as const;

/** Small deterministic PRNG (mulberry32). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const HASH_GLSL = /* glsl */`
  float h1(float n){ return fract(sin(n) * 43758.5453); }
  vec3 h3(float n){ return fract(sin(vec3(n, n + 1.7, n + 3.1)) * vec3(43758.5453, 22578.145, 19642.349)); }
  float n3(vec3 p){
    vec3 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    float n = dot(i, vec3(1.0, 57.0, 113.0));
    return mix(mix(mix(h1(n), h1(n + 1.0), f.x), mix(h1(n + 57.0), h1(n + 58.0), f.x), f.y),
               mix(mix(h1(n + 113.0), h1(n + 114.0), f.x), mix(h1(n + 170.0), h1(n + 171.0), f.x), f.y), f.z);
  }`;

/** Lights + fog + pulse uniforms shared by every E7 material. */
const LIGHT_GLSL = /* glsl */`
  uniform vec4 uLP[4]; uniform vec3 uLC[4];
  uniform vec3 uFogC; uniform float uFogD;
  uniform vec4 uPulse; uniform float uPulseI;
  vec3 pointLights(vec3 p, vec3 n){
    vec3 s = vec3(0.0);
    for (int i = 0; i < 4; i++){
      vec3 d = uLP[i].xyz - p; float l2 = dot(d, d);
      float nd = n.x > 1.5 ? 1.0 : max(dot(n, d * inversesqrt(l2)), 0.0) * 0.8 + 0.2;
      s += uLC[i] * uLP[i].w * nd / (1.0 + l2 * 0.9);
    }
    return s;
  }
  float pulseRing(vec3 p){
    if (uPulseI <= 0.0) return 0.0;
    float d = length(p.xz - uPulse.xz);
    return uPulseI * (exp(-abs(d - uPulse.w) / 0.9) + 0.25 * exp(-abs(d - uPulse.w) / 4.0)) * step(d, uPulse.w + 4.0);
  }
  vec3 fogMix(vec3 c, vec3 p){
    float d = length(p - cameraPosition);
    float f = 1.0 - exp(-d * uFogD);
    return mix(c, uFogC, f);
  }`;

const CRYSTAL_VS = /* glsl */`
  attribute vec4 aState; attribute vec3 aTint;
  varying vec3 vLocal, vCamL, vNrmL, vNrmW, vWorld, vSize, vTint; varying vec4 vState;
  void main(){
    mat4 m = modelMatrix * instanceMatrix;
    vec4 w = m * vec4(position, 1.0);
    vWorld = w.xyz;
    vLocal = position;
    vCamL = (inverse(m) * vec4(cameraPosition, 1.0)).xyz;
    vNrmL = normal;
    vNrmW = normalize((m * vec4(normal, 0.0)).xyz);
    vSize = vec3(length(m[0].xyz), length(m[1].xyz), length(m[2].xyz));
    vState = aState; vTint = aTint;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const CRYSTAL_FS = /* glsl */`
  uniform sampler2D tFrost, tDesk;
  uniform float uTime, uGlass, uWake;
  uniform vec4 uCrack;
  varying vec3 vLocal, vCamL, vNrmL, vNrmW, vWorld, vSize, vTint; varying vec4 vState;
  ${HASH_GLSL}
  ${LIGHT_GLSL}
  void main(){
    vec3 H = vSize * 0.5;
    vec3 p = vLocal * vSize;
    vec3 c = vCamL * vSize;
    vec3 rd = normalize(p - c);
    vec3 rs = sign(rd) + vec3(equal(rd, vec3(0.0)));
    vec3 tt = (rs * H - p) / (rd + rs * 1e-5);
    float tEx = max(0.0, min(tt.x, min(tt.y, tt.z)));
    float kind = vState.z, frost = vState.y, seed = vState.w;
    float glow = vState.x * uWake;
    float minH = min(H.x, min(H.y, H.z));
    vec3 V = normalize(cameraPosition - vWorld);
    vec3 nW = normalize(vNrmW);
    float ndv = clamp(dot(nW, V), 0.0, 1.0);
    float F = 0.03 + 0.97 * pow(1.0 - ndv, 5.0);

    /* face frame: in-face coordinates and distance to the nearest edge */
    vec3 an = abs(vNrmL);
    vec2 fp = an.x > 0.5 ? p.zy : an.y > 0.5 ? p.xz : p.xy;
    vec2 fh = an.x > 0.5 ? H.zy : an.y > 0.5 ? H.xz : H.xy;
    float edge = max(min(fh.x - abs(fp.x), fh.y - abs(fp.y)), 0.0);

    vec3 col;
    if (kind > 2.5 && kind < 3.5) {
      /* Runner: a mirror face that shows your own desk */
      vec3 R = reflect(-V, nW);
      vec2 duv = fp / (fh * 2.0) * vec2(0.9, 0.9) + 0.5 + R.xy * vec2(0.08, 0.05);
      vec3 desk = texture(tDesk, clamp(duv, 0.0, 1.0)).rgb;
      desk = desk * desk * 1.25;
      float face = an.z > 0.5 ? 1.0 : 0.18;
      col = desk * face * (0.35 + 0.65 * uWake) + vec3(0.03, 0.04, 0.05) * (1.0 - face);
      col += vec3(0.75, 0.85, 0.95) * exp(-edge / 0.012) * 0.55;
      col += vec3(0.5, 0.6, 0.7) * F * 0.35;
    } else {
      /* interior: growth layers (hopper shells), clouds, emission, absorption */
      float dens0 = kind > 4.5 ? 1.2 : kind > 3.5 ? 2.4 : uGlass > 0.5 ? 0.2 : 0.55;
      vec3 acc = vec3(0.0); float T = 1.0;
      float dt = tEx / 6.0;
      for (int i = 0; i < 6; i++){
        float t = (float(i) + 0.5) * dt;
        vec3 q = p + rd * t;
        vec3 a = abs(q) / H;
        float sh = max(a.x, max(a.y, a.z));
        float lay = fract(sh * 3.0 + n3(q * 0.9 + seed) * 0.8);
        float band = smoothstep(0.86, 1.0, lay);
        float nc = n3(q * 2.3 + seed * 7.0);
        float cloud = smoothstep(0.55, 0.95, nc);
        float frac = 1.0 - smoothstep(0.0, 0.05, abs(n3(q * 1.3 + seed * 3.0) - 0.5));
        float dens = dens0 * (0.3 + 0.6 * band + 1.2 * cloud);
        float core = exp(-sh * 2.6);
        float c2 = core * core;
        vec3 e = vTint * glow * (1.25 * c2 + 0.22 * band * core + 0.05 + 0.35 * cloud * core + 0.7 * frac * core);
        if (kind > 0.5 && kind < 1.5) {
          float inner = 1.0 - smoothstep(0.44, 0.5, sh);
          e += vTint * glow * (inner * 0.6 + 1.6 * exp(-abs(sh - 0.47) / 0.02));
        }
        if (kind > 1.5 && kind < 2.5) {
          float r = length(q) / minH;
          e += vec3(1.0, 0.8, 0.6) * glow * (exp(-r / 0.09) * 1.4 + exp(-r / 0.35) * 0.35);
        }
        if (kind > 3.5 && kind < 4.5) e = vTint * glow * (1.4 * c2 * c2 + 0.25 * frac * core);
        acc += T * e * dt * 1.5;
        T *= exp(-dens * dt * 1.1);
      }
      /* trapped brine bubbles */
      for (int i = 0; i < 3; i++){
        vec3 hc = h3(seed * 13.1 + float(i) * 7.3);
        vec3 cen = (hc - 0.5) * H * 1.3;
        float r = minH * (0.045 + 0.09 * h1(seed + float(i) * 3.7));
        vec3 oc = p - cen; float b = dot(oc, rd); float cc = dot(oc, oc) - r * r; float disc = b * b - cc;
        if (disc > 0.0) {
          float th = -b - sqrt(disc);
          if (th > 0.0 && th < tEx) {
            vec3 hn = normalize(oc + rd * th);
            float rim = pow(1.0 - abs(dot(hn, rd)), 1.6) * 0.6;
            acc += (vTint * (glow * 0.8 + 0.08) + vec3(0.25) * glow) * rim * exp(-th * 0.4);
          }
        }
      }
      vec3 back = vTint * glow * 0.07 + uFogC * 0.35;
      col = acc + (uGlass > 0.5 ? vec3(0.0) : T * back);
      if (uGlass > 0.5) T = mix(T, 1.0, 0.25);

      /* surface: edge catch-light, env sheen, specular from the lit crystals */
      vec3 R = reflect(-V, nW);
      vec3 env = mix(uFogC * 1.5, vec3(0.30, 0.18, 0.17) * 0.5, smoothstep(-0.3, 0.6, R.y));
      col += env * F * (kind > 3.5 && kind < 4.5 ? 1.6 : 0.5);
      col += (vec3(1.0, 0.9, 0.86) * 0.25 + vTint * glow * 1.4) * exp(-edge / 0.014) * 0.55;

      /* frost: milky haze in patches, hoarfrost ferns crusting the top, edges and foot */
      vec2 fuv = fp * 0.17 + h3(seed).xy * 7.0;
      float ft = texture(tFrost, fuv).r;
      float ft2 = texture(tFrost, fuv * 2.9 + 0.3).r;
      float patchN = n3(vec3(fp * 0.9, seed));
      float top = max(vNrmL.y, 0.0);
      float foot = 1.0 - smoothstep(-H.y, -H.y + 0.45, p.y);
      vec3 lit = pointLights(vWorld, nW) + vec3(0.05, 0.075, 0.08);
      float wallK = kind > 4.5 ? 0.45 : 1.0;
      float haze = frost * wallK * (0.5 + 0.4 * smoothstep(0.3, 0.7, patchN));
      vec3 milk = vec3(0.66, 0.72, 0.78) * (lit * 0.45 + 0.06) + vTint * (glow + 0.12) * 0.5 + col * 0.35;
      col = mix(col, milk, haze);
      float fbias = ft * 0.62 + ft2 * 0.18 + top * 0.5 + exp(-edge / 0.2) * 0.45 + foot * 0.35;
      float fm = smoothstep(0.45, 0.8, fbias - (1.0 - frost) * 1.1) * step(0.001, frost);
      vec3 frostC = vec3(0.92, 0.95, 1.0) * (lit * 1.25 + 0.16) * (0.55 + 0.7 * ft) + vTint * glow * 0.3;
      frostC += vec3(1.0) * pow(ft2, 10.0) * 0.9 * (0.25 + length(lit));
      col = mix(col, frostC, fm);
      if (uGlass > 0.5) T *= 1.0 - max(fm, haze);
      if (uGlass > 0.5) T *= 1.0 - F * 0.6;

      /* config pulse travelling through the lattice */
      col += (vTint * 1.6 + vec3(0.3)) * pulseRing(vWorld) * (0.4 + glow);

      /* crust cracks near the breach: white-hot light from above */
      if (uCrack.w > 0.0) {
        float dc = length(vWorld - uCrack.xyz);
        /* halite cleaves cubically: straight cracks along the lattice planes */
        vec3 q = vWorld * 0.42 + (n3(vWorld * 0.8) - 0.5) * 0.18;
        vec3 g = 0.5 - abs(fract(q) - 0.5);
        float c1 = 1.0 - smoothstep(0.0, 0.012, min(g.x, g.z));
        vec3 g2 = 0.5 - abs(fract(q * 2.3 + 0.37) - 0.5);
        float c2 = 1.0 - smoothstep(0.0, 0.01, min(min(g2.x, g2.y), g2.z));
        float crk = max(c1, c2 * 0.55 * smoothstep(0.3, 0.8, uCrack.w));
        float near = exp(-dc / (4.0 + 10.0 * uCrack.w));
        col += vec3(1.6, 1.3, 1.05) * crk * near * uCrack.w * 1.6 + vec3(0.5, 0.4, 0.36) * near * uCrack.w * uCrack.w * 0.35;
      }
      gl_FragColor = vec4(fogMix(min(col, vec3(24.0)), vWorld), uGlass > 0.5 ? 1.0 - T : 1.0);
      return;
    }
    gl_FragColor = vec4(fogMix(min(col, vec3(24.0)), vWorld), 1.0);
  }`;

/** Floor: brine pool mirror, salt crust islands, lattice veins carrying the pulse. */
const FLOOR_FS = /* glsl */`
  uniform sampler2D tMirror, tFrost; uniform vec2 uRes; uniform float uTime, uVein;
  varying vec3 vW;
  ${NOISE_GLSL}
  ${LIGHT_GLSL}
  void main(){
    vec3 Vv = vW - cameraPosition; float dist = length(Vv); vec3 vd = Vv / dist;
    vec2 xz = vW.xz;
    float n = fbm(xz * 0.16);
    float side = smoothstep(9.0, 15.0, abs(xz.x - 4.0));
    float crust = smoothstep(0.5, 0.62, n * 0.85 + side * 0.5 + 0.08);
    float ft = texture(tFrost, xz * 0.22).r;
    /* lattice veins: square salt grid, 1.6 m cells */
    vec2 g = abs(fract(xz / 1.6 + 0.5) - 0.5);
    float dEdge = (0.5 - max(g.x, g.y)) * 1.6;
    float vein = exp(-dEdge / 0.018) + 0.3 * exp(-dEdge / 0.08);
    /* brine mirror */
    vec2 suv = gl_FragCoord.xy / uRes;
    float rip = noise(xz * 3.0 + vec2(uTime * 0.15, 0.0)) - 0.5;
    vec2 off = vec2(rip * 0.006, -0.002 + rip * 0.004);
    vec3 refl = texture(tMirror, suv + off).rgb * 0.6 + texture(tMirror, suv + off * 2.2 + vec2(0.0, 0.004)).rgb * 0.4;
    float cosT = clamp(-vd.y, 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
    vec3 lit = pointLights(vW, vec3(0.0, 1.0, 0.0));
    vec3 brine = vec3(0.012, 0.022, 0.026) + lit * 0.05;
    vec3 water = mix(brine, refl * 0.92, mix(0.45, 1.0, F));
    vec3 salt = vec3(0.78, 0.76, 0.76) * (0.04 + lit * 0.55) * (0.55 + 0.6 * ft);
    vec3 col = mix(water, salt, crust);
    float pr = pulseRing(vW);
    col += vec3(1.0, 0.52, 0.42) * vein * (uVein * 0.05 * (0.4 + lit.r) + pr * 1.6);
    col += vec3(1.0, 0.75, 0.65) * pr * 0.08;
    gl_FragColor = vec4(fogMix(col, vW), 1.0);
  }`;

const VS_WORLD = /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

/** Bubble (sandbox): thin glass skin, a running process swirling inside; bursts at uBurst. */
const BUBBLE_FS = /* glsl */`
  uniform float uTime, uRun, uAlpha; uniform vec3 uC;
  varying vec3 vW, vN;
  ${NOISE_GLSL}
  void main(){
    vec3 V = normalize(cameraPosition - vW);
    float ndv = abs(dot(normalize(vN), V));
    float rim = pow(1.0 - ndv, 2.2);
    float swirl = fbm(vN.xy * 3.0 + vec2(uTime * 0.35, -uTime * 0.21) + vN.z * 2.0);
    vec3 film = mix(vec3(0.5, 0.9, 1.0), vec3(1.0, 0.7, 0.9), smoothstep(0.2, 0.8, swirl));
    vec3 col = film * rim * 0.7 + uC * (0.06 + 0.5 * smoothstep(0.5, 0.85, swirl)) * uRun * (0.25 + 0.75 * ndv) * 0.45;
    col += vec3(1.3, 1.25, 1.2) * pow(max(dot(reflect(-V, normalize(vN)), normalize(vec3(-0.4, 0.8, 0.5))), 0.0), 60.0) * 1.2;
    gl_FragColor = vec4(col * uAlpha, 1.0);
  }`;

/** Filaments: glowing threads with packets flowing outward; `uCut` opens a gap at the crystal wall. */
const FIL_FS = /* glsl */`
  uniform float uTime, uCut, uI, uFlow; uniform vec3 uC;
  varying vec2 vUv;
  void main(){
    float s = vUv.x;
    float across = 1.0 - abs(vUv.y - 0.5) * 2.0;
    float core = pow(across, 3.0);
    float pk = pow(max(0.0, sin((s * 18.0 - uTime * 2.2 * uFlow) * 3.14159)), 18.0) * uFlow;
    float gapC = 0.36;
    float gapW = uCut * 0.4;
    float gap = smoothstep(gapW, gapW + 0.02, abs(s - gapC));
    float tail = 1.0 - smoothstep(0.55, 1.0, s) * uCut;
    float fade = smoothstep(0.0, 0.04, s) * (1.0 - smoothstep(0.9, 1.0, s));
    float a = (core * 0.9 + pk * 2.0) * gap * tail * fade * uI;
    gl_FragColor = vec4(uC * a, 1.0);
  }`;

/** Pillar app lamps: windows of light set into the growth layers. */
const LAMP_FS = /* glsl */`
  uniform vec3 uC; uniform float uI; varying vec2 vUv;
  void main(){
    vec2 p = abs(vUv - 0.5) * 2.0;
    float box = 1.0 - smoothstep(0.62, 0.7, max(p.x * 0.9, p.y));
    float halo = exp(-max(max(p.x * 0.9, p.y) - 0.66, 0.0) * 4.5);
    vec3 c = uC * (box * 3.2 + halo * 0.35) * uI;
    gl_FragColor = vec4(c, 1.0);
  }`;

/** Shards / grains: tiny crystal cubes flung by a burst (sandbox shatter, crust breach). */
const SHARD_VS = /* glsl */`
  attribute vec4 aSeed;
  uniform vec3 uO, uG, uWind; uniform float uT, uSpeed, uSpread, uSize, uFloor;
  varying vec3 vN, vW; varying float vF;
  mat3 rotA(vec3 ax, float a){ ax = normalize(ax); float s = sin(a), c = cos(a), o = 1.0 - c;
    return mat3(o*ax.x*ax.x + c, o*ax.x*ax.y + ax.z*s, o*ax.z*ax.x - ax.y*s,
                o*ax.x*ax.y - ax.z*s, o*ax.y*ax.y + c, o*ax.y*ax.z + ax.x*s,
                o*ax.z*ax.x + ax.y*s, o*ax.y*ax.z - ax.x*s, o*ax.z*ax.z + c); }
  void main(){
    vec3 dir = normalize(aSeed.xyz * 2.0 - 1.0 + vec3(0.0, uSpread, 0.0));
    float t = uT * (0.55 + 0.9 * aSeed.w);
    vec3 pos = uO + dir * uSpeed * t * (0.4 + aSeed.w) + 0.5 * uG * t * t + uWind * t * t * (0.5 + aSeed.y);
    pos.y = max(pos.y, uFloor + uSize * 0.4);
    mat3 R = rotA(aSeed.zxy - 0.5, t * (4.0 + 9.0 * aSeed.x));
    float sc = uSize * (0.35 + aSeed.y * 0.9);
    vec3 lp = R * (position * sc);
    vN = R * normal;
    vec4 w = modelMatrix * vec4(pos + lp, 1.0);
    vW = w.xyz;
    vF = aSeed.w;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;
const SHARD_FS = /* glsl */`
  uniform vec3 uC; uniform float uI;
  varying vec3 vN, vW; varying float vF;
  void main(){
    vec3 V = normalize(cameraPosition - vW);
    float ndv = abs(dot(normalize(vN), V));
    float f = pow(1.0 - ndv, 2.0);
    vec3 c = uC * (0.35 + 1.6 * f) + vec3(1.0) * pow(1.0 - ndv, 8.0) * 1.5;
    gl_FragColor = vec4(c * uI, 1.0);
  }`;

export class Shards {
  readonly mesh: InstancedMesh;
  readonly u = {
    uO: { value: new Vector3() }, uG: { value: new Vector3(0, -9.8, 0) }, uWind: { value: new Vector3() },
    uT: { value: 0 }, uSpeed: { value: 3 }, uSpread: { value: 0.6 }, uSize: { value: 0.05 }, uFloor: { value: -999 },
    uC: { value: new Color(1.0, 0.55, 0.48) }, uI: { value: 1 },
  };
  constructor(count: number, seed: number) {
    const geo = new BoxGeometry(1, 1, 1);
    const r = rng(seed);
    const a = new Float32Array(count * 4);
    for (let i = 0; i < a.length; i++) a[i] = r();
    geo.setAttribute('aSeed', new InstancedBufferAttribute(a, 4));
    const mat = new ShaderMaterial({ uniforms: this.u, vertexShader: SHARD_VS, fragmentShader: SHARD_FS });
    this.mesh = new InstancedMesh(geo, mat, count);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }
  dispose(): void {
    this.mesh.geometry.dispose();
    (this.mesh.material as ShaderMaterial).dispose();
    this.mesh.removeFromParent();
  }
}

/* ---------------------------------------------------------------------------------------------- */

interface Placed { p: Vector3; s: Vector3; r: Euler; state: Vector4; tint: Vector3 }

export class CrystalWorld implements Disposable {
  readonly scene = new Scene();
  /** Everything mirrored by the brine pool. */
  readonly world = new Group();
  readonly ready: Promise<unknown>;
  readonly lightU = {
    uLP: { value: Array.from({ length: 4 }, () => new Vector4(0, -100, 0, 0)) },
    uLC: { value: Array.from({ length: 4 }, () => new Vector3(1, 0.5, 0.4)) },
    uFogC: { value: new Color(0.008, 0.024, 0.028) }, uFogD: { value: 0.045 },
    uPulse: { value: new Vector4(0, 0, 0, 0) }, uPulseI: { value: 0 },
  };
  readonly crystalU;
  readonly floorU;
  readonly bubbleU = { uTime: { value: 0 }, uRun: { value: 1 }, uAlpha: { value: 1 }, uC: { value: new Color(0.5, 1.0, 0.95) } };
  /** egress filaments (cut opens the gap) and the control channel */
  readonly egressU = { uTime: { value: 0 }, uCut: { value: 0 }, uI: { value: 1 }, uFlow: { value: 1 }, uC: { value: new Color(0.45, 1.6, 1.5) } };
  readonly ctrlU = { uTime: { value: 0 }, uCut: { value: 0 }, uI: { value: 0.8 }, uFlow: { value: 0.6 }, uC: { value: new Color(1.6, 1.25, 0.8) } };
  readonly heroIndex = new Map<string, number>();
  readonly heroPos = new Map<string, Vector3>();
  readonly lamps: { mesh: Mesh; u: { uC: { value: Color }; uI: { value: number } }; pos: Vector3 }[] = [];
  readonly grains: Shards;
  readonly shards: Shards;
  readonly bubble: Mesh;
  readonly filaments = new Group();
  private readonly heroes: InstancedMesh;
  private readonly heroState: InstancedBufferAttribute;
  private readonly glass: InstancedMesh;
  private readonly glassState: InstancedBufferAttribute;
  private readonly pillar: InstancedMesh;
  private readonly pillarState: InstancedBufferAttribute;
  private readonly assets: Assets;
  private readonly mirror = new WebGLRenderTarget(16, 16, { type: HalfFloatType });
  private readonly floor: Mesh;
  private readonly clipUp = [new Plane(new Vector3(0, -1, 0), 0)];
  private readonly disposables: { dispose(): void }[] = [];
  private readonly m4 = new Matrix4();
  private readonly q = new Quaternion();
  private readonly v1 = new Vector3();
  private readonly v2 = new Vector3();
  private readonly yAxis = new Vector3(0, 1, 0);

  constructor(renderer: WebGLRenderer) {
    void renderer;
    this.assets = new Assets(renderer);
    const wrap = { wrapS: RepeatWrapping, wrapT: RepeatWrapping };
    const tFrost = this.assets.texture('/env/g4-crystal/frost.jpg', { srgb: false, set: wrap });
    const tDesk = this.assets.texture('/env/g4-crystal/runner-desk.jpg');
    this.scene.add(this.world);

    this.crystalU = {
      ...this.lightU,
      tFrost: { value: tFrost as Texture }, tDesk: { value: tDesk as Texture },
      uTime: { value: 0 }, uGlass: { value: 0 }, uWake: { value: 1 }, uCrack: { value: new Vector4(0, 0, 0, 0) },
    };
    const crystalMat = new ShaderMaterial({ uniforms: this.crystalU, vertexShader: CRYSTAL_VS, fragmentShader: CRYSTAL_FS });
    const glassMat = new ShaderMaterial({
      uniforms: { ...this.crystalU, uGlass: { value: 1 } }, vertexShader: CRYSTAL_VS, fragmentShader: CRYSTAL_FS,
      transparent: true, depthWrite: false, blending: CustomBlending, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
    });
    const box = new BoxGeometry(1, 1, 1);
    this.disposables.push(crystalMat, glassMat, box);

    /* cave mass: walls, ceiling, rubble, far end */
    const walls = this.buildCave();
    const wallMesh = this.instanced(box, crystalMat, walls);
    this.world.add(wallMesh.mesh);

    /* hero crystals */
    const heroPlaced: Placed[] = HEROES.map((h, i) => {
      this.heroIndex.set(h.id, i);
      this.heroPos.set(h.id, new Vector3(...h.p));
      return {
        p: new Vector3(...h.p), s: new Vector3(...h.s), r: new Euler(0, h.ry ?? 0, 0),
        state: new Vector4(1, 0, h.kind ?? 0, h.seed ?? 11.3 + i * 3.71), tint: new Vector3(...(h.tint ?? ROSE)),
      };
    });
    const hm = this.instanced(box, crystalMat, heroPlaced);
    this.heroes = hm.mesh;
    this.heroState = hm.state;
    this.world.add(this.heroes);

    /* the sandbox host crystal (glass) */
    const gm = this.instanced(box, glassMat, [{ p: SB.p.clone(), s: SB.s.clone(), r: new Euler(0, SB.ry, 0), state: new Vector4(0.7, 0, 0, 5.5), tint: new Vector3(...PALE) }]);
    this.glass = gm.mesh;
    this.glassState = gm.state;
    this.glass.renderOrder = 3;
    this.world.add(this.glass);

    /* pillar layers (Boxes) — slightly tapering hopper stack */
    const pl: Placed[] = [];
    for (let i = 0; i < PILLAR.layers + 3; i++) {
      const w = PILLAR.w * (1 - i * 0.035);
      pl.push({
        p: new Vector3(PILLAR.x, PILLAR.layer * (i + 0.5), PILLAR.z), s: new Vector3(w, PILLAR.layer * 1.0, w * 0.92),
        r: new Euler(0, 0.04 * Math.sin(i * 2.1), 0), state: new Vector4(0.8, 0, 0, 40 + i * 2.3), tint: new Vector3(1.0, 0.5, 0.4),
      });
    }
    const pm = this.instanced(box, crystalMat, pl);
    this.pillar = pm.mesh;
    this.pillarState = pm.state;
    this.world.add(this.pillar);

    /* app lamps */
    const lampGeo = new PlaneGeometry(0.95, 1.25);
    this.disposables.push(lampGeo);
    for (const l of LAMPS) {
      const u = { uC: { value: new Color(...l.c) }, uI: { value: 1 } };
      const mat = new ShaderMaterial({ uniforms: u, vertexShader: UV_VS, fragmentShader: LAMP_FS, transparent: true, depthWrite: false, blending: AdditiveBlending });
      const mesh = new Mesh(lampGeo, mat);
      const w = PILLAR.w * (1 - l.layer * 0.035) * 0.92;
      const pos = new Vector3(PILLAR.x + l.x, PILLAR.layer * (l.layer + 0.5), PILLAR.z + w / 2 + 0.03);
      mesh.position.copy(pos);
      this.world.add(mesh);
      this.lamps.push({ mesh, u, pos });
      this.disposables.push(mat);
    }

    /* sandbox bubble + filaments */
    const bubbleMat = new ShaderMaterial({
      uniforms: this.bubbleU,
      vertexShader: /* glsl */`varying vec3 vW, vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: BUBBLE_FS, transparent: true, depthWrite: false, blending: AdditiveBlending,
    });
    this.bubble = new Mesh(new SphereGeometry(BUBBLE.r, 48, 32), bubbleMat);
    this.bubble.position.copy(BUBBLE.p);
    this.bubble.renderOrder = 2;
    this.world.add(this.bubble);
    this.disposables.push(this.bubble.geometry, bubbleMat);
    this.buildFilaments();
    this.world.add(this.filaments);

    this.grains = new Shards(220, 7);
    this.grains.mesh.renderOrder = 2;
    this.world.add(this.grains.mesh);
    this.shards = new Shards(420, 19);
    this.world.add(this.shards.mesh);

    /* darkness beyond the fog */
    const bgMat = new ShaderMaterial({
      uniforms: { uFogC: this.lightU.uFogC },
      side: BackSide, depthWrite: false,
      vertexShader: VS_WORLD,
      fragmentShader: /* glsl */`uniform vec3 uFogC; varying vec3 vW;
        void main(){ vec3 d = normalize(vW - cameraPosition); gl_FragColor = vec4(uFogC * (0.8 + 0.5 * exp(-abs(d.y) * 3.0)), 1.0); }`,
    });
    const bg = new Mesh(new SphereGeometry(400, 24, 12), bgMat);
    bg.renderOrder = -1;
    bg.frustumCulled = false;
    this.world.add(bg);
    this.disposables.push(bg.geometry, bgMat);

    /* brine floor */
    this.floorU = {
      ...this.lightU,
      tMirror: { value: this.mirror.texture as Texture }, tFrost: { value: tFrost as Texture }, uRes: { value: new Vector2(1, 1) },
      uTime: { value: 0 }, uVein: { value: 1 },
    };
    const floorMat = new ShaderMaterial({ uniforms: this.floorU, vertexShader: VS_WORLD, fragmentShader: FLOOR_FS });
    this.floor = new Mesh(new PlaneGeometry(300, 300), floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.set(4, 0, -40);
    this.scene.add(this.floor);
    this.disposables.push(this.floor.geometry, floorMat, this.mirror);

    this.ready = this.assets.ready();
  }

  private instanced(geo: BoxGeometry, mat: ShaderMaterial, list: Placed[]): { mesh: InstancedMesh; state: InstancedBufferAttribute } {
    const g = geo.clone();
    const st = new Float32Array(list.length * 4);
    const tn = new Float32Array(list.length * 3);
    const mesh = new InstancedMesh(g, mat, list.length);
    list.forEach((c, i) => {
      this.q.setFromEuler(c.r);
      this.m4.compose(c.p, this.q, c.s);
      mesh.setMatrixAt(i, this.m4);
      c.state.toArray(st, i * 4);
      c.tint.toArray(tn, i * 3);
    });
    const state = new InstancedBufferAttribute(st, 4);
    g.setAttribute('aState', state);
    g.setAttribute('aTint', new InstancedBufferAttribute(tn, 3));
    mesh.frustumCulled = false;
    this.disposables.push(g);
    return { mesh, state };
  }

  private buildCave(): Placed[] {
    const r = rng(2026);
    const out: Placed[] = [];
    const add = (x: number, y: number, z: number, sx: number, sy: number, sz: number, glow: number, frost: number, tint: number[], kind = 5) => {
      out.push({
        p: new Vector3(x, y, z), s: new Vector3(sx, sy, sz),
        r: new Euler((r() - 0.5) * 0.16, (r() - 0.5) * 0.9, (r() - 0.5) * 0.16),
        state: new Vector4(glow, frost, kind, r() * 100), tint: new Vector3(tint[0], tint[1], tint[2]),
      });
    };
    const pickTint = (z: number, y = 0) => {
      const t = r();
      const far = (z < -34 ? 0.22 : 0.08) + (y > 14 ? 0.1 : 0);
      if (t < far) return { c: TEAL, g: 0.12 + r() * 0.45 };
      if (t < far + 0.14) return { c: ROSE, g: 0.12 + r() * 0.4 };
      return { c: PALE, g: r() * 0.05 };
    };
    // side walls: stacks of big cubes
    for (const side of [-1, 1]) {
      for (let z = 10; z > -92; z -= 2.6 + r() * 2.2) {
        let y = 0;
        const base = side < 0 ? -14 : 24;
        while (y < CEIL + 2) {
          const s = 2.2 + r() * 4.2;
          const x = base + side * (s * 0.5 + r() * 2.5) - side * Math.max(0, 6 - y) * 0.15;
          const t = pickTint(z, y);
          add(x, y + s * 0.42, z + (r() - 0.5) * 1.5, s, s * (0.8 + r() * 0.5), s, t.g, 0.35 + r() * 0.6, t.c);
          y += s * (0.6 + r() * 0.3);
        }
      }
    }
    // ceiling: hanging cubes and stalactite stacks
    for (let z = 8; z > -92; z -= 3.0 + r() * 1.6) {
      for (let x = -10; x < 21; x += 3.0 + r() * 2.2) {
        if (Math.hypot(x - PILLAR.x, z - PILLAR.z) < 6) continue;
        const s = 2 + r() * 3.6;
        const t = pickTint(z, 30);
        const y = CEIL + 1.5 + r() * 3;
        add(x, y, z, s, s * (0.8 + r() * 0.8), s, t.g, 0.3 + r() * 0.7, t.c);
        if (r() < 0.35) {
          const s2 = s * (0.45 + r() * 0.3);
          add(x + (r() - 0.5), y - s * 0.55 - s2 * 0.4, z + (r() - 0.5), s2, s2 * (1 + r()), s2, t.g * 1.3, 0.5 + r() * 0.5, t.c);
        }
      }
    }
    // rubble along the pool edges
    for (let i = 0; i < 70; i++) {
      const z = 6 - r() * 92;
      const side = r() < 0.5 ? -1 : 1;
      const x = side < 0 ? -6.5 - r() * 4 : 17.5 + r() * 4;
      const s = 0.4 + r() * 1.3;
      const t = pickTint(z);
      add(x, s * 0.4, z, s, s * (0.7 + r() * 0.5), s, t.g * 0.8, 0.5 + r() * 0.5, t.c);
    }
    // far end wall
    for (let x = -12; x < 24; x += 3 + r() * 2) {
      let y = 0;
      while (y < CEIL) {
        const s = 3 + r() * 4;
        const t = pickTint(-90);
        add(x, y + s * 0.45, -88 - r() * 4, s, s, s, t.g, 0.4 + r() * 0.5, t.c);
        y += s * 0.8;
      }
    }
    // the crust roof the pillar breaks through
    for (let z = 10; z > -96; z -= 7) {
      for (let x = -16; x < 28; x += 7) {
        add(x + (r() - 0.5), CEIL + 6.5 + (r() - 0.5) * 1.2, z + (r() - 0.5), 7.6, 2.4 + r(), 7.6, r() * 0.04, 0.6 + r() * 0.4, PALE);
      }
    }
    return out;
  }

  private buildFilaments(): void {
    const egressMat = new ShaderMaterial({ uniforms: this.egressU, vertexShader: UV_VS, fragmentShader: FIL_FS, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
    const ctrlMat = new ShaderMaterial({ uniforms: this.ctrlU, vertexShader: UV_VS, fragmentShader: FIL_FS, transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide });
    this.disposables.push(egressMat, ctrlMat);
    const o = BUBBLE.p;
    const ends: [number, number, number][] = [
      [-4, 10, -44], [2, 15, -40], [16, 12, -42], [20, 6, -34], [0, 4, -36],
    ];
    for (const e of ends) {
      const end = new Vector3(...e);
      const mid = o.clone().lerp(end, 0.35).add(new Vector3(0, 0.6, 0));
      const curve = new CatmullRomCurve3([o.clone(), o.clone().lerp(mid, 0.5), mid, end]);
      const geo = new TubeGeometry(curve, 64, 0.012, 5, false);
      this.filaments.add(new Mesh(geo, egressMat));
      this.disposables.push(geo);
    }
    // control channel: down through the crystal base into the floor lattice (never the sandbox NIC)
    const c = new CatmullRomCurve3([o.clone(), o.clone().add(new Vector3(0.2, -0.6, 0.1)), new Vector3(o.x + 0.3, 0.05, o.z + 1.2), new Vector3(o.x - 2, 0.02, o.z + 9)]);
    const cg = new TubeGeometry(c, 64, 0.01, 5, false);
    this.filaments.add(new Mesh(cg, ctrlMat));
    this.disposables.push(cg);
    for (const m of this.filaments.children) m.renderOrder = 2;
  }

  /** Set glow (awake light 0..∞), frost (0..1) and optionally the kind of a hero crystal. */
  setHero(id: string, glow: number, frost: number, kind?: Kind): void {
    const i = this.heroIndex.get(id);
    if (i === undefined) return;
    const a = this.heroState.array as Float32Array;
    a[i * 4] = glow;
    a[i * 4 + 1] = frost;
    if (kind !== undefined) a[i * 4 + 2] = kind;
    this.heroState.needsUpdate = true;
  }

  setGlass(glow: number, frost: number): void {
    const a = this.glassState.array as Float32Array;
    a[0] = glow;
    a[1] = frost;
    this.glassState.needsUpdate = true;
  }

  /**
   * Pillar: `height` in layers (fractional = the top layer grows/retracts in place), glow of the stack,
   * `flash` lights the moving layer.
   */
  setPillar(height: number, glow: number, flash = 0): void {
    const n = PILLAR.layers + 3;
    const a = this.pillarState.array as Float32Array;
    for (let i = 0; i < n; i++) {
      const k = Math.min(1, Math.max(0, height - i));
      const w = PILLAR.w * (1 - i * 0.035);
      const h = PILLAR.layer * k;
      this.q.setFromAxisAngle(this.yAxis, 0.04 * Math.sin(i * 2.1));
      this.v1.set(PILLAR.x, PILLAR.layer * i + h / 2, PILLAR.z);
      this.v2.set(k > 0 ? w : 0.0001, Math.max(h, 0.0001), w * 0.92);
      this.m4.compose(this.v1, this.q, this.v2);
      this.pillar.setMatrixAt(i, this.m4);
      const moving = k > 0 && k < 1 ? flash : 0;
      a[i * 4] = glow * (1.6 + 0.12 * i) + moving * 3.0;
      a[i * 4 + 1] = 0.12;
    }
    this.pillar.instanceMatrix.needsUpdate = true;
    this.pillarState.needsUpdate = true;
  }

  /** Lights: up to 4 [position, intensity, colour]. */
  setLights(list: ReadonlyArray<readonly [Vector3, number, readonly [number, number, number]]>): void {
    const P = this.lightU.uLP.value, C = this.lightU.uLC.value;
    for (let i = 0; i < 4; i++) {
      const l = list[i];
      if (!l) { P[i]!.set(0, -100, 0, 0); continue; }
      P[i]!.set(l[0].x, l[0].y, l[0].z, l[1]);
      C[i]!.set(l[2][0], l[2][1], l[2][2]);
    }
  }

  setTime(t: number): void {
    this.crystalU.uTime.value = t;
    this.floorU.uTime.value = t;
    this.bubbleU.uTime.value = t;
    this.egressU.uTime.value = t;
    this.ctrlU.uTime.value = t;
  }

  resize(vp: Viewport): void {
    const bw = Math.round(vp.width * vp.dpr), bh = Math.round(vp.height * vp.dpr);
    this.mirror.setSize(Math.max(1, Math.round(bw / 2)), Math.max(1, Math.round(bh / 2)));
    this.floorU.uRes.value.set(bw, bh);
  }

  /** Mirror pass (half-res, world flipped about the brine) then the main pass. */
  render(r: WebGLRenderer, camera: Camera, target: WebGLRenderTarget): void {
    this.world.scale.y = -1;
    this.floor.visible = false;
    r.clippingPlanes = this.clipUp;
    r.setRenderTarget(this.mirror);
    r.clear();
    r.render(this.scene, camera);
    r.clippingPlanes = [];
    this.world.scale.y = 1;
    this.floor.visible = true;
    r.setRenderTarget(target);
    r.clear();
    r.render(this.scene, camera);
  }

  dispose(): void {
    this.grains.dispose();
    this.shards.dispose();
    for (const d of this.disposables) d.dispose();
    this.assets.dispose();
  }
}
