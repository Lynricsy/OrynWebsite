import {
  BackSide, Color, Group, HalfFloatType, Matrix3, Matrix4, Mesh, MirroredRepeatWrapping, PlaneGeometry,
  PerspectiveCamera, Scene, ShaderMaterial, SphereGeometry, Texture, Vector2, Vector3, Vector4, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Assets } from '../../engine/assets';
import { NOISE_GLSL } from '../../engine/glsl';
import { DEG } from '../../engine/math';
import type { Disposable, Viewport } from '../../engine/types';

/**
 * E9 · 夜湖银河: the same salt flat after dark, flooded with a film of brine that mirrors the sky.
 * Sky (airglow, Milky Way plate + analytic stars, far ranges, named "topic" stars) is one GLSL
 * function evaluated three times: on the dome, on the brine (reflected, rippled) and on the polished
 * stele (reflected) — so every star is mirrored exactly. Objects (the assistant's stele and its lit
 * window) are mirrored through a half-res planar pass.
 *
 * Shared by assistant → mainline → inbox (→ t-ascent A side) via ctx.shared('g5-night').
 * Coordinates: metres, y up; the walk starts at the origin looking down -z.
 */
export const EYE = 1.7;
/** 助手之碑: small obsidian stele whose face is the assistant's computer. Front face at z + d/2. */
export const STELE = { x: 0, z: -140, w: 5.9, h: 7.6, d: 1.3 } as const;
/** The lit window = the computer screen (aspect of assistant-computer: 1023 × 415). */
export const SCREEN = { w: 5.2, h: 5.2 * (415 / 1023), y: 2.62 } as const;
/** Celestial pole (sky rotation axis): low in the north-west, left of the stele. */
export const POLE = new Vector3(-Math.sin(38 * DEG) * Math.cos(30 * DEG), Math.sin(30 * DEG), -Math.cos(38 * DEG) * Math.cos(30 * DEG)).normalize();
/** Where the last light of the sunset lingers (behind and right of the stele). */
const DUSK_DIR = new Vector3(0.55, 0, -1).normalize();

/** Galactic frame (celestial coordinates): centre low on the right, band arching up over the left. */
const GC = new Vector3(0.36, 0.05, -1).normalize();
const GX = new Vector3(-1, 0.42, -0.1);
GX.addScaledVector(GC, -GX.dot(GC)).normalize();
const GN = new Vector3().crossVectors(GC, GX).normalize();

export const MAX_TOPICS = 8;

