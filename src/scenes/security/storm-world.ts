import {
  AdditiveBlending, BackSide, BoxGeometry, Color, DoubleSide, Group, HalfFloatType, InstancedBufferAttribute,
  InstancedBufferGeometry, Mesh, Plane, PlaneGeometry, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, Vector2,
  Vector3, WebGLRenderTarget, type BufferGeometry, type Camera, type Texture, type WebGLRenderer,
} from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { Assets } from '../../engine/assets';
import { NOISE_GLSL } from '../../engine/glsl';
import type { Disposable, Viewport } from '../../engine/types';
import { rng } from '../orb/crystal-world';

/**
 * E8 盐暴雅丹 · a dust storm over the yardangs at the end of the eclipse day. Pale sun disk in rust
 * haze, wind-cut yardang ridges, the obsidian slab (control plane) with a warm seam, salt dust streaming
 * along +x. The same dust particles freeze and recede into stars at nightfall (t-dust); the crust turns
 * to brine and mirrors them (half-res pass, only while wet).
 *
 * Coordinates: metres, y up, slab centred on the origin, broad faces facing ±x, wind blowing +x.
 */
export const SLAB = { w: 1.3, h: 15, d: 5.6 } as const;
export const HOLE = new Vector3(-11, 0, 15);
const DUST_N = 2600;

export interface StormState {
  time: number;
  /** wind 1 = full storm; freeze 0..1 settles the dust into its frozen configuration. */
  freeze: number;
  /** 0..1: dust recedes to infinity as stars. */
  star: number;
  /** 0..1 sky → night. */
  night: number;
  /** brine film on the crust (mirror). */
  wet: number;
  /** sun elevation in radians. */
  sunEl: number;
  /** 0..1 breach: particles burst out of the hole as crystal shards (0 = burst, 1 = storm). */
  burst: number;
  /** 0..1 in the lee of the slab: the haze thins. */
  calm: number;
  /** seam glow multiplier. */
  seam: number;
}

const VS_WORLD = /* glsl */`varying vec3 vW; varying vec3 vN; void main(){ vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; vN = normalize(mat3(modelMatrix) * normal); gl_Position = projectionMatrix * viewMatrix * w; }`;

const ATMO_GLSL = /* glsl */`
  uniform vec3 uSun, uDustC, uSkyTop, uSkyHor; uniform float uNight, uTime, uFogD;
  vec3 skyCol(vec3 d){
    float el = d.y;
    vec3 c = mix(uSkyHor, uSkyTop, smoothstep(-0.05, 0.55, el));
    vec3 night = mix(vec3(0.010, 0.026, 0.024), vec3(0.003, 0.005, 0.011), smoothstep(0.0, 0.25, abs(el)));
    return mix(c, night, uNight);
  }
  vec3 fogMix(vec3 c, vec3 p){
    vec3 d = p - cameraPosition; float dist = length(d);
    float f = 1.0 - exp(-dist * uFogD * (1.0 - 0.85 * uNight));
    vec3 fc = mix(uDustC, skyCol(normalize(d)) * 0.9, 0.35);
    fc = mix(fc, skyCol(normalize(d)), uNight);
    return mix(c, fc, f);
  }`;

const SKY_FS = /* glsl */`
  ${ATMO_GLSL}
  ${NOISE_GLSL}
  uniform float uFlip;
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec3 d = normalize(vW - cameraPosition);
    d.y *= uFlip;
    vec3 col = skyCol(d);
    float az = atan(d.x, d.z);
    float bands = fbm(vec2(az * 2.5 - uTime * 0.05, d.y * 7.0 + az)) ;
    col *= mix(0.78 + 0.45 * bands, 1.0, uNight);
    float cs = dot(d, uSun);
    float r = acos(clamp(cs, -1.0, 1.0));
    vec3 sunC = vec3(1.0, 0.86, 0.7) * (1.0 - uNight * 0.9);
    col += sunC * ((1.0 - smoothstep(0.029, 0.034, r)) * 2.4 + exp(-r * 9.0) * 0.45 + exp(-r * 2.5) * 0.12);
    gl_FragColor = vec4(col, 1.0);
  }`;

