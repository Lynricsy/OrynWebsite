import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Group, HalfFloatType, LinearFilter, Mesh, PerspectiveCamera, Plane,
  PlaneGeometry,
  Scene, ShaderMaterial, Vector2, Vector3, Vector4, WebGLRenderTarget,
  type Camera, type Object3D, type WebGLRenderer,
} from 'three';
import { NOISE_GLSL } from '../../engine/glsl';
import type { PostParams } from '../../engine/post';
import type { ChapterContext, Disposable, Viewport } from '../../engine/types';

/**
 * E4 碑廊 · the obsidian gallery inside the monolith, shared by views / artifacts / files (and t-fall, t-oculus).
 *
 * A long arched corridor of conchoidally fractured black glass (every chip a shallow bowl with ripple
 * rings, so highlights sweep in scallops), a polished obsidian floor that mirrors everything (half-res
 * mirror pass), three warm guide lines on the floor, alabaster light panels set into the walls, and at
 * the far end a domed rotunda whose oculus frames the eclipsed sun.
 *
 * Coordinates (metres): floor y = 0, corridor axis x = 0 running from z = +14 (entrance) toward -z,
 * the rotunda is centred at (0, 0, ROTUNDA.z). Chapters own their zone of the corridor (see ZONES).
 */
export const CORRIDOR = { halfW: 3.6, spring: 4.4, z0: 26, eye: 1.6 } as const;
export const ROTUNDA = { z: -84, r: 7.6, wallH: 5.2, oculusR: 1.3 } as const;
/** Top of the dome (the oculus rim) — y where the corona shows. */
export const OCULUS_Y = ROTUNDA.wallH + Math.sqrt(ROTUNDA.r ** 2 - ROTUNDA.oculusR ** 2);
/** x of the three floor guide lines (continuous with the light room's fallen screens). */
export const LINES_X = [-2.35, 0, 2.35] as const;
/** Radius of the ring the guide lines close into around the rotunda's table. */
export const RING_R = 3.4;
/** Chapter zones along the corridor (z ranges, entrance → rotunda). */
export const ZONES = { views: [14, -18], artifacts: [-18, -62], files: [-62, -96] } as const;

/** Camera pose shared across a hard cut between two corridor chapters: end of one = start of the next. */
export interface Pose { pos: readonly [number, number, number]; look: readonly [number, number, number]; fov: number }
export const HANDOFF = {
  /** t-fall lands here (views, enter = 1, local = 0). */
  viewsStart: { pos: [0, 1.6, 12], look: [0, 1.5, -30], fov: 40 },
  viewsEnd: { pos: [0, 1.6, -18], look: [0, 1.5, -48], fov: 40 },
  artifactsEnd: { pos: [0, 1.6, -62], look: [0, 1.5, -92], fov: 40 },
} as const satisfies Record<string, Pose>;

/** Decorative alabaster panels set into the walls: [side (-1 left, +1 right), z]. */
const PANELS: ReadonlyArray<readonly [number, number]> = [
  [1, 8], [-1, 2], [-1, -6.5], [1, -14], [1, -22], [1, -34], [1, -46], [-1, -66], [1, -66],
];
const MAX_PANELS = 8; // per side, shader loop bound
const PANEL = { w: 1.25, h: 3.7, y0: 0.32 } as const;

export interface CorridorLook {
  /** Overall light 0..1 (t-fall brings the gallery up from black). */
  light: number;
  /** Floor guide lines 0..1. */
  lines: number;
  /** Lines lit from the entrance up to this z (they run ahead of the camera in t-fall). */
  lineReach: number;
  /** Wall panels 0..1. */
  panels: number;
  /** Oculus / corona light column in the rotunda 0..1 (t-oculus pushes past 1). */
  oculus: number;
  time: number;
}

export const defaultCorridorLook = (): CorridorLook => ({ light: 1, lines: 1, lineReach: -200, panels: 1, oculus: 0.6, time: 0 });

/* ------------------------------------------------------------------------------------------------ */