const SKY_GLSL = /* glsl */`
  uniform sampler2D tMW;
  uniform mat3 uSkyRot;
  uniform vec3 uGC, uGX, uGN, uDuskDir;
  uniform float uDusk, uPix, uStars;
  uniform vec4 uTopic[${MAX_TOPICS}];
  uniform vec3 uTopicC[${MAX_TOPICS}];
  ${NOISE_GLSL}
  float h21(vec2 p){ p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
  vec2 h22(vec2 p){ float a = h21(p); return vec2(a, h21(p + a * 91.7 + 3.1)); }

  /* one star per cell of a cube-face grid; the star sits in the cell interior so no neighbours are needed */
  vec3 starLayer(vec3 q, float N, float prob, float bright, float seed, float pix){
    vec3 a = abs(q); vec2 uv; vec3 ax, bu, bv; float f;
    if (a.x >= a.y && a.x >= a.z){ f = q.x > 0.0 ? 0.0 : 1.0; ax = vec3(sign(q.x), 0.0, 0.0); bu = vec3(0.0, 1.0, 0.0); bv = vec3(0.0, 0.0, 1.0); uv = q.yz / a.x; }
    else if (a.y >= a.z){ f = q.y > 0.0 ? 2.0 : 3.0; ax = vec3(0.0, sign(q.y), 0.0); bu = vec3(1.0, 0.0, 0.0); bv = vec3(0.0, 0.0, 1.0); uv = q.xz / a.y; }
    else { f = q.z > 0.0 ? 4.0 : 5.0; ax = vec3(0.0, 0.0, sign(q.z)); bu = vec3(1.0, 0.0, 0.0); bv = vec3(0.0, 1.0, 0.0); uv = q.xy / a.z; }
    vec2 id = floor(uv * N);
    vec2 sid = id + vec2(f * 517.0 + seed, seed * 3.1 + f * 7.0);
    if (h21(sid) > prob) return vec3(0.0);
    vec2 c = (id + 0.22 + 0.56 * h22(sid + 7.7)) / N;
    vec3 sd = normalize(ax + bu * c.x + bv * c.y);
    float ang = length(q - sd);
    float m = h21(sid + 3.3);
    float flux = bright * (pow(m, 8.0) + 0.012);
    float r = pix * 0.95;
    vec3 tint = mix(vec3(0.70, 0.80, 1.0), vec3(1.0, 0.80, 0.60), h21(sid + 9.1));
    return mix(vec3(1.0), tint, 0.6) * flux * exp(-ang * ang / (r * r));
  }

  /* far ranges: two hazy silhouettes riding the horizon */
  float ridge(float az){
    float r1 = 0.22 + 1.05 * fbm(vec2(az * 3.2, 1.7)) * smoothstep(-0.3, 0.7, sin(az * 1.3 + 0.6));
    float r2 = 0.10 + 0.55 * fbm(vec2(az * 7.5 + 4.0, 6.1));
    return max(r1, r2) * ${DEG.toFixed(6)};
  }

  vec3 skyCol(vec3 d, float pix){
    float el = asin(clamp(d.y, -1.0, 1.0));
    float h = max(el, 0.0);
    float eld = degrees(h);
    float az = atan(d.x, -d.z);
    /* night sky: near-black blue zenith, airglow band ~6° up, a whisper of green at the horizon */
    vec3 col = mix(vec3(0.0052, 0.0068, 0.0118), vec3(0.0016, 0.0022, 0.0042), smoothstep(0.0, 1.1, h));
    col += vec3(0.008, 0.026, 0.018) * (exp(-pow((eld - 5.0) / 6.0, 2.0)) * 0.55 + exp(-eld / 2.2) * 0.45);
    col += vec3(0.012, 0.006, 0.004) * exp(-eld / 14.0) * 0.4;
    /* residual sunset (t-dust hands over at dusk) */
    float toward = max(dot(normalize(vec3(d.x, 0.0, d.z)), uDuskDir), 0.0);
    vec3 dusk = vec3(0.95, 0.36, 0.12) * exp(-eld / 3.0) * (0.25 + 0.75 * pow(toward, 3.0)) * 1.4
              + vec3(0.10, 0.16, 0.24) * exp(-eld / 30.0) * 0.5;
    col += dusk * uDusk;

    vec3 q = uSkyRot * d;
    /* Milky Way in galactic coordinates from the plate (blurred: dust and glow only; stars are analytic) */
    float gx = dot(q, uGC), gy = dot(q, uGX), gz = dot(q, uGN);
    float lon = atan(gy, gx), lat = asin(clamp(gz, -1.0, 1.0));
    vec2 muv = vec2(0.5 + lon / radians(150.0), 0.5 + lat / radians(50.0));
    float inside = smoothstep(0.0, 0.12, muv.y) * smoothstep(1.0, 0.88, muv.y) * smoothstep(1.85, 1.2, abs(muv.x - 0.5) * 2.0);
    vec3 mw = max(texture2D(tMW, muv, 0.3).rgb - 0.008, 0.0) * inside;
    float mwl = dot(mw, vec3(0.3, 0.55, 0.15));
    float ext = smoothstep(0.0, 9.0, eld);                       // extinction near the horizon
    mw = mix(vec3(dot(mw, vec3(0.33))), mw, 0.8);
    col += mw * 0.24 * uStars * mix(0.35, 1.0, ext);

    /* stars: three magnitudes; the faint layer crowds into the band */
    vec3 st = starLayer(q, 30.0, 0.32, 12.0, 1.0, pix)
            + starLayer(q, 90.0, 0.4, 1.4, 2.0, pix)
            + starLayer(q, 230.0, 0.05 + min(mwl * 4.0, 0.25), 0.45, 3.0, pix);
    col += st * uStars * mix(0.25, 1.0, ext) * (1.0 - 0.9 * uDusk);

    /* named topic stars (mainline / inbox): xyz = direction (celestial), w = brightness */
    for (int i = 0; i < ${MAX_TOPICS}; i++){
      vec4 t = uTopic[i];
      if (t.w <= 0.0) continue;
      float a = length(q - t.xyz);
      float r = pix * 1.15;
      col += uTopicC[i] * t.w * (exp(-a * a / (r * r)) * 14.0 + exp(-a / (pix * 5.0)) * 0.35 * t.w) * (1.0 - 0.9 * uDusk);
    }

    /* far ranges (silhouette, faintly lit by airglow from behind) */
    float rg = ridge(az);
    col = mix(col, vec3(0.0016, 0.0024, 0.0030) + vec3(0.002, 0.005, 0.003) * smoothstep(rg - 0.006, rg, h), step(h, rg));
    return col;
  }`;