const GROUND_FS = /* glsl */`
  ${ATMO_GLSL}
  ${NOISE_GLSL}
  uniform sampler2D tSalt, tMirror; uniform vec2 uRes; uniform float uWet, uWind;
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec2 xz = vW.xz;
    vec3 salt = texture(tSalt, xz / 4.0).rgb;
    float lum = dot(salt, vec3(0.333));
    vec3 alb = mix(vec3(0.3, 0.14, 0.075), vec3(0.66, 0.56, 0.48), smoothstep(0.45, 0.85, lum));
    float drift = fbm(vec2(xz.x * 0.35 - uTime * 2.2 * uWind, xz.y * 1.6));
    alb = mix(alb, vec3(0.62, 0.32, 0.17), smoothstep(0.45, 0.8, drift) * 0.6 * uWind);
    float sunL = max(uSun.y, 0.0) * 1.4 + 0.08;
    vec3 col = alb * (uSkyHor * 0.55 + vec3(1.0, 0.8, 0.62) * sunL * 0.6) * (1.0 - uNight * 0.96);
    // radial shadow of the slab toward -sun (soft)
    vec3 V = vW - cameraPosition; float dist = length(V); vec3 vd = V / dist;
    if (uWet > 0.001) {
      vec2 suv = gl_FragCoord.xy / uRes;
      float rip = noise(xz * 2.0) - 0.5;
      vec3 refl = texture(tMirror, suv + vec2(rip * 0.004, -0.002)).rgb;
      float F = 0.04 + 0.96 * pow(1.0 - clamp(-vd.y, 0.0, 1.0), 5.0);
      float film = uWet * (0.55 + 0.45 * smoothstep(0.3, 0.7, noise(xz * 0.08)));
      col = mix(col, refl * mix(0.6, 1.0, F), film);
    }
    gl_FragColor = vec4(fogMix(col, vW), 1.0);
  }`;

const YARD_FS = /* glsl */`
  ${ATMO_GLSL}
  ${NOISE_GLSL}
  uniform sampler2D tRock;
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec3 n = normalize(vN);
    vec2 uv = vec2(vW.x * 0.6 + vW.z * 0.6, vW.y * 0.9);
    vec3 rock = texture(tRock, uv * 0.25).rgb;
    float strata = 0.5 + 0.5 * sin(vW.y * 9.0 + fbm(vW.xz * 0.3) * 4.0);
    vec3 alb = rock * mix(0.85, 1.12, strata);
    float top = smoothstep(0.6, 0.95, n.y);
    alb = mix(alb, vec3(0.8, 0.72, 0.64), top * 0.6);
    float ndl = max(dot(n, uSun), 0.0);
    vec3 col = alb * (uSkyHor * (0.35 + 0.25 * n.y) + vec3(1.0, 0.78, 0.58) * ndl * 0.9) * (1.0 - uNight * 0.97);
    gl_FragColor = vec4(fogMix(col, vW), 1.0);
  }`;

const SLAB_FS = /* glsl */`
  ${ATMO_GLSL}
  ${NOISE_GLSL}
  uniform float uSeam;
  varying vec3 vW; varying vec3 vN;
  void main(){
    vec3 n = normalize(vN);
    vec3 V = normalize(cameraPosition - vW);
    float F = 0.04 + 0.96 * pow(1.0 - clamp(dot(n, V), 0.0, 1.0), 5.0);
    vec3 R = reflect(-V, n);
    vec3 env = skyCol(R) * 0.3 + vec3(1.0, 0.85, 0.7) * pow(max(dot(R, uSun), 0.0), 200.0) * 4.0;
    float conch = fbm(vW.yz * 1.2 + vW.x);
    vec3 col = vec3(0.006, 0.006, 0.008) * (0.8 + 0.4 * conch) + env * F * 0.9;
    // wind-blown dust caked on the windward face and the foot
    float cake = (1.0 - smoothstep(-0.6, 0.2, n.x)) * (1.0 - smoothstep(0.0, 4.0, vW.y)) * (0.4 + 0.6 * fbm(vW.zy * 2.0));
    col = mix(col, uDustC * 0.35 * (1.0 - uNight * 0.95), cake * 0.7);
    // the seam: a vertical crack on the +z edge face glowing with a warm core
    float onEdge = smoothstep(0.7, 0.9, n.z);
    float sx = abs(vW.x + 0.12 * sin(vW.y * 0.7));
    float seam = exp(-sx / 0.035) * 3.5 + exp(-sx / 0.22) * 0.4;
    seam *= smoothstep(0.0, 1.0, vW.y) * (1.0 - smoothstep(${(SLAB.h - 1.5).toFixed(1)}, ${SLAB.h.toFixed(1)}, vW.y));
    col += vec3(1.4, 0.62, 0.24) * seam * onEdge * uSeam;
    gl_FragColor = vec4(fogMix(col, vW), 1.0);
  }`;

