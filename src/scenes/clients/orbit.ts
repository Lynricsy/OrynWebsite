import {
  AdditiveBlending, BackSide, Mesh, PerspectiveCamera, Scene, ShaderMaterial, SphereGeometry, Vector3, type WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { DEG } from '../../engine/math';
import type { Disposable } from '../../engine/types';

/**
 * E10 · 轨道: Earth from a few hundred to a couple of thousand km up. Everything is analytic on spheres
 * (no textures): continents and cloud decks from 3D noise, sodium city lights on the night side (the
 * "devices"), a thin blue limb, the Moon's umbra crossing the day side, and a sky with the Sun, which
 * the Moon can cover (corona) for t-syzygy.
 *
 * Units: Earth radius = 1, Earth at the origin. Depth testing is off; draw order is explicit
 * (sky → moon → earth → atmosphere) and back faces are culled, which is all three spheres need.
 */
export const SUN_DIR = new Vector3(0.9, -0.05, -0.2).normalize();
/** Angular radius of the Sun; the Moon sits at MOON_DIST so a camera near Earth on the axis sees a total eclipse. */
export const SUN_ANG = 0.00465;
export const MOON_R = 0.2727;
export const MOON_DIST = 58.4;
/** Umbra core radius on the ground (artistic: the visible dark smudge), in Earth radii. */
const UMBRA_R = 0.05;

const NOISE3 = /* glsl */`
  float h3(vec3 p){ p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
  float n3(vec3 x){
    vec3 i = floor(x), f = fract(x); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(h3(i), h3(i + vec3(1, 0, 0)), f.x), mix(h3(i + vec3(0, 1, 0)), h3(i + vec3(1, 1, 0)), f.x), f.y),
               mix(mix(h3(i + vec3(0, 0, 1)), h3(i + vec3(1, 0, 1)), f.x), mix(h3(i + vec3(0, 1, 1)), h3(i + vec3(1, 1, 1)), f.x), f.y), f.z);
  }
  float fbm3(vec3 p, int oct){
    float a = 0.5, s = 0.0;
    for (int i = 0; i < 7; i++){ if (i >= oct) break; s += a * n3(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; }
    return s;
  }`;

const VS = /* glsl */`varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;

const EARTH_FS = /* glsl */`
  uniform vec3 uL, uUmbra; uniform float uTime, uUmbraOn;
  varying vec3 vW;
  ${NOISE3}
  void main(){
    vec3 p = normalize(vW);
    vec3 N = p;
    vec3 V = normalize(cameraPosition - vW);
    float ndl = dot(N, uL);
    float fw = length(fwidth(p));

    /* continents */
    vec3 q = p * 1.55;
    float c = fbm3(q + 0.7 * vec3(fbm3(q * 2.1 + 3.1, 3)), 6);
    float land = smoothstep(0.505, 0.525, c);
    float relief = fbm3(p * 24.0, 4);
    vec3 ocean = vec3(0.003, 0.012, 0.028) * (0.8 + 0.4 * n3(p * 6.0));
    vec3 ground = mix(vec3(0.050, 0.042, 0.030), vec3(0.026, 0.036, 0.018), smoothstep(0.35, 0.7, relief));
    ground = mix(ground, vec3(0.085, 0.070, 0.052), smoothstep(0.62, 0.8, fbm3(p * 5.0 + 11.0, 3)));
    vec3 alb = mix(ocean, ground, land);

    /* cloud decks: domain-warped fbm, cumulus texture where the deck thins */
    vec3 cq = p * 3.0;
    vec3 w = vec3(fbm3(cq + 1.7, 3), fbm3(cq + 9.2, 3), fbm3(cq + 4.4, 3));
    float cl = fbm3(cq * 1.7 + w * 2.0 + vec3(uTime * 0.0006, 0.0, 0.0), 6);
    float puff = n3(p * 95.0) * 0.55 + n3(p * 260.0) * 0.45;
    float cov = smoothstep(0.44, 0.68, cl + (puff - 0.5) * 0.16);
    float thick = smoothstep(0.55, 0.85, cl);

    /* the Moon's shadow: dark core, wide penumbra */
    float du = length(p - uUmbra);
    float sh = max(0.03, 1.0 - uUmbraOn * (0.86 * exp(-pow(du / ${UMBRA_R.toFixed(3)}, 1.7)) + 0.3 * exp(-pow(du / ${(UMBRA_R * 4).toFixed(3)}, 1.2))));
    vec3 shTint = mix(vec3(1.0), vec3(1.0, 0.86, 0.7), uUmbraOn * exp(-pow(du / ${(UMBRA_R * 2.2).toFixed(3)}, 2.0)));

    /* light: sun + warm twilight band at the terminator */
    float lit = max(ndl, 0.0);
    float tw = exp(-pow((ndl - 0.02) / 0.09, 2.0));
    vec3 light = (vec3(1.0, 0.96, 0.9) * 3.2 * lit + vec3(1.0, 0.42, 0.16) * tw * 0.5) * sh * shTint;
    vec3 surf = alb * light;
    vec3 H = normalize(uL + V);
    surf += vec3(1.0, 0.88, 0.7) * pow(max(dot(N, H), 0.0), 140.0) * (1.0 - land) * 6.0 * sh * step(0.0, ndl);
    /* clouds: self-shadowed by thickness, lit tops toward the sun */
    float top = fbm3(cq * 1.7 + w * 2.0 + uL * 0.08, 3);
    float shade = mix(0.55, 1.0, clamp((top - cl) * 6.0 + 0.6, 0.0, 1.0));
    vec3 cloudC = vec3(0.95, 0.95, 0.97) * light * shade * mix(0.8, 1.0, puff) + vec3(0.006, 0.009, 0.014) * cov;
    vec3 col = mix(surf, cloudC, cov * mix(0.75, 1.0, thick));

    /* night lights = devices: clustered sodium points on land, dimmed under cloud */
    float night = smoothstep(0.06, -0.14, ndl);
    float cluster = smoothstep(0.5, 0.72, fbm3(p * 8.0 + 2.0, 4)) * land;
    vec3 g = p * 420.0;
    vec3 id = floor(g);
    vec3 o = vec3(h3(id + 3.1), h3(id + 7.7), h3(id + 1.3)) * 0.6 + 0.2;
    float d = length(fract(g) - o) / 420.0;
    float r = max(0.0008, fw * 0.8);
    float pts = exp(-d * d / (r * r)) * (0.0008 * 0.0008) / (r * r) * step(0.55, h3(id + 9.9));
    float glow = cluster * (0.08 + 0.92 * smoothstep(0.7, 0.95, fbm3(p * 30.0, 2)));
    col += vec3(1.0, 0.6, 0.24) * (pts * 4.0 + glow * 0.05) * cluster * night * (1.0 - cov * 0.8) * 1.4;

    /* aerial haze toward the limb */
    float mu = max(dot(N, V), 0.0);
    float haze = pow(1.0 - mu, 3.5);
    col = mix(col, vec3(0.20, 0.42, 0.85) * (0.15 + 1.1 * smoothstep(-0.15, 0.4, ndl)) * sh, haze * 0.55);
    gl_FragColor = vec4(col, 1.0);
  }`;

const ATMO_FS = /* glsl */`
  uniform vec3 uL;
  varying vec3 vW;
  void main(){
    vec3 ro = cameraPosition;
    vec3 rd = normalize(vW - ro);
    float tca = -dot(ro, rd);
    vec3 pc = ro + rd * max(tca, 0.0);
    float b = length(pc);
    bool hits = b < 1.0 && tca > 0.0;
    float sun = smoothstep(-0.25, 0.35, dot(normalize(pc), uL));
    float dusk = exp(-pow(dot(normalize(pc), uL) / 0.18, 2.0));
    vec3 blue = vec3(0.30, 0.62, 1.25);
    vec3 col = vec3(0.0);
    if (!hits) {
      float h = max(b - 1.0, 0.0);
      float line = exp(-h / 0.0045) * 1.6 + exp(-h / 0.018) * 0.32 + exp(-h / 0.06) * 0.05;
      col = (blue * sun + vec3(1.2, 0.45, 0.18) * dusk * 0.6) * line;
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

const SKY_FS = /* glsl */`
  uniform vec3 uL, uMoonDir; uniform float uMoonAng, uPix, uTime, uCorona;
  varying vec3 vW;
  ${NOISE3}
  float h21(vec2 p){ p = fract(p * vec2(233.34, 851.73)); p += dot(p, p + 23.45); return fract(p.x * p.y); }
  vec3 stars(vec3 q, float N, float prob, float bright){
    vec3 a = abs(q); vec2 uv; vec3 ax, bu, bv; float f;
    if (a.x >= a.y && a.x >= a.z){ f = q.x > 0.0 ? 0.0 : 1.0; ax = vec3(sign(q.x), 0, 0); bu = vec3(0, 1, 0); bv = vec3(0, 0, 1); uv = q.yz / a.x; }
    else if (a.y >= a.z){ f = q.y > 0.0 ? 2.0 : 3.0; ax = vec3(0, sign(q.y), 0); bu = vec3(1, 0, 0); bv = vec3(0, 0, 1); uv = q.xz / a.y; }
    else { f = q.z > 0.0 ? 4.0 : 5.0; ax = vec3(0, 0, sign(q.z)); bu = vec3(1, 0, 0); bv = vec3(0, 1, 0); uv = q.xy / a.z; }
    vec2 id = floor(uv * N) + vec2(f * 517.0, f * 7.0);
    if (h21(id) > prob) return vec3(0.0);
    vec2 c = (floor(uv * N) + 0.25 + 0.5 * vec2(h21(id + 3.7), h21(id + 8.1))) / N;
    float ang = length(q - normalize(ax + bu * c.x + bv * c.y));
    float r = uPix;
    return mix(vec3(0.8, 0.86, 1.0), vec3(1.0, 0.86, 0.7), h21(id + 5.0)) * bright * (pow(h21(id + 1.1), 9.0) + 0.02) * exp(-ang * ang / (r * r));
  }
  void main(){
    vec3 d = normalize(vW - cameraPosition);
    vec3 col = stars(d, 44.0, 0.12, 2.5);
    float cs = dot(d, uL);
    float a = acos(clamp(cs, -1.0, 1.0));
    float rs = ${SUN_ANG.toFixed(5)};
    float sep = acos(clamp(dot(uMoonDir, uL), -1.0, 1.0));
    float occl = clamp((uMoonAng + rs - sep) / (2.0 * rs), 0.0, 1.0);
    float open = 1.0 - smoothstep(0.85, 1.0, occl);
    col *= mix(1.0, 0.15, open * smoothstep(0.6, 0.0, a));
    /* the sun: disc + glare (the moon mesh covers the disc; glare collapses as it does) */
    col += vec3(1.0, 0.95, 0.86) * 80.0 * (1.0 - smoothstep(rs * 0.97, rs, a));
    col += vec3(1.0, 0.92, 0.80) * (0.9 * exp(-a / 0.012) + 0.18 * exp(-a / 0.09)) * open;
    /* corona while the moon covers the sun */
    if (a < 0.08) {
      vec3 up = abs(uL.y) < 0.9 ? vec3(0, 1, 0) : vec3(1, 0, 0);
      vec3 rx = normalize(cross(uL, up)), ry = cross(rx, uL);
      float ang = atan(dot(d, ry), dot(d, rx));
      float rr = max(a, rs * 0.98);
      float lr = log(rr / rs);
      float lobes = pow(0.5 + 0.5 * cos(2.0 * (ang - 0.4)), 3.0) * 0.8 + pow(0.5 + 0.5 * cos(3.0 * ang + 1.2), 6.0) * 0.5;
      float st = n3(vec3(ang * 5.0, lr * 1.2, 0.5));
      float fil = pow(n3(vec3(ang * 24.0, lr * 0.4, 2.0)), 3.0);
      float reach = mix(rs * 2.2, rs * 7.0, lobes);
      float cor = pow(rs / rr, 2.6) * smoothstep(reach, reach * 0.3, a) * (0.4 + 1.2 * st * st + 1.5 * fil) * (0.6 + lobes) + pow(rs / rr, 8.0) * 1.8;
      float prom = pow(n3(vec3(ang * 9.0, 1.7, 0.0)), 5.0) * 5.0 * smoothstep(rs * 1.12, rs, a) * step(rs, a);
      col += (vec3(1.0, 0.95, 0.86) * cor * 1.1 + vec3(1.6, 0.34, 0.2) * prom) * uCorona * smoothstep(0.9, 1.0, occl);
    }
    gl_FragColor = vec4(col, 1.0);
  }`;

const MOON_FS = /* glsl */`
  uniform vec3 uL, uC;
  varying vec3 vW;
  ${NOISE3}
  void main(){
    vec3 N = normalize(vW - uC);
    float mare = smoothstep(0.45, 0.6, fbm3(N * 2.2, 4));
    float crat = fbm3(N * 14.0, 4);
    vec3 alb = vec3(0.16, 0.155, 0.15) * mix(1.0, 0.62, mare) * (0.8 + 0.4 * crat);
    vec3 col = alb * (max(dot(N, uL), 0.0) * 3.0 + 0.0025);
    gl_FragColor = vec4(col, 1.0);
  }`;

export interface OrbitLook {
  /** Umbra centre on the ground (unit vector); the Moon sits up-sun of it. */
  umbra: Vector3;
  /** 0..1: how much shadow/corona is shown. */
  umbraOn: number;
  corona: number;
  time: number;
}

export class Orbit implements Disposable {
  readonly scene = new Scene();
  readonly ready = Promise.resolve();
  readonly moonPos = new Vector3();
  private readonly earthU = { uL: { value: SUN_DIR }, uUmbra: { value: new Vector3(0, 1, 0) }, uTime: { value: 0 }, uUmbraOn: { value: 1 } };
  private readonly skyU = {
    uL: { value: SUN_DIR }, uMoonDir: { value: new Vector3(1, 0, 0) }, uMoonAng: { value: 0.0047 }, uPix: { value: 0.001 },
    uTime: { value: 0 }, uCorona: { value: 1 },
  };
  private readonly moonU = { uL: { value: SUN_DIR }, uC: { value: this.moonPos } };
  private readonly sky: Mesh;
  private readonly moon: Mesh;
  private readonly disposables: { dispose(): void }[] = [];
  private readonly tmp = new Vector3();

  constructor() {
    const skyMat = new ShaderMaterial({ uniforms: this.skyU, vertexShader: VS, fragmentShader: SKY_FS, side: BackSide, depthTest: false, depthWrite: false });
    this.sky = new Mesh(new SphereGeometry(300, 48, 24), skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = 0;
    const moonMat = new ShaderMaterial({ uniforms: this.moonU, vertexShader: VS, fragmentShader: MOON_FS, depthTest: false, depthWrite: false });
    this.moon = new Mesh(new SphereGeometry(MOON_R, 64, 32), moonMat);
    this.moon.renderOrder = 1;
    this.moon.frustumCulled = false;
    const earthMat = new ShaderMaterial({ uniforms: this.earthU, vertexShader: VS, fragmentShader: EARTH_FS, depthTest: false, depthWrite: false });
    const earth = new Mesh(new SphereGeometry(1, 320, 200), earthMat);
    earth.renderOrder = 2;
    earth.frustumCulled = false;
    const atmoMat = new ShaderMaterial({
      uniforms: { uL: { value: SUN_DIR } }, vertexShader: VS, fragmentShader: ATMO_FS, side: BackSide,
      depthTest: false, depthWrite: false, transparent: true, blending: AdditiveBlending,
    });
    const atmo = new Mesh(new SphereGeometry(1.08, 160, 100), atmoMat);
    atmo.renderOrder = 3;
    atmo.frustumCulled = false;
    this.scene.add(this.sky, this.moon, earth, atmo);
    this.disposables.push(this.sky.geometry, skyMat, this.moon.geometry, moonMat, earth.geometry, earthMat, atmo.geometry, atmoMat);
  }

  /** Point on the ground straight under `dir` (unit), at altitude `alt` (Earth radii). */
  static above(dir: Vector3, alt: number, out: Vector3): Vector3 {
    return out.copy(dir).normalize().multiplyScalar(1 + alt);
  }

  render(r: WebGLRenderer, camera: PerspectiveCamera, target: WebGLRenderTarget, look: OrbitLook, bufferH: number): void {
    this.earthU.uUmbra.value.copy(look.umbra).normalize();
    this.earthU.uUmbraOn.value = look.umbraOn;
    this.earthU.uTime.value = look.time;
    // the Moon sits up-sun of the umbra centre
    this.moonPos.copy(this.earthU.uUmbra.value).addScaledVector(SUN_DIR, MOON_DIST);
    this.moon.position.copy(this.moonPos);
    this.sky.position.copy(camera.position);
    const md = this.tmp.copy(this.moonPos).sub(camera.position);
    const dist = md.length();
    this.skyU.uMoonDir.value.copy(md).divideScalar(dist);
    this.skyU.uMoonAng.value = Math.asin(Math.min(1, MOON_R / dist));
    this.skyU.uPix.value = (camera.fov * DEG) / Math.max(1, bufferH);
    this.skyU.uTime.value = look.time;
    this.skyU.uCorona.value = look.corona;
    r.setRenderTarget(target);
    r.clear();
    r.render(this.scene, camera);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
  }
}