const VS_WORLD = /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const VS_WORLD_N = /* glsl */`varying vec3 vW; varying vec3 vN; varying vec2 vUv;
  void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); vUv = uv; gl_Position = projectionMatrix * viewMatrix * w; }`;

const DOME_FS = /* glsl */`
  ${SKY_GLSL}
  varying vec3 vW;
  void main(){
    vec3 d = normalize(vW - cameraPosition);
    gl_FragColor = vec4(skyCol(d, uPix), 1.0);
  }`;

const GROUND_FS = /* glsl */`
  ${SKY_GLSL}
  uniform sampler2D tMirror; uniform vec2 uRes; uniform float uTime, uWin; uniform vec3 uWinPos, uWinC;
  varying vec3 vW;
  /* polygonal salt crust: F2 - F1 of a jittered lattice */
  vec2 vor(vec2 x){
    vec2 n = floor(x), f = fract(x);
    float d1 = 8.0, d2 = 8.0;
    for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++){
      vec2 g = vec2(float(i), float(j));
      vec2 o = 0.5 + 0.42 * (h22(n + g) - 0.5) * 2.0;
      float d = length(g + o - f);
      if (d < d1){ d2 = d1; d1 = d; } else if (d < d2) d2 = d;
    }
    return vec2(d1, d2);
  }
  void main(){
    vec3 V = vW - cameraPosition; float dist = length(V); vec3 vd = V / dist;
    vec2 xz = vW.xz;
    float detail = 1.0 - smoothstep(25.0, 220.0, dist);
    /* crust ridges (white, matte, slightly proud of the brine) */
    vec2 cv = vor(xz / 2.6 + vec2(fbm(xz * 0.05) * 1.2, 0.0));
    float e = cv.y - cv.x;
    float aa = fwidth(xz.x / 2.6) + fwidth(xz.y / 2.6);
    float wobble = 0.03 + 0.05 * noise(xz * 0.9);
    float ridge = (1.0 - smoothstep(wobble, wobble + 0.03 + aa * 1.5, e)) * detail * (0.55 + 0.45 * noise(xz * 0.31));
    /* brine ripples: tiny normal perturbation, fades with distance */
    vec2 rp = vec2(noise(xz * 0.9 + vec2(uTime * 0.11, 0.0)), noise(xz * 0.9 + vec2(7.3, -uTime * 0.09))) - 0.5;
    vec2 rp2 = vec2(noise(xz * 3.7 + 2.0), noise(xz * 3.7 + 9.0)) - 0.5;
    vec2 pert = (rp * 0.010 + rp2 * 0.004) * (0.25 + 0.75 * detail);
    vec3 n = normalize(vec3(pert.x, 1.0, pert.y));
    vec3 r = reflect(vd, n);
    r.y = abs(r.y);
    vec3 sky = skyCol(normalize(r), uPix);
    /* objects (stele, lit window) in the brine: broken by the ripples, smeared vertically, fading with
       distance from the stele's foot -- never a hard mirrored slab */
    float fromBase = max(vW.z - ${(STELE.z + STELE.d / 2).toFixed(3)}, 0.0);
    float rows = noise(vec2(xz.x * 0.7, xz.y * 5.0 + uTime * 0.35)) - 0.5;   // ripple bands across the gaze
    vec2 suv = gl_FragCoord.xy / uRes + pert * vec2(0.5, 1.1) + vec2(rows * (0.012 + 0.002 * fromBase), 0.0);
    float smear = 0.004 + 0.0012 * fromBase;
    vec4 obj = vec4(0.0);
    for (int i = -2; i <= 2; i++) obj += texture2D(tMirror, suv + vec2(0.0, float(i) * smear));
    obj *= 0.2;
    float shards = mix(0.35, 1.0, smoothstep(0.3, 0.62, noise(vec2(xz.x * 1.6, xz.y * 7.0 - uTime * 0.2))));
    float keep = exp(-fromBase / 5.0) * shards;
    vec3 refl = mix(sky, obj.rgb, clamp(obj.a, 0.0, 1.0) * keep);
    float cosT = clamp(-vd.y, 0.0, 1.0);
    float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
    vec3 col = refl * mix(0.72, 1.0, F);
    /* salt ridges: starlight + airglow ambient, warm spill from the lit window */
    vec3 wl = uWinPos - vW;
    float wd = length(wl);
    vec3 spill = uWinC * uWin * 3.0 / (1.0 + wd * wd * 0.35) * max(dot(normalize(wl), vec3(0.0, 0.25, 0.97)), 0.0);
    vec3 salt = vec3(0.012, 0.014, 0.018) + spill * 0.35;
    col = mix(col, salt, ridge * 0.9);
    col += spill * 0.05 * (1.0 - ridge);
    gl_FragColor = vec4(col, 1.0);
  }`;

