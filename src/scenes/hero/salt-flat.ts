import {
  BackSide, CanvasTexture, Color, DirectionalLight, EquirectangularReflectionMapping, Group, HalfFloatType,
  HemisphereLight, Mesh, MeshPhysicalMaterial, MirroredRepeatWrapping, PerspectiveCamera, PlaneGeometry, Plane,
  PMREMGenerator, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector2, Vector3, Vector4,
  WebGLRenderTarget, AdditiveBlending, type Camera, type Material, type Texture, type WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Assets } from '../../engine/assets';
import { DEG } from '../../engine/math';
import type { Disposable, Viewport } from '../../engine/types';
import { NOISE_GLSL, UV_VS } from '../../engine/glsl';

/**
 * 盐原 · the salt-flat world: layered sky dome (plate + far ranges + cloud decks + analytic eclipse),
 * mirror-wet salt crust with analytic long shadows and pinhole-crescent sun flecks, and the obsidian
 * slab — a hollow monolith whose 2 m thick front wall parts like a pair of doors along the seam.
 * Shared via ctx.shared('salt-flat', …) so every chapter standing on the flat reuses one instance.
 *
 * Coordinates: metres, y up, the viewer starts at the origin looking down -z; eye height 1.7 m.
 *
 * Several chapters may render the flat in one frame (transitions update both sides before either
 * renders), so per-chapter state goes in a `FlatLook` passed to `render()`, never set in `update()`.
 */
export const EYE = 1.7;
export const SLAB = { x: 0, z: -600, w: 20, h: 140, d: 6 } as const;
/** Thickness of the slab's front wall (the two door leaves). */
export const DOOR_D = 2;
/** Angular radius of the sun / moon as seen from the flat (tangent-plane units). */
export const SUN_R = 0.0275;
export const MOON_R = SUN_R * 1.03;
/** Grazing key light for the analytic shadows: 7° above the horizon, from behind the slab. */
export const LIGHT_DIR = new Vector3(-0.0185, Math.tan(7 * DEG), -1).normalize();

/** Aim a camera at the slab from (x, EYE, z), pitched up by `pitchDeg` at slab distance. */
export function aimAtSlab(cam: PerspectiveCamera, x: number, z: number, pitchDeg: number): void {
  cam.position.set(x, EYE, z);
  const horiz = Math.hypot(SLAB.x - x, SLAB.z - z);
  cam.lookAt(SLAB.x, EYE + Math.tan(pitchDeg * DEG) * horiz, SLAB.z);
}

// Sun direction is fixed by composition: upper-left of the slab in the 1440×900 hero frame.
const sunBasis = (() => {
  const c = new PerspectiveCamera(30, 1440 / 900, 0.1, 9000);
  aimAtSlab(c, 0, 0, 1.9);
  c.updateMatrixWorld();
  const s = new Vector3(590 / 720 - 1, 1 - 196 / 450, 0.5).unproject(c).sub(c.position).normalize();
  const r = new Vector3().crossVectors(s, new Vector3(0, 1, 0)).normalize();
  const u = new Vector3().crossVectors(r, s).normalize();
  return { s, r, u };
})();
export const SUN_DIR = sunBasis.s;
export const SUN_RIGHT = sunBasis.r;
export const SUN_UP = sunBasis.u;

const VS_WORLD = /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

/** Lighting state of the flat. */
export interface FlatLight {
  /** 0 = eclipse dusk, 1 = high-key day. */
  day: number;
  /** Corona gain. */
  corona: number;
  /** Moon offset from the sun centre (tangent units, 0 = total). */
  moonOffset: number;
  /** Baily's bead intensity (diamond ring). */
  bead: number;
  /** Halation sweep across the water film: position 0..1 and intensity. */
  sweepY: number;
  sweepI: number;
  time: number;
}

/** Everything one chapter wants from the flat for its own render pass. */
export interface FlatLook {
  light: FlatLight;
  /** Screen-space horizon height (0..1 from top) for the halation sweep. */
  horizon?: number;
  /** Seam glow on the closed slab: intensity, core width. */
  slit?: readonly [number, number];
  /** How far each door leaf has slid sideways (m). */
  doors?: number;
  /** Frost-glass core glow inside the cut faces. */
  core?: number;
}