/** Shared GLSL: cells, chip displacement, analytic corridor radiance for reflections. */
const COMMON = /* glsl */`
  ${NOISE_GLSL}
  uniform float uLight, uLines, uReach, uPanels, uOculus, uTime, uFlip;
  uniform vec4 uPanelL[${MAX_PANELS}], uPanelR[${MAX_PANELS}]; // (z, on, 0, 0)
  uniform vec3 uRot; // rotunda centre z, radius, oculus y
  const float W = ${CORRIDOR.halfW.toFixed(3)};
  const float LX0 = ${LINES_X[0].toFixed(3)}, LX1 = ${LINES_X[1].toFixed(3)}, LX2 = ${LINES_X[2].toFixed(3)};
  const float RING = ${RING_R.toFixed(3)};
  const vec3 WARM = vec3(1.0, 0.86, 0.62);
  const vec3 LINE_C = vec3(1.0, 0.9, 0.72);

  vec2 hash2(vec2 p){ p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }

  // nearest feature point among the 2x2 likely cells (jitter kept in 0.2..0.8 so this is near-exact)
  void cells(vec2 q, out vec2 c1, out vec2 id1, out float f1, out float f2){
    vec2 b = floor(q), f = fract(q), o = step(0.5, f) - 1.0;
    f1 = 1e9; f2 = 1e9; c1 = vec2(0.0); id1 = vec2(0.0);
    for (int j = 0; j < 2; j++) for (int i = 0; i < 2; i++) {
      vec2 id = b + o + vec2(float(i), float(j));
      vec2 c = id + 0.2 + 0.6 * hash2(id);
      float d = dot(q - c, q - c);
      if (d < f1) { f2 = f1; f1 = d; c1 = c; id1 = id; } else if (d < f2) { f2 = d; }
    }
  }

  // conchoidal chip field on a surface parameterised in metres (s along the profile, t along the run).
  // Each cell is one shallow scoop knapped off the glass: a planar tilt, a gentle bowl around the impact
  // point and fine concentric ripple rings that fade away from it (the shell-fan sheen of fractured
  // obsidian). Geometry only takes a few centimetres of relief; the fan lives in the normal.
  // Returns inward offset (x), its normal gradient (yz) and edge proximity in metres (w).
  vec4 chips(vec2 q, float cell, float mpp){
    vec2 c, id; float f1, f2;
    cells(q / cell, c, id, f1, f2);
    vec2 r = (q / cell - c) * cell;
    vec2 h = hash2(id + 7.31);
    vec2 g = (hash2(id + 3.17) - 0.5) * 0.36;
    // concave scoops: reflections compress into curved streaks instead of flat mirrored patches
    float k = 0.12 + 0.1 * h.x;
    float d = 0.02 + 0.05 * h.y + 0.12 * (dot(g, r) + k * dot(r, r));
    vec2 grad = g + 2.0 * k * r;
    // fine ridges fanning out to one side of the impact point (the shell fan), faded where they would alias
    float rr = length(r) + 1e-4;
    float freq = 32.0 + 14.0 * h.x;
    float ang = h.y * 6.2832;
    float fan = smoothstep(0.1, 0.8, dot(r / rr, vec2(cos(ang), sin(ang))));
    float rip = sin(rr * freq + h.y * 6.28) * 0.03 * fan * exp(-rr * 1.0) * (1.0 - smoothstep(0.6, 1.8, mpp * freq));
    grad += rip * r / rr;
    float edge = (sqrt(f2) - sqrt(f1)) * cell;
    return vec4(clamp(d, 0.0, 0.16), grad, edge);
  }

  float panelHit(vec3 h, vec4 p){
    float dz = abs(h.z - p.x) - ${(PANEL.w / 2).toFixed(3)};
    float dy = max(${PANEL.y0.toFixed(3)} - h.y, h.y - ${(PANEL.y0 + PANEL.h).toFixed(3)});
    return p.y * (1.0 - smoothstep(-0.05, 0.05, max(dz, dy))) + p.y * 0.12 * exp(-max(max(dz, dy), 0.0) * 2.0);
  }

  // radiance arriving along ray (P, R) — an analytic stand-in for the corridor's light sources
  vec3 corridorEnv(vec3 P, vec3 R){
    vec3 col = vec3(0.004, 0.0045, 0.006) * (0.6 + 0.4 * R.y); // dim cold fill
    // floor guide lines
    if (R.y < -0.001) {
      float t = -P.y / R.y;
      vec3 h = P + R * t;
      float w = 0.014 + 0.0012 * t;
      float l = exp(-abs(h.x - LX0) / w) + exp(-abs(h.x - LX1) / w) + exp(-abs(h.x - LX2) / w);
      float run = step(h.z, ${CORRIDOR.z0.toFixed(1)}) * step(RING, length(h.xz - vec2(0.0, uRot.x))) * smoothstep(uReach - 1.0, uReach + 1.0, h.z);
      float ring = exp(-abs(length(h.xz - vec2(0.0, uRot.x)) - RING) / w) * step(h.z, uRot.x + uRot.y);
      col += LINE_C * 1.3 * uLines * (l * run + ring);
    }
    // panels on the facing wall
    if (abs(R.x) > 0.02) {
      float side = sign(R.x);
      float t = (side * (W - 0.5) - P.x) / R.x;
      if (t > 0.0) {
        vec3 h = P + R * t;
        float s = 0.0;
        for (int i = 0; i < ${MAX_PANELS}; i++) s += panelHit(h, side > 0.0 ? uPanelR[i] : uPanelL[i]);
        col += WARM * 1.1 * s * uPanels;
      }
    }
    // the rotunda's light far down the corridor: the lit arch at the end subtends only a few degrees
    vec3 toRv = vec3(0.0, 3.2, uRot.x) - P;
    float dR = length(toRv);
    float a2 = 2.0 * (1.0 - dot(R, toRv / dR));
    col += WARM * 0.9 * uOculus * exp(-a2 * dR * dR / 5.0) * smoothstep(9.0, 18.0, dR);
    // the oculus itself, seen from inside the rotunda: a bright disc overhead
    vec3 toO = vec3(0.0, uRot.z, uRot.x) - P;
    float dO = length(toO);
    float aO = 2.0 * (1.0 - dot(R, toO / dO));
    float inRot = 1.0 - smoothstep(uRot.y, uRot.y + 3.0, length(P.xz - vec2(0.0, uRot.x)));
    col += vec3(1.0, 0.93, 0.8) * 2.5 * uOculus * exp(-aO * dO * dO / 1.7) * inRot;
    col += vec3(1.0, 0.92, 0.78) * smoothstep(0.75, 1.0, R.y) * 0.05 * uOculus;
    return col;
  }

  vec3 obsidian(vec3 P, vec3 N, vec3 V, float edge){
    vec3 R = reflect(-V, N);
    float cosT = clamp(dot(N, V), 0.0, 1.0);
    float F = 0.04 + 0.96 * pow(1.0 - cosT, 5.0);
    // volcanic glass is dark: a strong but narrow reflection, most of the surface stays black
    vec3 spec = corridorEnv(P, R) * F * 0.5;
    // knapped ridges between scoops catch a thread of light
    spec += corridorEnv(P, normalize(R + vec3(0.0, 0.35, 0.0))) * smoothstep(0.035, 0.0, edge) * 0.12;
    vec3 base = vec3(0.0022, 0.0023, 0.0026);
    return (base + spec) * uLight;
  }
`;