const STELE_FS = /* glsl */`
  ${SKY_GLSL}
  uniform float uWin, uCool; uniform vec3 uWinC;
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec3 V = normalize(vW - cameraPosition);
    vec3 N = normalize(vN);
    /* polished obsidian with faint conchoidal ripples bending the reflection */
    float sh = sin(length(vec2(vW.x * 1.3, vW.y * 0.35 + fbm(vW.xy * 0.4) * 2.5)) * 7.0);
    N = normalize(N + vec3(sh * 0.012, fbm(vW.xy * 1.7) * 0.02 - 0.01, 0.0) * step(0.5, abs(N.z)));
    vec3 r = reflect(V, N);
    vec3 env = r.y >= 0.0 ? skyCol(r, uPix) : skyCol(vec3(r.x, -r.y, r.z), uPix) * 0.8;
    float F = 0.045 + 0.955 * pow(1.0 - abs(dot(V, N)), 5.0);
    vec3 col = vec3(0.0018, 0.0021, 0.0027) + env * F;
    /* soft sheen: the airglow band smeared across the polish */
    col += vec3(0.004, 0.009, 0.007) * (0.35 + 0.65 * smoothstep(0.0, 6.0, vW.y)) * (0.6 + 0.4 * sh);
    /* the screen lights the stone around it (front face only) */
    vec2 d = max(abs(vW.xy - vec2(${STELE.x.toFixed(2)}, ${SCREEN.y.toFixed(3)})) - vec2(${(SCREEN.w / 2).toFixed(3)}, ${(SCREEN.h / 2).toFixed(3)}), 0.0);
    float g = exp(-length(d) * 2.2) * step(0.5, N.z);
    col += mix(uWinC * uWin * 0.08, vec3(0.009, 0.013, 0.018), uCool) * g;
    gl_FragColor = vec4(col, 1.0);
  }`;

