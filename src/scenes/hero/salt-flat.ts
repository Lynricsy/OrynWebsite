import {
  AdditiveBlending, BackSide, CanvasTexture, EquirectangularReflectionMapping, Group, HalfFloatType, Mesh,
  MeshPhysicalMaterial, MirroredRepeatWrapping, PerspectiveCamera, PlaneGeometry, Plane, PMREMGenerator,
  RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, SRGBColorSpace, Vector2, Vector3, Vector4,
  WebGLRenderTarget, Color, type Camera, type Texture, type WebGLRenderer,
} from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { Assets } from '../../engine/assets';
import { DEG } from '../../engine/math';
import type { Disposable, Viewport } from '../../engine/types';
import { NOISE_GLSL, UV_VS } from '../../engine/glsl';

/**
 * 盐原 · the salt-flat world: sky plate with an analytic eclipse, mirror-wet salt crust with
 * analytic long shadows, the obsidian slab with its seam. Shared via ctx.shared('salt-flat', …) so
 * every chapter standing on the flat reuses one instance (one sky, one mirror pass).
 *
 * Coordinates: metres, y up, the viewer starts at the origin looking down -z; eye height 1.7 m.
 */
export const EYE = 1.7;
export const SLAB = { x: 0, z: -600, w: 20, h: 140, d: 6 } as const;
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

/** Lighting state of the flat; chapters set it every frame. */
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

export class SaltFlat implements Disposable {
  readonly scene = new Scene();
  /** Everything mirrored by the water film (sky, slab, props). Add your props here. */
  readonly world = new Group();
  readonly ready: Promise<void>;
  readonly obsidian: MeshPhysicalMaterial;
  readonly slitUniforms = { uI: { value: 0 }, uW: { value: 0.1 } };
  readonly groundUniforms;
  private readonly skyUniforms;
  private readonly assets: Assets;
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