const WALL_VS = /* glsl */`
  ${COMMON}
  attribute vec2 st;      // s along the profile (m), t along the run (m)
  uniform float uKind;    // 0 corridor, 1 rotunda
  varying vec2 vSt; varying vec3 vW;
  // profile frame: point, inward normal, tangent along s (3D)
  void frame(vec2 st, out vec3 P, out vec3 Nin, out vec3 Ts, out vec3 Tt){
    if (uKind < 0.5) {
      float H = ${CORRIDOR.spring.toFixed(3)}, PI = 3.14159265, s = st.x;
      if (s < H) { P = vec3(-W, s, 0.0); Nin = vec3(1, 0, 0); Ts = vec3(0, 1, 0); }
      else if (s < H + PI * W) { float ph = PI - (s - H) / W; P = vec3(W * cos(ph), H + W * sin(ph), 0.0); Nin = -vec3(cos(ph), sin(ph), 0.0); Ts = vec3(sin(ph), -cos(ph), 0.0); }
      else { P = vec3(W, H - (s - H - PI * W), 0.0); Nin = vec3(-1, 0, 0); Ts = vec3(0, -1, 0); }
      P.z = -st.y; Tt = vec3(0, 0, -1);
    } else {
      float R = uRot.y, H = ${ROTUNDA.wallH.toFixed(3)}, s = st.x, a = st.y / R;
      vec2 rad = vec2(sin(a), cos(a));
      vec2 py, ny, ty; // (radial, y)
      if (s < H) { py = vec2(R, s); ny = vec2(-1.0, 0.0); ty = vec2(0.0, 1.0); }
      else { float ph = (s - H) / R; py = vec2(R * cos(ph), H + R * sin(ph)); ny = -vec2(cos(ph), sin(ph)); ty = vec2(-sin(ph), cos(ph)); }
      P = vec3(rad.x * py.x, py.y, uRot.x + rad.y * py.x);
      Nin = vec3(rad.x * ny.x, ny.y, rad.y * ny.x);
      Ts = vec3(rad.x * ty.x, ty.y, rad.y * ty.x);
      Tt = vec3(rad.y, 0.0, -rad.x);
    }
  }
  void main(){
    vec3 P, Nin, Ts, Tt;
    frame(st, P, Nin, Ts, Tt);
    vec4 ch = chips(st, 2.2, 1.0);
    // keep the floor seam and the panel recesses calmer
    float calm = smoothstep(0.0, 0.5, st.x);
    vec3 pos = P + Nin * ch.x * calm;
    vSt = st;
    vec4 w = modelMatrix * vec4(pos, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const WALL_FS = /* glsl */`
  ${COMMON}
  uniform float uKind;
  varying vec2 vSt; varying vec3 vW;
  void frame(vec2 st, out vec3 Nin, out vec3 Ts, out vec3 Tt){
    if (uKind < 0.5) {
      float H = ${CORRIDOR.spring.toFixed(3)}, PI = 3.14159265, s = st.x;
      if (s < H) { Nin = vec3(1, 0, 0); Ts = vec3(0, 1, 0); }
      else if (s < H + PI * W) { float ph = PI - (s - H) / W; Nin = -vec3(cos(ph), sin(ph), 0.0); Ts = vec3(sin(ph), -cos(ph), 0.0); }
      else { Nin = vec3(-1, 0, 0); Ts = vec3(0, -1, 0); }
      Tt = vec3(0, 0, -1);
    } else {
      float R = uRot.y, H = ${ROTUNDA.wallH.toFixed(3)}, s = st.x, a = st.y / R;
      vec2 rad = vec2(sin(a), cos(a));
      vec2 ny, ty;
      if (s < H) { ny = vec2(-1.0, 0.0); ty = vec2(0.0, 1.0); }
      else { float ph = (s - H) / R; ny = -vec2(cos(ph), sin(ph)); ty = vec2(-sin(ph), cos(ph)); }
      Nin = vec3(rad.x * ny.x, ny.y, rad.y * ny.x);
      Ts = vec3(rad.x * ty.x, ty.y, rad.y * ty.x);
      Tt = vec3(rad.y, 0.0, -rad.x);
    }
  }
  void main(){
    vec3 Pu = vW * vec3(1.0, uFlip, 1.0);
    vec3 cam = cameraPosition * vec3(1.0, uFlip, 1.0);
    if (uKind > 0.5) {
      // the corridor's mouth in the rotunda wall
      float archY = ${CORRIDOR.spring.toFixed(3)} + sqrt(max(W * W - Pu.x * Pu.x, 0.0));
      if (Pu.z > uRot.x && abs(Pu.x) < W - 0.02 && Pu.y < archY) discard;
      // the oculus itself
      if (Pu.y > ${(OCULUS_Y - 0.05).toFixed(3)}) discard;
    }
    vec3 Nin, Ts, Tt;
    frame(vSt, Nin, Ts, Tt);
    vec4 ch = chips(vSt, 2.2, length(fwidth(vSt)));
    float calm = smoothstep(0.0, 0.5, vSt.x);
    vec3 N = normalize(Nin - (ch.y * Ts + ch.z * Tt) * calm);
    vec3 V = normalize(cam - Pu);
    vec3 col = obsidian(Pu, N, V, ch.w);
    // warm bounce around the wall panels, cold seep near the floor
    float glow = 0.0;
    for (int i = 0; i < ${MAX_PANELS}; i++) {
      vec4 p = Pu.x < 0.0 ? uPanelL[i] : uPanelR[i];
      glow += p.y * exp(-abs(Pu.z - p.x) * 0.9) * exp(-abs(Pu.y - 2.1) * 0.5);
    }
    if (uKind > 0.5) glow += uOculus * 0.6 * smoothstep(2.0, 12.0, Pu.y);
    col += WARM * glow * 0.045 * uPanels * uLight * (0.35 + 0.65 * max(dot(N, vec3(0.0, 0.3, 0.95)), 0.0));
    gl_FragColor = vec4(col, 1.0);
  }`;

const FLOOR_FS = /* glsl */`
  ${COMMON}
  uniform sampler2D tMirror; uniform vec2 uRes;
  varying vec3 vW;
  void main(){
    vec3 P = vW;
    vec3 V = normalize(cameraPosition - P);
    // polished obsidian slabs: large plates with faint seams, a few warm hairline veins
    vec2 c, id; float f1, f2;
    cells(P.xz / 2.6, c, id, f1, f2);
    float seam = smoothstep(0.035, 0.0, sqrt(f2) - sqrt(f1));
    vec2 tilt = (hash2(id) - 0.5) * 0.004;
    float vein = smoothstep(0.012, 0.0, abs(fbm(P.xz * 0.7 + 3.0) - 0.52)) * smoothstep(0.55, 0.75, fbm(P.xz * 0.21));
    vec2 suv = gl_FragCoord.xy / uRes;
    vec2 off = tilt + vec2(fbm(P.xz * 3.0) - 0.5, fbm(P.xz * 3.0 + 9.0) - 0.5) * 0.0015;
    vec3 m = texture2D(tMirror, suv + off).rgb * 0.5;
    vec2 px = 1.6 / uRes;
    m += texture2D(tMirror, suv + off + vec2(px.x, 0.0)).rgb * 0.125;
    m += texture2D(tMirror, suv + off - vec2(px.x, 0.0)).rgb * 0.125;
    m += texture2D(tMirror, suv + off + vec2(0.0, px.y)).rgb * 0.125;
    m += texture2D(tMirror, suv + off - vec2(0.0, px.y)).rgb * 0.125;
    float cosT = clamp(V.y, 0.0, 1.0);
    float F = 0.05 + 0.95 * pow(1.0 - cosT, 5.0);
    vec3 col = vec3(0.0028, 0.003, 0.0034) * uLight;
    col += m * mix(0.32, 1.0, F) * (1.0 - seam * 0.7);
    col += WARM * vein * 0.03 * uLight;
    // guide lines inlaid in the floor
    float w = 0.011 + length(cameraPosition - P) * 0.0006;
    float aa = fwidth(P.x) * 1.2;
    float l = 0.0;
    l += 1.0 - smoothstep(w - aa, w + aa, abs(P.x - LX0));
    l += 1.0 - smoothstep(w - aa, w + aa, abs(P.x - LX1));
    l += 1.0 - smoothstep(w - aa, w + aa, abs(P.x - LX2));
    float inCorr = step(P.z, ${CORRIDOR.z0.toFixed(1)}) * step(RING, length(P.xz - vec2(0.0, uRot.x)));
    float run = inCorr * smoothstep(uReach - 1.5, uReach + 0.5, P.z);
    float rd = abs(length(P.xz - vec2(0.0, uRot.x)) - RING);
    float ring = (1.0 - smoothstep(w - aa, w + aa, rd)) * smoothstep(1.0, 0.0, uReach - uRot.x);
    float halo = (exp(-abs(P.x - LX0) * 6.0) + exp(-abs(P.x - LX1) * 6.0) + exp(-abs(P.x - LX2) * 6.0)) * run + exp(-rd * 6.0) * smoothstep(1.0, 0.0, uReach - uRot.x);
    col += LINE_C * (3.4 * (l * run + ring) + 0.05 * halo) * uLines;
    // pool of oculus light on the rotunda floor
    float pool = exp(-dot(P.xz - vec2(0.0, uRot.x), P.xz - vec2(0.0, uRot.x)) / 9.0);
    col += WARM * pool * 0.05 * uOculus * uLight;
    gl_FragColor = vec4(col, 1.0);
  }`;

const FLOOR_VS = /* glsl */`varying vec3 vW;
  void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const PANEL_FS = /* glsl */`
  ${NOISE_GLSL}
  uniform float uI; varying vec2 vUv; varying vec3 vW;
  void main(){
    // backlit alabaster: veined, brighter at the centre, a bronze reveal at the rim
    vec2 p = vUv * vec2(1.25, 3.7);
    float v = fbm(p * 1.4 + vW.z * 0.37) * 0.65 + fbm(p * 4.0 + 11.0) * 0.35;
    float veins = smoothstep(0.02, 0.0, abs(fbm(p * 0.9 + vW.z) - 0.5)) * 0.5;
    vec2 e = min(vUv, 1.0 - vUv) * vec2(1.25, 3.7);
    float rim = smoothstep(0.0, 0.07, min(e.x, e.y));
    float core = 0.7 + 0.3 * exp(-pow((vUv.x - 0.5) / 0.4, 2.0));
    vec3 c = vec3(1.0, 0.83, 0.58) * (0.9 + 0.9 * v + veins) * core;
    c = mix(vec3(0.16, 0.11, 0.06), c, rim);
    gl_FragColor = vec4(c * uI, 1.0);
  }`;