const WINDOW_FS = /* glsl */`
  uniform float uWin, uCool; uniform vec3 uWinC; varying vec2 vUv;
  void main(){
    vec2 p = vUv - 0.5;
    float frame = smoothstep(0.5, 0.485, abs(p.x)) * smoothstep(0.5, 0.465, abs(p.y));
    vec3 warm = uWinC * (0.85 + 0.3 * vUv.y) * (0.9 + 0.1 * smoothstep(0.3, 0.0, length(p)));
    vec3 cool = vec3(0.022, 0.027, 0.034);
    vec3 col = mix(warm * uWin, cool * (0.25 + 0.75 * uWin), uCool) * frame;
    gl_FragColor = vec4(col, 1.0);
  }`;

function skyUniforms(tMW: Texture) {
  return {
    tMW: { value: tMW }, uSkyRot: { value: new Matrix3() },
    uGC: { value: GC }, uGX: { value: GX }, uGN: { value: GN }, uDuskDir: { value: DUSK_DIR },
    uDusk: { value: 0 }, uPix: { value: 0.0006 }, uStars: { value: 1 },
    uTopic: { value: Array.from({ length: MAX_TOPICS }, () => new Vector4()) },
    uTopicC: { value: Array.from({ length: MAX_TOPICS }, () => new Color()) },
  };
}

export interface NightLook {
  /** Residual sunset 0..1 (assistant enter). */
  dusk?: number;
  /** Star/Milky Way gain (fades in after dusk). */
  stars?: number;
  /** Sky rotation about the pole (radians). */
  skyAngle?: number;
  /** Window glow (warm) and how far it has turned into the cool screen (vitrine on top). */
  win?: number;
  cool?: number;
  /** Topic stars: [celestial dir, brightness, colour]. */
  topics?: ReadonlyArray<{ dir: Vector3; b: number; c: Color }>;
}

export class NightLake implements Disposable {
  readonly scene = new Scene();
  readonly world = new Group();
  readonly ready: Promise<unknown>;
  private readonly assets: Assets;
  private readonly sky: ReturnType<typeof skyUniforms>;
  private readonly mirror = new WebGLRenderTarget(16, 16, { type: HalfFloatType });
  private readonly ground: Mesh;
  private readonly dome: Mesh;
  private readonly winU = { uWin: { value: 1 }, uCool: { value: 0 }, uWinC: { value: new Color(1.0, 0.56, 0.22).multiplyScalar(1.5) } };
  private readonly time = { value: 0 };
  private readonly disposables: { dispose(): void }[] = [];
  private readonly rot = new Matrix4();
  private readonly prevClear = new Color();
  private readonly res = new Vector2(1, 1);