const SKY_FS = /* glsl */`
  uniform sampler2D tSky; uniform vec3 uS, uR, uU; uniform float uRs, uRm, uMoonD, uDay, uCorona, uBead, uTime, uFlip, uGain;
  varying vec3 vW;
  ${NOISE_GLSL}
  vec3 plate(vec3 d){
    float el = asin(clamp(d.y, -1.0, 1.0));
    float az = atan(d.x, -d.z);
    float v = 0.7005 - clamp(el / radians(23.0), 0.0, 1.0) * 0.7005;
    float u = 0.5 + az / radians(86.0);
    return texture2D(tSky, vec2(u, 1.0 - v)).rgb;
  }
  void main(){
    vec3 d = normalize(vW - cameraPosition);
    d.y *= uFlip;
    float eld = degrees(asin(clamp(d.y, -1.0, 1.0)));
    float az = atan(d.x, -d.z);
    float h = max(eld, 0.0);
    float sunAz = atan(uS.x, -uS.z);
    float toward = 0.5 + 0.5 * cos(az - sunAz);

    /* day: the painted plate (teal zenith → cream horizon) */
    vec3 day = plate(d) * uGain;
    /* eclipse: near-black zenith, 360° sunset band all round the horizon (orange toward the sun, rose away) */
    vec3 band = mix(vec3(0.95, 0.46, 0.26), vec3(0.98, 0.42, 0.12), toward);
    vec3 dusk = mix(vec3(0.016, 0.026, 0.040), vec3(0.003, 0.005, 0.008), smoothstep(3.0, 45.0, h));
    dusk += band * (exp(-h / 1.6) * 1.05 + exp(-h / 6.0) * 0.16) * (0.7 + 0.3 * toward);
    dusk += vec3(0.10, 0.16, 0.22) * 0.07 * exp(-h / 12.0);
    vec3 col = mix(dusk, day, uDay);

    /* cloud decks: thin stratus low on the horizon, sheared in azimuth */
    float cl = fbm(vec2(az * 5.5, log(h + 0.8) * 3.4 + 2.0) + vec2(uTime * 0.002, 0.0));
    float cl2 = noise(vec2(az * 38.0, h * 1.6));
    float cm = smoothstep(0.52, 0.80, cl) * (0.65 + 0.35 * cl2) * smoothstep(0.6, 1.6, h) * smoothstep(13.0, 2.5, h);
    vec3 cDay = mix(vec3(0.80, 0.78, 0.74), vec3(1.10, 0.86, 0.62), pow(toward, 6.0)) * mix(0.75, 1.05, smoothstep(1.0, 6.0, h));
    vec3 cDusk = band * (0.30 * exp(-h / 4.0) + 0.02) + vec3(0.004, 0.006, 0.009);
    col = mix(col, mix(cDusk, cDay, uDay), cm * mix(0.85, 0.42, uDay));

    /* far ranges: two hazy silhouettes riding the horizon (atmospheric perspective) */
    float r1 = 0.16 + 0.40 * fbm(vec2(az * 7.0, 3.1)) * smoothstep(-0.2, 0.6, sin(az * 1.7 + 1.0));
    float r2 = 0.04 + 0.22 * fbm(vec2(az * 13.0 + 4.0, 7.3));
    vec3 m1 = mix(band * 0.20 + vec3(0.02, 0.025, 0.035), vec3(0.74, 0.76, 0.76), uDay);
    vec3 m2 = mix(band * 0.11 + vec3(0.012, 0.016, 0.024), vec3(0.62, 0.66, 0.68), uDay);
    col = mix(col, m1, (1.0 - smoothstep(r1 - 0.02, r1 + 0.02, eld)) * step(-0.4, eld) * 0.55);
    col = mix(col, m2, (1.0 - smoothstep(r2 - 0.02, r2 + 0.02, eld)) * step(-0.4, eld) * 0.65);
    /* below the horizon (only seen past the ground's far edge): horizon haze */
    col = mix(col, mix(band * 0.35, vec3(0.86, 0.82, 0.76), uDay), smoothstep(0.0, -0.3, eld));

    /* sun, corona, moon in the tangent plane of the sun direction */
    float cs = dot(d, uS);
    if (cs > 0.0) {
      vec2 lp = vec2(dot(d, uR), dot(d, uU)) / cs;
      float r = length(lp);
      col += vec3(1.0, 0.84, 0.60) * (0.10 * exp(-r * 6.0) + 0.30 * exp(-r * 24.0)) * (0.15 + 0.85 * uDay);
      if (r < 0.5) {
        float ang = atan(lp.y, lp.x);
        float rr = max(r, uRs * 0.98);
        float lr = log(rr / uRs);
        /* helmet streamers: a few broad lobes reaching several radii, combed by fine radial filaments */
        float lobes = pow(0.5 + 0.5 * cos(2.0 * (ang - 0.35)), 3.0) * 0.8 + pow(0.5 + 0.5 * cos(3.0 * ang + 1.3), 6.0) * 0.5;
        float st = fbm(vec2(ang * 5.0, lr * 1.1 - uTime * 0.010));
        float fil = pow(noise(vec2(ang * 22.0, lr * 0.35 + uTime * 0.006)), 3.0);
        float plumes = pow(noise(vec2(ang * 60.0, lr * 0.2)), 6.0);
        float side = mix(1.0, 0.06 + 0.94 * smoothstep(0.35, -0.8, cos(ang)), uDay);
        float reach = mix(0.14, 0.42, lobes);
        float fall = pow(uRs / rr, 2.6) * smoothstep(reach, reach * 0.25, r);
        float inner = pow(uRs / rr, 7.0);
        float cor = (fall * (0.35 + 1.3 * st * st + 1.4 * fil + 1.2 * plumes) * (0.55 + lobes) + inner * 0.7) * side * uCorona;
        col += vec3(1.0, 0.95, 0.86) * cor * 1.5;
        float sunD = 1.0 - smoothstep(uRs * 0.985, uRs, r);
        float limb = 0.55 + 0.45 * sqrt(max(1.0 - (r * r) / (uRs * uRs), 0.0));
        col += vec3(1.0, 0.93, 0.78) * 7.0 * sunD * limb;
        /* chromosphere + prominences: rose flames just outside the limb, seen only while the moon covers it */
        float rim = exp(-abs(r - uRs * 1.01) / (uRs * 0.012));
        float prom = pow(noise(vec2(ang * 9.0, 1.7)), 5.0) * 4.0 * smoothstep(uRs * 1.14, uRs, r) * step(uRs, r);
        vec3 rose = vec3(1.6, 0.34, 0.20);
        vec2 mp = lp + vec2(uMoonD, 0.0);
        float mr = length(mp);
        float covered = 1.0 - smoothstep(0.0, uRs * 0.25, uMoonD);
        col += rose * (rim * 0.9 + prom) * covered * (1.0 - uDay);
        /* Baily's beads: sunlight through lunar valleys on the right limb, then the diamond */
        float beadA = abs(ang) ;
        float beads = pow(noise(vec2(ang * 40.0, 3.0)), 3.0) * exp(-abs(r - uRs) / (uRs * 0.04)) * smoothstep(0.7, 0.0, beadA);
        col += vec3(1.0, 0.95, 0.86) * uBead * (60.0 * exp(-length(lp - vec2(uRs * 0.99, 0.0)) / (uRs * 0.05)) + 14.0 * beads);
        float moon = 1.0 - smoothstep(uRm * 0.99, uRm, mr);
        vec3 moonC = vec3(0.004, 0.006, 0.008) + vec3(0.010, 0.013, 0.017) * (1.0 - mr / uRm) * (0.4 + 0.6 * uDay);
        col = mix(col, moonC, moon);
      }
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

const GROUND_FS = /* glsl */`
  uniform sampler2D tSalt, tMirror, tField; uniform vec2 uRes; uniform vec3 uL; uniform vec4 uBox[5], uField;
  uniform float uDay, uSweepY, uSweepI, uHzY, uMoon, uFieldOn, uFieldK, uTime; uniform vec3 uHaze;
  varying vec3 vW;
  ${NOISE_GLSL}
  float lum(vec3 c){ return dot(c, vec3(0.299, 0.587, 0.114)); }
  float boxShadow(vec3 p, vec4 b){
    if (b.w <= 0.0) return 1.0;
    float t = (b.y - p.z) / uL.z;
    if (t <= 0.0) return 1.0;
    vec3 q = p + uL * t;
    float pen = 0.04 + t * 0.0022;
    float sx = smoothstep(b.z + pen, b.z - pen, abs(q.x - b.x));
    float sy = smoothstep(b.w + pen, b.w - pen, q.y);
    return 1.0 - sx * sy;
  }
  /* pinhole images of the crescent sun: stretched ~8× along the grazing light, in a jittered lattice */
  float crescents(vec2 xz, float aa){
    vec2 cell = vec2(1.15, 6.4);
    vec2 g = xz / cell;
    vec2 id = floor(g);
    vec2 f = fract(g) - 0.5;
    float h1 = hash(id), h2 = hash(id + 17.31);
    vec2 c = (vec2(hash(id + 3.1), hash(id + 7.7)) - 0.5) * vec2(0.34, 0.36);
    vec2 q = (f - c) * cell;
    q.y /= 8.1;
    float r = mix(0.12, 0.22, h2);
    float d1 = length(q) - r;
    float d2 = length(q - vec2(0.0, uMoon * r)) - r * 1.03;
    float w = 0.03 + aa;
    return smoothstep(w, -w, d1) * smoothstep(-w, w, d2) * step(0.28, h1);
  }
  void main(){
    vec3 V = vW - cameraPosition; float dist = length(V); vec3 vd = V / dist;
    vec2 uv = vW.xz / 3.6;
    vec3 alb = texture2D(tSalt, uv).rgb;
    float e = 1.6 / 1024.0;
    float h0 = lum(alb), h1 = lum(texture2D(tSalt, uv + vec2(e, 0.0)).rgb), h2 = lum(texture2D(tSalt, uv + vec2(0.0, e)).rgb);
    /* macro: the same crust at 9× scale (reads from altitude), slow tonal drift, puddled vs crusted zones */
    vec3 big = texture2D(tSalt, vW.xz / 31.0 + 0.37).rgb;
    float far = smoothstep(25.0, 160.0, dist);
    alb = mix(alb, alb * 0.55 + big * 0.5, far * 0.55);
    float macro = fbm(vW.xz * 0.011);
    float puddle = smoothstep(0.45, 0.66, fbm(vW.xz * 0.021 + 3.0));
    alb *= mix(0.92, 1.03, macro) * mix(1.0, 0.9, puddle);
    float detail = 1.0 - smoothstep(18.0, 260.0, dist);
    float ridge = smoothstep(0.80, 0.92, h0);
    vec3 n = normalize(vec3((h0 - h1) * 7.0 * detail, 1.0, (h0 - h2) * 7.0 * detail));
    /* shadows: slab + casters (analytic), stone field (baked) */
    float sh = 1.0;
    for (int i = 0; i < 5; i++) sh *= boxShadow(vW, uBox[i]);
    float dens = 1.0;
    if (uFieldOn > 0.5) {
      vec2 fuv = (vW.xz - uField.xy) / uField.zw;
      if (fuv.x > 0.0 && fuv.x < 1.0 && fuv.y > 0.0 && fuv.y < 1.0) {
        vec4 fs = texture2D(tField, fuv);
        sh *= 1.0 - fs.r * uFieldK;
        dens = mix(1.0, fs.g * 1.6, fs.r * uFieldK);
      }
    }
    float aa = fwidth(vW.z) / 9.0;
    float spots = crescents(vW.xz, aa) * smoothstep(200.0, 40.0, dist) * dens;
    float lit = sh + (1.0 - sh) * min(spots, 1.0) * 0.78;
    float ndl = clamp(dot(n, uL), 0.0, 1.0);
    vec3 amb = mix(vec3(0.20, 0.12, 0.08), vec3(0.66, 0.71, 0.78), uDay);
    vec3 sunC = vec3(1.0, 0.84, 0.62);
    vec3 diff = alb * (amb + sunC * (0.42 + 3.6 * ndl) * 0.70 * lit * uDay);
    diff *= mix(0.10, 1.0, uDay);
    /* thin water film: screen-space mirror, roughened by the crust, streaked vertically like wet salt */
    vec2 suv = gl_FragCoord.xy / uRes;
    float rough = mix(1.0, 0.35, puddle);
    float ripple = sin(vW.x * 0.9 + uTime * 0.6 + sin(vW.z * 0.7)) * 0.0006 * puddle * detail;
    vec2 off = n.xz * vec2(0.5, 1.2) * 0.05 * detail * rough + vec2(ripple, -0.0012);
    float stk = 0.004 * rough + 0.001;
    vec3 refl = texture2D(tMirror, suv + off).rgb * 0.40
              + texture2D(tMirror, suv + off + vec2(0.0012, stk)).rgb * 0.22
              + texture2D(tMirror, suv + off + vec2(-0.0012, -stk)).rgb * 0.22
              + texture2D(tMirror, suv + off * 1.8 + vec2(0.0, stk * 2.2)).rgb * 0.16;
    float cosT = clamp(-vd.y, 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
    float wet = mix(mix(1.0, 0.42, ridge * detail), 1.0, puddle * 0.6);
    float m = clamp(mix(mix(0.05, 0.1, puddle), 1.0, F) * wet, 0.0, 1.0);
    refl *= mix(mix(0.62, 1.0, lit), 1.0, 1.0 - uDay);
    vec3 col = mix(diff, refl, m);
    /* crust ridges catch a rim of sky light at grazing angles */
    col += alb * ridge * detail * mix(vec3(0.30, 0.13, 0.05), vec3(0.10, 0.09, 0.07), uDay) * pow(1.0 - cosT, 3.0);
    float sy = 1.0 - gl_FragCoord.y / uRes.y;
    float bandY = mix(uHzY, 1.05, uSweepY);
    col += vec3(1.0, 0.70, 0.42) * uSweepI * 1.6 * exp(-pow((sy - bandY) / 0.03, 2.0)) * (0.35 + m);
    float haze = 1.0 - exp(-dist * 0.00045);
    col = mix(col, uHaze * mix(0.07, 1.0, uDay), haze * 0.55);
    gl_FragColor = vec4(col, 1.0);
  }`;

/**
 * Cut faces of the door leaves: conchoidal obsidian around a frost-glass core that glows when lit. Each
 * fracture cell is a shallow dish ringed by concentric shells (analytic normal from a 3×3 Voronoi); the
 * daylight spilling in through the opened doorway glints off the shell crests, so the sheen slides across
 * the face as the camera moves, and the frost core rakes the shells nearest it.
 */
const CUT_FS = /* glsl */`
  uniform float uCore, uDay; varying vec3 vW;
  ${NOISE_GLSL}
  vec2 hash2(vec2 p){ return fract(sin(vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)))) * 43758.5453); }
  void main(){
    float zc = vW.z - (${SLAB.z.toFixed(1)} + ${(SLAB.d / 2 - DOOR_D / 2).toFixed(2)});
    float sgn = vW.x < ${SLAB.x.toFixed(1)} ? 1.0 : -1.0;
    /* conchoidal fracture: nearest impact point (F1) in an anisotropic cell grid */
    vec2 S = vec2(1.6, 0.62);
    vec2 q = vec2(zc, vW.y) * S;
    vec2 b = floor(q);
    float F1 = 9.0; vec2 dv = vec2(0.0), id = vec2(0.0);
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
      vec2 c = b + vec2(float(i), float(j));
      vec2 d = q - (c + 0.12 + 0.76 * hash2(c));
      float l = length(d);
      if (l < F1) { F1 = l; dv = d; id = c; }
    }
    float ph = hash(id) * 6.2831, kk = 19.0 + 9.0 * hash(id + 3.1), m = 1.4;
    float fall = exp(-F1 * m);
    float shells = sin(F1 * kk + ph) * fall;
    float dh = -0.16 * F1 + 0.022 * fall * (kk * cos(F1 * kk + ph) - m * sin(F1 * kk + ph));
    vec2 g = dh * (dv / max(F1, 1e-4)) * S;                     // (d/dz, d/dy)
    g += (vec2(noise(vec2(zc, vW.y) * 23.0), noise(vec2(zc, vW.y) * 23.0 + 5.3)) - 0.5) * 0.18;  // hackle
    vec3 n = normalize(vec3(sgn, -g.y, -g.x));
    vec3 V = normalize(cameraPosition - vW);
    float nv = clamp(dot(n, V), 0.0, 1.0);
    float F = 0.04 + 0.96 * pow(1.0 - nv, 5.0);
    /* daylight from the doorway mouth (zc = +1), fading toward the back of the 2 m section */
    vec3 L = normalize(vec3(0.0, 0.3, 1.0));
    float nh = max(dot(n, normalize(L + V)), 0.0);
    float mouth = exp(-(1.0 - clamp(zc, -1.0, 1.0)) * 0.55) * (0.3 + 0.7 * uDay);
    vec3 day = vec3(1.0, 0.93, 0.84);
    vec3 col = vec3(0.004, 0.005, 0.007);
    col += day * (pow(nh, 70.0) * 3.0 + pow(nh, 10.0) * 0.05 + F * 0.05) * mouth;
    col += vec3(0.018, 0.021, 0.026) * (0.5 + 0.5 * shells) * mouth;
    /* frost core: a narrow glass seam, raking the shells that face it */
    float core = exp(-abs(zc) / 0.03) * 1.6;
    vec3 Lc = normalize(vec3(sgn * 0.15, 0.0, -sign(zc)));
    float rake = exp(-abs(zc) / 0.32) * 0.7 * pow(max(dot(n, Lc), 0.0), 4.0);
    float veins = pow(noise(vec2(zc * 4.0, vW.y * 0.4)), 8.0) * 2.0 * exp(-abs(zc) / 0.6);
    vec3 frost = vec3(0.75, 0.88, 0.95);
    col += frost * (core + rake + veins) * uCore;
    gl_FragColor = vec4(col, 1.0);
  }`;

export class SaltFlat implements Disposable {
  readonly scene = new Scene();
  /** Everything mirrored by the water film (sky, slab, props). Add your props here. */
  readonly world = new Group();
  readonly ready: Promise<void>;
  readonly obsidian: MeshPhysicalMaterial;
  /** PMREM environment (sky above, salt below) for props' physical materials; set once `ready` resolves. */
  env: Texture | null = null;
  readonly slitUniforms = { uI: { value: 0 }, uW: { value: 0.1 } };
  readonly groundUniforms;
  /** Low warm key light (behind the slab) and sky/salt bounce for props; driven by FlatLight.day. */
  readonly sun = new DirectionalLight(0xffd6a0, 0);
  readonly bounce = new HemisphereLight(0x5f8790, 0xf1e6d6, 0);
  private readonly skyUniforms;
  private readonly cutUniforms = { uCore: { value: 0 }, uDay: { value: 1 } };
  private readonly doorL: Mesh;
  private readonly doorR: Mesh;
  private readonly assets: Assets;
  private readonly blank: Texture;
  private readonly mirror = new WebGLRenderTarget(16, 16, { type: HalfFloatType });
  private readonly ground: Mesh;
  private readonly clipUp = [new Plane(new Vector3(0, -1, 0), 0)];
  private envBase = 0.08;
  private readonly disposables: { dispose(): void }[] = [];
  /** Meshes hidden during the mirror pass (decals on the ground). */
  readonly mirrorHidden = new Set<Mesh>();

  constructor(private readonly renderer: WebGLRenderer) {
    this.assets = new Assets(renderer);
    const tSky = this.assets.texture('/env/salt-flat/sky.jpg', { set: { wrapS: MirroredRepeatWrapping } });
    const tSalt = this.assets.texture('/env/salt-flat/salt.jpg', { set: { wrapS: RepeatWrapping, wrapT: RepeatWrapping } });
    this.scene.add(this.world);

    /* key + bounce for lit props (mirrored with the world, which is what a reflection needs) */
    // dead behind the slab (no x lean): the slab's flanks stay unlit instead of flaring a grazing sun glint
    this.sun.position.set(0, LIGHT_DIR.y, LIGHT_DIR.z).multiplyScalar(400).add(new Vector3(0, 0, SLAB.z));
    this.sun.target.position.set(0, 0, SLAB.z);
    this.world.add(this.sun, this.sun.target, this.bounce);

    /* sky dome: painted plate + far ranges + cloud decks + analytic sun, corona, moon */
    this.skyUniforms = {
      tSky: { value: tSky }, uS: { value: SUN_DIR }, uR: { value: SUN_RIGHT }, uU: { value: SUN_UP },
      uRs: { value: SUN_R }, uRm: { value: MOON_R }, uMoonD: { value: SUN_R * 0.82 }, uDay: { value: 1 }, uCorona: { value: 1 },
      uBead: { value: 0 }, uTime: { value: 0 }, uFlip: { value: 1 }, uGain: { value: 1.08 },
    };
    const skyMat = new ShaderMaterial({ uniforms: this.skyUniforms, side: BackSide, depthWrite: false, vertexShader: VS_WORLD, fragmentShader: SKY_FS });
    const sky = new Mesh(new SphereGeometry(6000, 48, 24), skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.world.add(sky);
    this.disposables.push(sky.geometry, skyMat);

    /* the slab: a 4 m rear body + two 2 m door leaves meeting at the seam */
    this.obsidian = new MeshPhysicalMaterial({
      color: 0x010102, roughness: 0.18, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.09, envMapIntensity: 0.08,
    });
    const voidMat = new ShaderMaterial({ vertexShader: VS_WORLD, fragmentShader: 'void main(){ gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }' });
    const cutMat = new ShaderMaterial({ uniforms: this.cutUniforms, vertexShader: VS_WORLD, fragmentShader: CUT_FS });
    const o = this.obsidian;
    // BoxGeometry face groups: +x, -x, +y, -y, +z, -z
    const bodyGeo = new RoundedBoxGeometry(SLAB.w, SLAB.h, SLAB.d - DOOR_D, 3, 0.35);
    bodyGeo.translate(0, SLAB.h / 2, 0);
    const body = new Mesh(bodyGeo, [o, o, o, o, voidMat, o]);
    body.position.set(SLAB.x, 0, SLAB.z - DOOR_D / 2);
    const doorGeo = new RoundedBoxGeometry(SLAB.w / 2, SLAB.h, DOOR_D, 3, 0.3);
    doorGeo.translate(0, SLAB.h / 2, 0);
    const doorZ = SLAB.z + SLAB.d / 2 - DOOR_D / 2;
    this.doorL = new Mesh(doorGeo, [cutMat, o, o, o, o, o]);
    this.doorR = new Mesh(doorGeo, [o, cutMat, o, o, o, o]);
    this.doorL.position.set(SLAB.x - SLAB.w / 4, 0, doorZ);
    this.doorR.position.set(SLAB.x + SLAB.w / 4, 0, doorZ);
    this.world.add(body, this.doorL, this.doorR);
    const slitMat = new ShaderMaterial({
      uniforms: this.slitUniforms, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: UV_VS,
      fragmentShader: /* glsl */`uniform float uI, uW; varying vec2 vUv;
        void main(){
          float x = (vUv.x - 0.5) * 36.0;
          float core = exp(-pow(abs(x) / uW, 1.8));
          float glow = exp(-abs(x) / (uW * 6.0)) * 0.24 + exp(-abs(x) / (uW * 24.0)) * 0.025;
          float vf = smoothstep(0.0, 0.004, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
          vec3 c = vec3(1.4, 2.6, 2.75) * core + vec3(0.14, 0.42, 0.48) * glow;
          gl_FragColor = vec4(c * uI * vf, 1.0);
        }`,
    });
    const slit = new Mesh(new PlaneGeometry(36, 136), slitMat);
    slit.position.set(0, 68, SLAB.z + SLAB.d / 2 + 0.03);
    this.world.add(slit);
    this.disposables.push(bodyGeo, doorGeo, this.obsidian, voidMat, cutMat, slit.geometry, slitMat);

    /* salt crust + thin water film (screen-space mirror) + analytic long shadows + crescent flecks */
    const blank = (this.blank = new CanvasTexture(document.createElement('canvas')));
    this.disposables.push(blank);
    this.groundUniforms = {
      tSalt: { value: tSalt as Texture }, tMirror: { value: this.mirror.texture as Texture }, tField: { value: blank as Texture },
      uRes: { value: new Vector2(1, 1) }, uL: { value: LIGHT_DIR },
      uBox: { value: Array.from({ length: 5 }, () => new Vector4(0, 0, 0, 0)) },
      uField: { value: new Vector4(0, 0, 1, 1) }, uFieldOn: { value: 0 }, uFieldK: { value: 1 },
      uDay: { value: 1 }, uSweepY: { value: 0 }, uSweepI: { value: 0 }, uHaze: { value: new Color(0.86, 0.80, 0.70) },
      uHzY: { value: 0.45 }, uMoon: { value: 0.82 }, uTime: { value: 0 },
    };
    this.groundUniforms.uBox.value[0]!.set(SLAB.x, SLAB.z, SLAB.w / 2, SLAB.h);
    const groundMat = new ShaderMaterial({ uniforms: this.groundUniforms, vertexShader: VS_WORLD, fragmentShader: GROUND_FS });
    this.ground = new Mesh(new PlaneGeometry(12000, 12000), groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.position.set(0, 0, -600);
    this.scene.add(this.ground);
    this.disposables.push(this.ground.geometry, groundMat, this.mirror);

    this.ready = this.assets.ready().then(() => this.buildEnvironment(tSky));
  }

  /** Reflection environment for the obsidian: sky plate above, salt below. */
  private buildEnvironment(tSky: Texture): void {
    const cv = document.createElement('canvas');
    cv.width = 1024;
    cv.height = 512;
    const g = cv.getContext('2d')!;
    g.drawImage(tSky.image as CanvasImageSource, 0, 0, 1536, 718, 0, 0, 1024, 256);
    const gr = g.createLinearGradient(0, 256, 0, 512);
    gr.addColorStop(0, '#f4efe6');
    gr.addColorStop(1, '#d6d1c8');
    g.fillStyle = gr;
    g.fillRect(0, 256, 1024, 256);
    const eq = new CanvasTexture(cv);
    eq.mapping = EquirectangularReflectionMapping;
    eq.colorSpace = SRGBColorSpace;
    const pmrem = new PMREMGenerator(this.renderer);
    const env = pmrem.fromEquirectangular(eq);
    this.obsidian.envMap = env.texture;
    this.obsidian.needsUpdate = true;
    this.env = env.texture;
    eq.dispose();
    pmrem.dispose();
    this.disposables.push(env);
  }

  /** Analytic shadow caster i (1..4; 0 is the slab): centre x/z, half width, height (0 = none). */
  setShadowBox(i: number, x: number, z: number, halfW: number, h: number): void {
    this.groundUniforms.uBox.value[i]!.set(x, z, halfW, h);
  }

  /**
   * Baked shadow map for a field of props (r = shadow, g = crescent density inside it), covering the
   * world rectangle x0..x0+w, z0..z0+d. Pass null to remove.
   */
  setFieldShadow(tex: Texture | null, x0 = 0, z0 = 0, w = 1, d = 1): void {
    const g = this.groundUniforms;
    g.tField.value = tex ?? this.blank;
    g.uField.value.set(x0, z0, w, d);
    g.uFieldOn.value = tex ? 1 : 0;
  }

  /** Apply a light state (also used by chapters that render the flat alone). */
  setLight(l: FlatLight): void {
    const s = this.skyUniforms;
    s.uMoonD.value = l.moonOffset;
    s.uBead.value = l.bead;
    s.uDay.value = l.day;
    s.uCorona.value = l.corona;
    s.uTime.value = l.time;
    const g = this.groundUniforms;
    g.uDay.value = l.day;
    g.uSweepY.value = l.sweepY;
    g.uSweepI.value = l.sweepI;
    g.uMoon.value = Math.min(1.2, l.moonOffset / SUN_R);
    g.uTime.value = l.time;
    const k = 0.06 + 0.94 * l.day;
    this.obsidian.envMapIntensity = this.envBase * k;
    this.cutUniforms.uDay.value = l.day;
    this.sun.intensity = 3.2 * l.day;
    this.bounce.intensity = 0.25 + 0.95 * l.day;
  }

  /** Screen-space horizon height (0..1 from top) used by the halation sweep. */
  setHorizon(yFromTop: number): void {
    this.groundUniforms.uHzY.value = yFromTop;
  }

  private apply(look: FlatLook): void {
    this.setLight(look.light);
    if (look.horizon !== undefined) this.setHorizon(look.horizon);
    const [si, sw] = look.slit ?? [0, 0.1];
    this.slitUniforms.uI.value = si;
    this.slitUniforms.uW.value = sw;
    const open = look.doors ?? 0;
    this.doorL.position.x = SLAB.x - SLAB.w / 4 - open;
    this.doorR.position.x = SLAB.x + SLAB.w / 4 + open;
    this.cutUniforms.uCore.value = look.core ?? 0;
  }

  resize(vp: Viewport): void {
    const bw = Math.round(vp.width * vp.dpr), bh = Math.round(vp.height * vp.dpr);
    this.mirror.setSize(Math.max(1, Math.round(bw / 2)), Math.max(1, Math.round(bh / 2)));
    this.groundUniforms.uRes.value.set(bw, bh);
  }

  /** Mirror pass (half-res, world flipped about the water film) then the main pass into `target`. */
  render(r: WebGLRenderer, camera: Camera, target: WebGLRenderTarget, look?: FlatLook): void {
    if (look) this.apply(look);
    this.world.scale.y = -1;
    this.skyUniforms.uFlip.value = -1;
    this.ground.visible = false;
    const hidden: Mesh[] = [];
    for (const m of this.mirrorHidden) if (m.visible) { m.visible = false; hidden.push(m); }
    r.clippingPlanes = this.clipUp;
    r.setRenderTarget(this.mirror);
    r.clear();
    r.render(this.scene, camera);
    r.clippingPlanes = [];
    this.world.scale.y = 1;
    this.skyUniforms.uFlip.value = 1;
    this.ground.visible = true;
    for (const m of hidden) m.visible = true;
    r.setRenderTarget(target);
    r.clear();
    r.render(this.scene, camera);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.assets.dispose();
  }
}

/** Material helper for props: physical stone that picks up the flat's environment once it exists. */
export function withEnv<M extends Material & { envMap: Texture | null }>(flat: SaltFlat, m: M): M {
  void flat.ready.then(() => { m.envMap = flat.env; m.needsUpdate = true; });
  return m;
}