/** Dust (and later stars): stretched billboards streaming along +x; recede to infinity with uStar. */
const DUST_VS = /* glsl */`
  attribute vec4 aSeed;
  uniform float uTime, uFreeze, uStar, uBurst;
  uniform vec3 uBox, uCenter, uHole;
  varying float vA; varying vec2 vQ; varying float vShard;
  void main(){
    vec3 base = (aSeed.xyz - 0.5) * uBox;
    base.y = pow(aSeed.y, 2.2) * uBox.y;
    float speed = 7.0 + aSeed.w * 9.0;
    float phase = uTime * speed * (1.0 - uFreeze);
    vec3 p = base;
    p.x = mod(p.x + phase + uBox.x * 0.5, uBox.x) - uBox.x * 0.5;
    p.y += sin(uTime * 1.3 + aSeed.x * 40.0) * 0.4 * (1.0 - uFreeze);
    p.z += sin(uTime * 0.7 + aSeed.z * 30.0) * 0.6 * (1.0 - uFreeze);
    p += uCenter;
    /* breach: the same particles burst out of the hole as crystal shards first */
    vec3 dir = normalize(vec3(aSeed.x - 0.5, 0.6 + aSeed.y, aSeed.z - 0.5));
    vec3 bp = uHole + dir * (2.0 + aSeed.w * 10.0) * uBurst + vec3(1.0, 0.0, 0.0) * uBurst * uBurst * 14.0 * aSeed.y;
    float k = smoothstep(0.0, 1.0, clamp((uBurst - 0.15) / 0.85 + aSeed.x * 0.2, 0.0, 1.0));
    p = mix(bp, p, k);
    vShard = 1.0 - k;
    /* stars: push every grain out to the sky dome, keep its direction above the horizon */
    vec3 toP = p - cameraPosition; float dist = length(toP); vec3 d = toP / dist;
    vec3 sd = normalize(vec3(d.x, 0.04 + abs(d.y) * 0.6 + aSeed.y * 0.9, d.z));
    d = normalize(mix(d, sd, uStar));
    p = cameraPosition + d * mix(dist, 900.0, uStar * uStar);
    vec4 mv = viewMatrix * vec4(p, 1.0);
    float sz = mix(0.01 + aSeed.w * 0.02, 0.0008 * (-mv.z) * (0.45 + aSeed.x * 1.4), uStar);
    sz = mix(sz, 0.09 + aSeed.w * 0.12, vShard);
    vec3 wv = mat3(viewMatrix) * vec3(1.0, 0.0, 0.0);
    vec2 ax = normalize(wv.xy + vec2(1e-4, 0.0)); vec2 pp = vec2(-ax.y, ax.x);
    float stretch = mix(1.0 + speed * 0.9 * (1.0 - uFreeze), 1.0, max(uStar, vShard));
    mv.xy += (ax * position.x * stretch + pp * position.y) * sz;
    vQ = position.xy;
    vA = mix(0.25 + aSeed.w * 0.45, 1.0 + aSeed.z * 3.0, uStar);
    gl_Position = projectionMatrix * mv;
  }`;
const DUST_FS = /* glsl */`
  uniform vec3 uDustC; uniform float uStar, uNight;
  varying float vA; varying vec2 vQ; varying float vShard;
  void main(){
    float r = length(vQ);
    float a = 1.0 - smoothstep(0.0, 1.0, r);
    float sq = 1.0 - smoothstep(0.75, 0.85, max(abs(vQ.x), abs(vQ.y)));
    a = mix(a, sq, vShard);
    vec3 dust = uDustC * 1.4 * (1.0 - uNight * 0.6);
    vec3 star = mix(vec3(0.75, 0.85, 1.1), vec3(1.1, 0.95, 0.8), fract(vA * 7.3)) * 2.2;
    vec3 shard = vec3(1.4, 0.75, 0.66) * 2.0;
    vec3 c = mix(mix(dust, star, uStar), shard, vShard) * vA * a;
    gl_FragColor = vec4(c, 1.0);
  }`;

/** Screen-space haze streaking over everything (not depth aware, kept faint). */
const HAZE_FS = /* glsl */`
  ${NOISE_GLSL}
  uniform float uTime, uI; uniform vec3 uC; uniform vec2 uAsp;
  varying vec2 vUv;
  void main(){
    vec2 p = vUv * uAsp;
    float n = fbm(vec2(p.x * 1.4 - uTime * 0.55, p.y * 5.0 + sin(p.x * 2.0 + uTime * 0.3) * 0.4));
    float n2 = fbm(vec2(p.x * 3.0 - uTime * 1.1, p.y * 11.0));
    float a = smoothstep(0.35, 0.9, n) * 0.6 + smoothstep(0.55, 0.95, n2) * 0.35;
    gl_FragColor = vec4(uC * a * uI, 1.0);
  }`;