  constructor(renderer: WebGLRenderer) {
    void renderer;
    this.assets = new Assets(renderer);
    const tMW = this.assets.texture('/env/g5-night/milkyway.jpg', { set: { wrapS: MirroredRepeatWrapping } });
    this.ready = this.assets.ready();
    this.sky = skyUniforms(tMW);
    this.scene.add(this.world);

    const domeMat = new ShaderMaterial({ uniforms: this.sky, vertexShader: VS_WORLD, fragmentShader: DOME_FS, side: BackSide, depthWrite: false });
    this.dome = new Mesh(new SphereGeometry(30000, 48, 24), domeMat);
    this.dome.frustumCulled = false;
    this.dome.renderOrder = -1;
    this.scene.add(this.dome);

    const groundU = {
      ...this.sky,
      tMirror: { value: this.mirror.texture }, uRes: { value: this.res }, uTime: this.time,
      uWin: this.winU.uWin, uWinC: this.winU.uWinC,
      uWinPos: { value: new Vector3(STELE.x, SCREEN.y, STELE.z + STELE.d / 2 + 0.6) },
    };
    const groundMat = new ShaderMaterial({ uniforms: groundU, vertexShader: VS_WORLD, fragmentShader: GROUND_FS });
    this.ground = new Mesh(new PlaneGeometry(60000, 60000), groundMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.scene.add(this.ground);

    /* the stele and its window */
    const steleMat = new ShaderMaterial({ uniforms: { ...this.sky, ...this.winU }, vertexShader: VS_WORLD_N, fragmentShader: STELE_FS });
    const steleGeo = new RoundedBoxGeometry(STELE.w, STELE.h, STELE.d, 3, 0.06);
    steleGeo.translate(0, STELE.h / 2, 0);
    const stele = new Mesh(steleGeo, steleMat);
    stele.position.set(STELE.x, 0, STELE.z);
    const winMat = new ShaderMaterial({ uniforms: this.winU, vertexShader: VS_WORLD_N, fragmentShader: WINDOW_FS, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
    const win = new Mesh(new PlaneGeometry(SCREEN.w * 1.03, SCREEN.h * 1.06), winMat);
    win.position.set(STELE.x, SCREEN.y, STELE.z + STELE.d / 2 + 0.02);
    this.world.add(stele, win);

    this.disposables.push(this.dome.geometry, domeMat, this.ground.geometry, groundMat, steleGeo, steleMat, win.geometry, winMat, this.mirror);
  }

  /** World position of the screen centre (vitrine anchor). */
  screenCenter(out: Vector3): Vector3 {
    return out.set(STELE.x, SCREEN.y, STELE.z + STELE.d / 2 + 0.08);
  }

  /** Sky rotation for a given angle: celestial → world (for placing DOM labels on topic stars). */
  skyToWorld(angle: number, dir: Vector3, out: Vector3): Vector3 {
    this.rot.makeRotationAxis(POLE, angle);
    return out.copy(dir).applyMatrix4(this.rot);
  }

  resize(vp: Viewport): void {
    const bw = Math.round(vp.width * vp.dpr), bh = Math.round(vp.height * vp.dpr);
    this.mirror.setSize(Math.max(1, bw >> 1), Math.max(1, bh >> 1));
    this.res.set(bw, bh);
  }

  private apply(look: NightLook, cam: PerspectiveCamera, time: number, bufferH: number): void {
    const s = this.sky;
    s.uDusk.value = look.dusk ?? 0;
    s.uStars.value = look.stars ?? 1;
    // world dir → celestial: rotate by -angle about the pole
    this.rot.makeRotationAxis(POLE, -(look.skyAngle ?? 0));
    s.uSkyRot.value.setFromMatrix4(this.rot);
    s.uPix.value = (cam.fov * DEG) / Math.max(1, bufferH);
    const tv = s.uTopic.value;
    const tc = s.uTopicC.value;
    const topics = look.topics ?? [];
    for (let i = 0; i < MAX_TOPICS; i++) {
      const t = topics[i];
      if (t) { tv[i]!.set(t.dir.x, t.dir.y, t.dir.z, t.b); tc[i]!.copy(t.c); } else tv[i]!.w = 0;
    }
    this.winU.uWin.value = look.win ?? 1;
    this.winU.uCool.value = look.cool ?? 0;
    this.time.value = time;
  }

  /** Mirror pass (objects only; the sky is reflected analytically by the brine shader), then main pass. */
  render(r: WebGLRenderer, camera: PerspectiveCamera, target: WebGLRenderTarget, look: NightLook, time: number): void {
    this.apply(look, camera, time, this.res.y);
    r.getClearColor(this.prevClear);
    const prevAlpha = r.getClearAlpha();
    this.world.scale.y = -1;
    this.dome.visible = false;
    this.ground.visible = false;
    r.setClearColor(0x000000, 0);
    r.setRenderTarget(this.mirror);
    r.clear();
    r.render(this.scene, camera);
    this.world.scale.y = 1;
    this.dome.visible = true;
    this.ground.visible = true;
    r.setClearColor(this.prevClear, prevAlpha);
    r.setRenderTarget(target);
    r.clear();
    r.render(this.scene, camera);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.assets.dispose();
  }
}