const PANEL_VS = /* glsl */`varying vec2 vUv; varying vec3 vW;
  void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const OCULUS_FS = /* glsl */`
  uniform float uI; varying vec2 vUv;
  void main(){
    // looking up through the oculus: the eclipsed sun — black moon disc, corona, a dark-teal sky
    vec2 p = (vUv - 0.5) * 2.0;
    float r = length(p);
    float moon = 0.46;
    float a = atan(p.y, p.x);
    float streak = 0.6 + 0.4 * sin(a * 7.0 + 1.3) * sin(a * 3.0 - 0.4);
    float corona = exp(-(r - moon) * 7.0 / streak) * step(moon, r);
    vec3 sky = mix(vec3(0.02, 0.05, 0.06), vec3(0.06, 0.14, 0.16), r);
    vec3 c = sky + vec3(1.0, 0.94, 0.8) * corona * 2.4;
    c += vec3(1.0, 0.95, 0.85) * 5.0 * exp(-abs(r - moon) * 160.0);
    c *= step(r, 1.0);
    gl_FragColor = vec4(c * uI, 1.0);
  }`;

const BEAM_VS = /* glsl */`varying vec2 vUv; varying vec3 vW, vN;
  void main(){ vUv = uv; vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * vec3(0.0, 0.0, 1.0));
    gl_Position = projectionMatrix * viewMatrix * w; }`;
const BEAM_FS = /* glsl */`
  ${NOISE_GLSL}
  uniform float uI, uTime; varying vec2 vUv; varying vec3 vW, vN;
  void main(){
    // the light column under the oculus: soft cone with drifting dust
    float across = exp(-pow((vUv.x - 0.5) / 0.26, 2.0));
    float along = smoothstep(0.0, 0.3, vUv.y) * (0.45 + 0.55 * vUv.y);
    float dust = 0.75 + 0.5 * fbm(vec2(vW.x * 2.0 + vW.z, vW.y * 1.3 - uTime * 0.12));
    // a sheet seen edge-on (e.g. looking straight up the column) would read as a hard spoke: fade it
    float face = smoothstep(0.08, 0.45, abs(dot(vN, normalize(cameraPosition - vW))));
    gl_FragColor = vec4(vec3(1.0, 0.86, 0.6) * across * along * dust * face * 0.12 * uI, 1.0);
  }`;

/* ------------------------------------------------------------------------------------------------ */

function gridGeometry(sLen: number, tLen: number, ns: number, nt: number, t0 = 0): BufferGeometry {
  const st = new Float32Array((ns + 1) * (nt + 1) * 2);
  let k = 0;
  for (let j = 0; j <= nt; j++) for (let i = 0; i <= ns; i++) { st[k++] = (i / ns) * sLen; st[k++] = t0 + (j / nt) * tLen; }
  const idx: number[] = [];
  for (let j = 0; j < nt; j++) for (let i = 0; i < ns; i++) {
    const a = j * (ns + 1) + i, b = a + 1, c = a + ns + 1, d = c + 1;
    idx.push(a, c, b, b, c, d);
  }
  const g = new BufferGeometry();
  g.setAttribute('st', new BufferAttribute(st, 2));
  // three needs a position attribute for bounds; the shader builds the real one
  g.setAttribute('position', new BufferAttribute(new Float32Array((ns + 1) * (nt + 1) * 3), 3));
  g.setIndex(idx);
  return g;
}

export class Corridor implements Disposable {
  readonly scene = new Scene();
  /** Everything mirrored by the floor (chapter content is attached here during render). */
  readonly world = new Group();
  private readonly floor: Mesh;
  private readonly mirror: WebGLRenderTarget;
  private readonly clipUp = [new Plane(new Vector3(0, -1, 0), 0)];
  private readonly uniforms: Record<string, { value: unknown }>;
  private readonly panelMat: ShaderMaterial;
  private readonly oculusMat: ShaderMaterial;
  private readonly beamMat: ShaderMaterial;
  private readonly disposables: { dispose(): void }[] = [];

  constructor() {
    const panelL = Array.from({ length: MAX_PANELS }, () => new Vector4());
    const panelR = Array.from({ length: MAX_PANELS }, () => new Vector4());
    let li = 0, ri = 0;
    for (const [side, z] of PANELS) {
      if (side < 0) panelL[li++]!.set(z, 1, 0, 0);
      else panelR[ri++]!.set(z, 1, 0, 0);
    }
    this.uniforms = {
      uLight: { value: 1 }, uLines: { value: 1 }, uReach: { value: -200 }, uPanels: { value: 1 }, uOculus: { value: 0.6 },
      uTime: { value: 0 }, uFlip: { value: 1 },
      uPanelL: { value: panelL }, uPanelR: { value: panelR },
      uRot: { value: new Vector3(ROTUNDA.z, ROTUNDA.r, OCULUS_Y) },
    };
    const U = this.uniforms;

    /* corridor shell: s along the arched profile, t along the run (to just inside the rotunda wall) */
    const profileLen = 2 * CORRIDOR.spring + Math.PI * CORRIDOR.halfW;
    const runEnd = -(ROTUNDA.z + Math.sqrt(ROTUNDA.r ** 2 - CORRIDOR.halfW ** 2)) + 0.6;
    const corrGeo = gridGeometry(profileLen, runEnd + CORRIDOR.z0, 72, 220, -CORRIDOR.z0);
    const corrMat = new ShaderMaterial({
      uniforms: { ...U, uKind: { value: 0 } }, vertexShader: WALL_VS, fragmentShader: WALL_FS, side: DoubleSide,
    });
    const corr = new Mesh(corrGeo, corrMat);
    corr.frustumCulled = false;

    /* rotunda: cylinder wall + dome up to the oculus; s up the profile, t around (metres at radius r) */
    const domeLen = ROTUNDA.wallH + ROTUNDA.r * Math.acos(ROTUNDA.oculusR / ROTUNDA.r);
    const rotGeo = gridGeometry(domeLen, 2 * Math.PI * ROTUNDA.r, 64, 160);
    const rotMat = new ShaderMaterial({
      uniforms: { ...U, uKind: { value: 1 } }, vertexShader: WALL_VS, fragmentShader: WALL_FS, side: DoubleSide,
    });
    const rot = new Mesh(rotGeo, rotMat);
    rot.frustumCulled = false;

    /* floor */
    this.mirror = new WebGLRenderTarget(2, 2, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });
    const floorGeo = new PlaneGeometry(40, CORRIDOR.z0 - ROTUNDA.z + ROTUNDA.r + 6);
    const floorMat = new ShaderMaterial({
      uniforms: { ...U, tMirror: { value: this.mirror.texture }, uRes: { value: new Vector2(1, 1) } },
      vertexShader: FLOOR_VS, fragmentShader: FLOOR_FS, depthWrite: false,
    });
    this.floor = new Mesh(floorGeo, floorMat);
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.position.z = (CORRIDOR.z0 + ROTUNDA.z - ROTUNDA.r - 6) / 2;
    this.floor.renderOrder = -2;

    /* alabaster wall panels */
    this.panelMat = new ShaderMaterial({ uniforms: { uI: { value: 1 } }, vertexShader: PANEL_VS, fragmentShader: PANEL_FS });
    const panelGeo = new PlaneGeometry(PANEL.w, PANEL.h);
    for (const [side, z] of PANELS) {
      const m = new Mesh(panelGeo, this.panelMat);
      m.position.set(side * (CORRIDOR.halfW - 0.5), PANEL.y0 + PANEL.h / 2, z);
      m.rotation.y = -side * Math.PI / 2;
      this.world.add(m);
    }

    /* oculus sky disc + light column */
    this.oculusMat = new ShaderMaterial({ uniforms: { uI: { value: 1 } }, vertexShader: PANEL_VS, fragmentShader: OCULUS_FS });
    const ocGeo = new PlaneGeometry(ROTUNDA.oculusR * 2.4, ROTUNDA.oculusR * 2.4);
    const oc = new Mesh(ocGeo, this.oculusMat);
    oc.rotation.x = Math.PI / 2;
    oc.position.set(0, OCULUS_Y + 0.6, ROTUNDA.z);
    this.beamMat = new ShaderMaterial({
      uniforms: { uI: { value: 1 }, uTime: U['uTime']! }, vertexShader: BEAM_VS, fragmentShader: BEAM_FS,
      transparent: true, depthWrite: false, blending: 2 /* AdditiveBlending */, side: DoubleSide,
    });
    const beamGeo = new PlaneGeometry(3.4, OCULUS_Y);
    const beams: Mesh[] = [];
    for (let i = 0; i < 3; i++) {
      const b = new Mesh(beamGeo, this.beamMat);
      b.position.set(0, OCULUS_Y / 2, ROTUNDA.z);
      b.rotation.y = (i * Math.PI) / 3;
      beams.push(b);
    }

    this.world.add(corr, rot, oc, ...beams);
    this.scene.add(this.world, this.floor);
    this.disposables.push(corrGeo, corrMat, rotGeo, rotMat, floorGeo, floorMat, this.mirror, this.panelMat, panelGeo,
      this.oculusMat, ocGeo, this.beamMat, beamGeo);
  }

  /**
   * Obsidian material for chapter props (steles, plinths, the files table): same light model as the walls.
   * The material belongs to the calling chapter, which disposes it (the corridor outlives chapters).
   */
  stoneMaterial(): ShaderMaterial {
    const m = new ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */`varying vec3 vW, vN;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`${COMMON} varying vec3 vW, vN;
        void main(){
          vec3 Pu = vW * vec3(1.0, uFlip, 1.0);
          vec3 cam = cameraPosition * vec3(1.0, uFlip, 1.0);
          vec3 N = normalize(vN * vec3(1.0, uFlip, 1.0));
          // polished faces: broad, barely tilted knapped planes (no ripple rings at prop scale)
          vec2 q = abs(N.y) > 0.7 ? Pu.xz : (abs(N.x) > 0.7 ? Pu.zy : Pu.xy);
          vec4 ch = chips(q, 1.6, 1.0);
          vec3 T = normalize(cross(N, abs(N.y) > 0.9 ? vec3(1, 0, 0) : vec3(0, 1, 0)));
          vec3 B = cross(N, T);
          N = normalize(N - (ch.y * T + ch.z * B) * 0.18);
          vec3 V = normalize(cam - Pu);
          gl_FragColor = vec4(obsidian(Pu, N, V, 1.0), 1.0);
        }`,
    });
    return m;
  }

  /**
   * Satin metal for a model on show (files): the corridor's lights as broad reflections, a warm key from
   * the oculus above and a cool rim, so the silhouette reads against the black. Owned and disposed by the caller.
   */
  metalMaterial(tint: [number, number, number] = [0.86, 0.8, 0.7]): ShaderMaterial {
    const m = new ShaderMaterial({
      uniforms: { ...this.uniforms, uTint: { value: new Vector3(...tint) } },
      vertexShader: /* glsl */`varying vec3 vW, vN;
        void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal);
          gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`${COMMON} uniform vec3 uTint; varying vec3 vW, vN;
        void main(){
          vec3 Pu = vW * vec3(1.0, uFlip, 1.0);
          vec3 cam = cameraPosition * vec3(1.0, uFlip, 1.0);
          vec3 N = normalize(vN * vec3(1.0, uFlip, 1.0));
          vec3 V = normalize(cam - Pu);
          if (dot(N, V) < 0.0) N = -N;
          vec3 R = reflect(-V, N);
          float cosT = clamp(dot(N, V), 0.0, 1.0);
          vec3 F = uTint + (1.0 - uTint) * pow(1.0 - cosT, 5.0);
          // satin: average a few nearby reflection directions
          vec3 env = corridorEnv(Pu, R) * 0.4 + corridorEnv(Pu, normalize(R + vec3(0.12, 0.08, 0.0))) * 0.3
            + corridorEnv(Pu, normalize(R - vec3(0.08, 0.12, 0.1))) * 0.3;
          float key = max(dot(N, normalize(vec3(-0.25, 1.0, 0.35))), 0.0);
          float rim = pow(1.0 - cosT, 3.0);
          // metal has no diffuse: a faint key from the oculus shaft, the dome's glow as a broad fill
          vec3 c = F * env * 1.4 + uTint * (0.015 + 0.14 * key * (0.35 + uOculus)) * vec3(1.0, 0.9, 0.75)
            + F * vec3(1.0, 0.86, 0.62) * 0.06 * uOculus * smoothstep(-0.2, 0.9, R.y)
            + vec3(0.45, 0.6, 0.7) * rim * 0.1;
          gl_FragColor = vec4(c * uLight, 1.0);
        }`,
    });
    return m;
  }

  resize(vp: Viewport): void {
    const bw = Math.round(vp.width * vp.dpr), bh = Math.round(vp.height * vp.dpr);
    this.mirror.setSize(Math.max(1, Math.round(bw / 2)), Math.max(1, Math.round(bh / 2)));
    ((this.floor.material as ShaderMaterial).uniforms['uRes']!.value as Vector2).set(bw, bh);
  }

  /** Mirror pass (half-res, world flipped about the floor) then the main pass into `target`. */
  render(r: WebGLRenderer, camera: Camera, target: WebGLRenderTarget, content: Object3D | null, look: CorridorLook): void {
    const U = this.uniforms;
    U['uLight']!.value = look.light;
    U['uLines']!.value = look.lines;
    U['uReach']!.value = look.lineReach;
    U['uPanels']!.value = look.panels;
    U['uOculus']!.value = look.oculus;
    U['uTime']!.value = look.time;
    this.panelMat.uniforms['uI']!.value = 0.85 * look.panels * look.light;
    this.oculusMat.uniforms['uI']!.value = Math.max(look.oculus, 0.15) * look.light;
    this.beamMat.uniforms['uI']!.value = look.oculus * look.light;
    if (content) this.world.add(content);

    this.world.scale.y = -1;
    U['uFlip']!.value = -1;
    this.floor.visible = false;
    r.clippingPlanes = this.clipUp;
    r.setRenderTarget(this.mirror);
    r.clear();
    r.render(this.scene, camera);
    r.clippingPlanes = [];
    this.world.scale.y = 1;
    U['uFlip']!.value = 1;
    this.floor.visible = true;

    r.setRenderTarget(target);
    r.clear();
    r.render(this.scene, camera);
    if (content) this.world.remove(content);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}

/** The gallery every E4 chapter stands in (ref-counted). Call corridor.resize() from your resize(). */
export function useCorridor(ctx: ChapterContext): Corridor {
  const c = ctx.shared('g2-corridor', () => new Corridor());
  void ctx.assets.track(ctx.renderer.compileAsync(c.scene, new PerspectiveCamera()));
  return c;
}

/** House look of the gallery: dark, warm highlights bloom, film halation. */
export function corridorPost(post: PostParams): void {
  post.exposure = 1.25;
  post.knee = 0.66;
  post.bloomThreshold = 0.9;
  post.bloomStrength = 0.42;
  post.bloomRadius = 0.32;
  post.halation = 0.1;
  post.vignette = 0.34;
  post.grain = 0.04;
  post.saturation = 1.0;
  post.contrast = 1.04;
  post.lift = [0.002, 0.0018, 0.0016];
  post.gain = [1.02, 1.0, 0.97];
}

/** Corona-gold 1px border colour used on dark-field vitrines (displays.md: S form). */
export const CORONA = new Color('#fff1cf');