export class StormWorld implements Disposable {
  readonly scene = new Scene();
  readonly world = new Group();
  readonly ready: Promise<unknown>;
  readonly atmo = {
    uSun: { value: new Vector3(-0.6, 0.2, -0.8).normalize() }, uDustC: { value: new Color(0.5, 0.23, 0.11) },
    uSkyTop: { value: new Color(0.15, 0.065, 0.035) }, uSkyHor: { value: new Color(0.6, 0.29, 0.14) },
    uNight: { value: 0 }, uTime: { value: 0 }, uFogD: { value: 0.02 },
  };
  readonly skyU = { ...this.atmo, uFlip: { value: 1 } };
  readonly groundU;
  readonly slabU = { ...this.atmo, uSeam: { value: 1 } };
  readonly dustU = {
    uTime: this.atmo.uTime, uFreeze: { value: 0 }, uStar: { value: 0 }, uBurst: { value: 1 },
    uBox: { value: new Vector3(90, 16, 70) }, uCenter: { value: new Vector3(0, 0, 4) }, uHole: { value: HOLE.clone() },
    uDustC: this.atmo.uDustC, uNight: this.atmo.uNight,
  };
  readonly hazeU = { uTime: this.atmo.uTime, uI: { value: 1 }, uC: { value: new Color(0.42, 0.2, 0.1) }, uAsp: { value: new Vector2(1.6, 1) } };
  private readonly haze: FullScreenQuad;
  private readonly mirror = new WebGLRenderTarget(16, 16, { type: HalfFloatType });
  private readonly ground: Mesh;
  private readonly clipUp = [new Plane(new Vector3(0, -1, 0), 0)];
  private readonly assets: Assets;
  private readonly disposables: { dispose(): void }[] = [];