    /* sky dome: painted plate + analytic sun, corona, moon */
    this.skyUniforms = {
      tSky: { value: tSky }, uS: { value: SUN_DIR }, uR: { value: SUN_RIGHT }, uU: { value: SUN_UP },
      uRs: { value: SUN_R }, uRm: { value: MOON_R }, uMoonD: { value: SUN_R * 0.82 }, uDay: { value: 1 }, uCorona: { value: 1 },
      uBead: { value: 0 }, uTime: { value: 0 }, uFlip: { value: 1 }, uGain: { value: 1.08 },
    };
    const skyMat = new ShaderMaterial({
      uniforms: this.skyUniforms, side: BackSide, depthWrite: false,
      vertexShader: VS_WORLD,
      fragmentShader: /* glsl */`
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
          vec3 col = plate(d) * uGain;
          float el = max(d.y, 0.0);
          vec3 dusk = col * 0.05 + vec3(0.70, 0.30, 0.09) * exp(-el * 22.0) * 1.1 + vec3(0.012, 0.020, 0.030);
          col = mix(dusk, col, uDay);
          float cs = dot(d, uS);
          if (cs > 0.0) {
            vec2 lp = vec2(dot(d, uR), dot(d, uU)) / cs;
            float r = length(lp);
            col += vec3(1.0, 0.84, 0.60) * (0.10 * exp(-r * 6.0) + 0.30 * exp(-r * 24.0)) * (0.25 + 0.75 * uDay);
            if (r < 0.4) {
              float ang = atan(lp.y, lp.x);
              float rr = max(r, uRs * 0.98);
              float lr = log(rr / uRs);
              float st = fbm(vec2(ang * 6.0, lr * 1.3 - uTime * 0.012));
              float fil = pow(noise(vec2(ang * 16.0, lr * 0.45 + uTime * 0.008)), 4.0);
              float side = mix(1.0, 0.06 + 0.94 * smoothstep(0.35, -0.8, cos(ang)), uDay);
              float fall = pow(uRs / rr, 3.0) * smoothstep(0.4, 0.12, r);
              float cor = fall * (0.45 + 1.6 * st * st + 1.4 * fil) * side * uCorona;
              col += vec3(1.0, 0.95, 0.86) * cor * 1.5;
              float sunD = 1.0 - smoothstep(uRs * 0.985, uRs, r);
              float limb = 0.55 + 0.45 * sqrt(max(1.0 - (r * r) / (uRs * uRs), 0.0));
              col += vec3(1.0, 0.93, 0.78) * 7.0 * sunD * limb;
              col += vec3(1.0, 0.95, 0.86) * uBead * 60.0 * exp(-length(lp - vec2(uRs * 0.99, 0.0)) / (uRs * 0.05));
              vec2 mp = lp + vec2(uMoonD, 0.0);
              float mr = length(mp);
              float moon = 1.0 - smoothstep(uRm * 0.99, uRm, mr);
              vec3 moonC = vec3(0.005, 0.008, 0.010) + vec3(0.010, 0.014, 0.018) * (1.0 - mr / uRm);
              col = mix(col, moonC, moon);
            }
          }
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
    const sky = new Mesh(new SphereGeometry(6000, 48, 24), skyMat);
    sky.frustumCulled = false;
    sky.renderOrder = -1;
    this.world.add(sky);
    this.disposables.push(sky.geometry, skyMat);

    /* the slab and its seam */
    this.obsidian = new MeshPhysicalMaterial({
      color: 0x010102, roughness: 0.16, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 0.08,
    });
    const slabGeo = new RoundedBoxGeometry(SLAB.w, SLAB.h, SLAB.d, 3, 0.35);
    slabGeo.translate(0, SLAB.h / 2, 0);
    const slab = new Mesh(slabGeo, this.obsidian);
    slab.position.set(SLAB.x, 0, SLAB.z);
    this.world.add(slab);
    const slitMat = new ShaderMaterial({
      uniforms: this.slitUniforms, transparent: true, depthWrite: false, blending: AdditiveBlending,
      vertexShader: UV_VS,
      fragmentShader: /* glsl */`uniform float uI, uW; varying vec2 vUv;
        void main(){
          float x = (vUv.x - 0.5) * 36.0;
          float core = exp(-pow(abs(x) / uW, 1.8));
          float glow = exp(-abs(x) / (uW * 7.0)) * 0.30 + exp(-abs(x) / (uW * 30.0)) * 0.08;
          float vf = smoothstep(0.0, 0.004, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
          vec3 c = vec3(1.4, 2.6, 2.75) * core + vec3(0.14, 0.42, 0.48) * glow;
          gl_FragColor = vec4(c * uI * vf, 1.0);
        }`,
    });
    const slit = new Mesh(new PlaneGeometry(36, 136), slitMat);
    slit.position.set(0, 68, SLAB.z + SLAB.d / 2 + 0.03);
    this.world.add(slit);
    this.disposables.push(slabGeo, this.obsidian, slit.geometry, slitMat);

    /* salt crust + thin water film (screen-space mirror) + analytic long shadows */
    this.groundUniforms = {
      tSalt: { value: tSalt as Texture }, tMirror: { value: this.mirror.texture as Texture }, uRes: { value: new Vector2(1, 1) },
      uL: { value: LIGHT_DIR }, uBox: { value: Array.from({ length: 5 }, () => new Vector4(0, 0, 0, 0)) },
      uDay: { value: 1 }, uSweepY: { value: 0 }, uSweepI: { value: 0 }, uHaze: { value: new Color(0.86, 0.80, 0.70) },
      uHzY: { value: 0.45 },
    };
    this.groundUniforms.uBox.value[0]!.set(SLAB.x, SLAB.z, SLAB.w / 2, SLAB.h);
    const groundMat = new ShaderMaterial({
      uniforms: this.groundUniforms,
      vertexShader: VS_WORLD,
      fragmentShader: /* glsl */`
        uniform sampler2D tSalt, tMirror; uniform vec2 uRes; uniform vec3 uL; uniform vec4 uBox[5];
        uniform float uDay, uSweepY, uSweepI, uHzY; uniform vec3 uHaze;
        varying vec3 vW;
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
        void main(){
          vec3 V = vW - cameraPosition; float dist = length(V); vec3 vd = V / dist;
          vec2 uv = vW.xz / 3.6;
          vec3 alb = texture2D(tSalt, uv).rgb;
          float e = 1.6 / 1024.0;
          float h0 = lum(alb), h1 = lum(texture2D(tSalt, uv + vec2(e, 0.0)).rgb), h2 = lum(texture2D(tSalt, uv + vec2(0.0, e)).rgb);
          float detail = 1.0 - smoothstep(18.0, 220.0, dist);
          vec3 n = normalize(vec3((h0 - h1) * 7.0 * detail, 1.0, (h0 - h2) * 7.0 * detail));
          float ridge = smoothstep(0.80, 0.92, h0);
          float sh = 1.0;
          for (int i = 0; i < 5; i++) sh *= boxShadow(vW, uBox[i]);
          float ndl = clamp(dot(n, uL), 0.0, 1.0);
          vec3 amb = vec3(0.68, 0.72, 0.78);
          vec3 sunC = vec3(1.0, 0.84, 0.62);
          vec3 diff = alb * (amb + sunC * (0.42 + 3.6 * ndl) * 0.70 * sh);
          diff *= mix(0.06, 1.0, uDay);
          vec2 suv = gl_FragCoord.xy / uRes;
          vec2 off = n.xz * vec2(0.5, 1.2) * 0.05 * detail + vec2(0.0, -0.0012);
          vec3 refl = texture2D(tMirror, suv + off).rgb * 0.5
                    + texture2D(tMirror, suv + off * 1.7 + vec2(0.0018, 0.0035)).rgb * 0.25
                    + texture2D(tMirror, suv + off * 0.6 - vec2(0.0018, 0.0035)).rgb * 0.25;
          float cosT = clamp(-vd.y, 0.0, 1.0);
          float F = 0.02 + 0.98 * pow(1.0 - cosT, 5.0);
          float wet = mix(1.0, 0.45, ridge * detail);
          float m = clamp(mix(0.05, 1.0, F) * wet, 0.0, 1.0);
          refl *= mix(0.62, 1.0, sh);
          vec3 col = mix(diff, refl, m);
          float sy = 1.0 - gl_FragCoord.y / uRes.y;
          float bandY = mix(uHzY, 1.05, uSweepY);
          col += vec3(1.0, 0.70, 0.42) * uSweepI * 1.6 * exp(-pow((sy - bandY) / 0.03, 2.0)) * (0.35 + m);
          float haze = 1.0 - exp(-dist * 0.00045);
          col = mix(col, uHaze * mix(0.07, 1.0, uDay), haze * 0.55);
          gl_FragColor = vec4(col, 1.0);
        }`,
    });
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
    eq.dispose();
    pmrem.dispose();
    this.disposables.push(env);
  }

  /** Analytic shadow caster i (1..4; 0 is the slab): centre x/z, half width, height (0 = none). */
  setShadowBox(i: number, x: number, z: number, halfW: number, h: number): void {
    this.groundUniforms.uBox.value[i]!.set(x, z, halfW, h);
  }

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
    const k = 0.06 + 0.94 * l.day;
    this.obsidian.envMapIntensity = this.envBase * k;
  }

  /** Screen-space horizon height (0..1 from top) used by the halation sweep. */
  setHorizon(yFromTop: number): void {
    this.groundUniforms.uHzY.value = yFromTop;
  }

  resize(vp: Viewport): void {
    const bw = Math.round(vp.width * vp.dpr), bh = Math.round(vp.height * vp.dpr);
    this.mirror.setSize(Math.max(1, Math.round(bw / 2)), Math.max(1, Math.round(bh / 2)));
    this.groundUniforms.uRes.value.set(bw, bh);
  }

  /** Mirror pass (half-res, world flipped about the water film) then the main pass into `target`. */
  render(r: WebGLRenderer, camera: Camera, target: WebGLRenderTarget): void {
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