  constructor(renderer: WebGLRenderer) {
    this.assets = new Assets(renderer);
    const wrap = { wrapS: RepeatWrapping, wrapT: RepeatWrapping };
    const tSalt = this.assets.texture('/env/salt-flat/salt.jpg', { set: wrap });
    const tRock = this.assets.texture('/env/g4-crystal/yardang.jpg', { set: wrap });
    this.scene.add(this.world);

    const sky = new Mesh(new SphereGeometry(1500, 32, 16), new ShaderMaterial({
      uniforms: this.skyU, vertexShader: VS_WORLD, fragmentShader: SKY_FS, side: BackSide, depthWrite: false,
    }));
    sky.renderOrder = -1;
    sky.frustumCulled = false;
    this.world.add(sky);
    this.own(sky);

    this.groundU = {
      ...this.atmo, tSalt: { value: tSalt as Texture }, tMirror: { value: this.mirror.texture as Texture },
      uRes: { value: new Vector2(1, 1) }, uWet: { value: 0 }, uWind: { value: 1 },
    };
    this.ground = new Mesh(new PlaneGeometry(2400, 2400), new ShaderMaterial({ uniforms: this.groundU, vertexShader: VS_WORLD, fragmentShader: GROUND_FS }));
    this.ground.rotation.x = -Math.PI / 2;
    this.scene.add(this.ground);
    this.own(this.ground);

    /* yardangs: streamlined ridges, blunt heads into the wind (-x), tails trailing +x */
    const yardMat = new ShaderMaterial({ uniforms: { ...this.atmo, tRock: { value: tRock as Texture } }, vertexShader: VS_WORLD, fragmentShader: YARD_FS });
    this.disposables.push(yardMat);
    const r = rng(88);
    const spots: [number, number, number, number, number][] = [
      // x, z, length, height, width
      [-34, -8, 26, 9, 8], [-20, -34, 34, 12, 10], [18, -30, 30, 10, 9], [42, -6, 36, 13, 11],
      [-48, 26, 30, 8, 9], [30, 30, 24, 7, 7], [-6, -62, 44, 15, 13], [60, -44, 40, 14, 12], [-70, -20, 38, 12, 11],
      [8, 46, 18, 5, 6],
    ];
    for (const [x, z, L, H, W] of spots) {
      const geo = this.yardang(L, H, W, r);
      const m = new Mesh(geo, yardMat);
      m.position.set(x, 0, z);
      m.rotation.y = (r() - 0.5) * 0.25;
      this.world.add(m);
      this.disposables.push(geo);
    }

    /* the slab */
    const slab = new Mesh(new BoxGeometry(SLAB.w, SLAB.h, SLAB.d), new ShaderMaterial({ uniforms: this.slabU, vertexShader: VS_WORLD, fragmentShader: SLAB_FS }));
    slab.position.set(0, SLAB.h / 2, 0);
    this.world.add(slab);
    this.own(slab);

    /* dust */
    const q = new InstancedBufferGeometry();
    q.setAttribute('position', new PlaneGeometry(2, 2).getAttribute('position'));
    q.setIndex([0, 2, 1, 2, 3, 1]);
    const seeds = new Float32Array(DUST_N * 4);
    const rs = rng(4242);
    for (let i = 0; i < seeds.length; i++) seeds[i] = rs();
    q.setAttribute('aSeed', new InstancedBufferAttribute(seeds, 4));
    q.instanceCount = DUST_N;
    const dust = new Mesh(q, new ShaderMaterial({
      uniforms: this.dustU, vertexShader: DUST_VS, fragmentShader: DUST_FS,
      transparent: true, depthWrite: false, blending: AdditiveBlending, side: DoubleSide,
    }));
    dust.frustumCulled = false;
    dust.renderOrder = 2;
    this.world.add(dust);
    this.own(dust);

    const hazeMat = new ShaderMaterial({
      uniforms: this.hazeU,
      vertexShader: /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`,
      fragmentShader: HAZE_FS, transparent: true, depthTest: false, depthWrite: false, blending: AdditiveBlending,
    });
    this.haze = new FullScreenQuad(hazeMat);
    this.disposables.push(hazeMat, this.haze, this.mirror);

    this.ready = this.assets.ready();
  }

  private own(m: Mesh): void {
    this.disposables.push(m.geometry, m.material as ShaderMaterial);
  }

  /** A yardang: a squashed, flat-topped hull with ledged strata and an eroded head. */
  private yardang(L: number, H: number, W: number, r: () => number): BufferGeometry {
    const g = new SphereGeometry(1, 64, 32);
    const pos = g.getAttribute('position');
    const v = new Vector3();
    const ph = r() * 10;
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      let { x, y, z } = v;
      if (x > 0) x *= 1.7;                       // trailing tail
      y = y > 0.55 ? 0.55 + (y - 0.55) * 0.18 : y; // flat top
      const ledge = Math.round(y * 7) / 7;        // stepped strata
      y = y * 0.65 + ledge * 0.35;
      const wobble = Math.sin(x * 3 + ph) * 0.05 + Math.sin(z * 5 + y * 9 + ph) * 0.03;
      const undercut = y < 0.15 && y > -0.2 ? 0.86 : 1; // wind-scoured base
      v.set(x * L * 0.5, (y + 0.2) * H, z * W * 0.5 * undercut * (1 + wobble));
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    g.computeVertexNormals();
    return g;
  }

  set(s: StormState): void {
    const a = this.atmo;
    a.uTime.value = s.time;
    a.uNight.value = s.night;
    a.uSun.value.set(0.81, Math.sin(s.sunEl), -0.57).normalize();
    const d = this.dustU;
    d.uFreeze.value = s.freeze;
    d.uStar.value = s.star;
    d.uBurst.value = s.burst;
    this.groundU.uWet.value = s.wet;
    this.groundU.uWind.value = 1 - s.freeze;
    this.slabU.uSeam.value = s.seam;
    this.hazeU.uI.value = (1 - s.freeze) * (1 - s.night) * (1 - 0.8 * s.calm);
  }

  resize(vp: Viewport): void {
    const bw = Math.round(vp.width * vp.dpr), bh = Math.round(vp.height * vp.dpr);
    this.mirror.setSize(Math.max(1, Math.round(bw / 2)), Math.max(1, Math.round(bh / 2)));
    this.groundU.uRes.value.set(bw, bh);
    this.hazeU.uAsp.value.set(vp.width / vp.height, 1);
  }

  render(r: WebGLRenderer, camera: Camera, target: WebGLRenderTarget): void {
    if (this.groundU.uWet.value > 0.001) {
      this.world.scale.y = -1;
      this.skyU.uFlip.value = -1;
      this.ground.visible = false;
      r.clippingPlanes = this.clipUp;
      r.setRenderTarget(this.mirror);
      r.clear();
      r.render(this.scene, camera);
      r.clippingPlanes = [];
      this.world.scale.y = 1;
      this.skyU.uFlip.value = 1;
      this.ground.visible = true;
    }
    r.setRenderTarget(target);
    r.clear();
    r.render(this.scene, camera);
    if (this.hazeU.uI.value > 0.001) this.haze.render(r);
  }

  dispose(): void {
    for (const d of this.disposables) d.dispose();
    this.assets.dispose();
  }
}
