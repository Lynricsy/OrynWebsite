import {
  HalfFloatType, LinearFilter, ShaderMaterial, Vector2, Vector3, WebGLRenderTarget, type WebGLRenderer,
} from 'three';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';

/**
 * Per-frame look of the final image. Chapters write into `frame.post` inside update();
 * the director resets it to DEFAULT_POST every frame and lerps A/B during transitions.
 * All values are plain numbers / tuples so they interpolate field-wise.
 */
export interface PostParams {
  /** Linear exposure multiplier before the tone curve. */
  exposure: number;
  /** Tone-curve knee: values above it roll off softly to 1. Lower = flatter highlights. */
  knee: number;
  bloomStrength: number;
  bloomRadius: number;
  /** Luminance threshold for bloom in linear HDR units (1 = paper white). */
  bloomThreshold: number;
  /** Red-orange film halation riding on the bloom mips (0..1). */
  halation: number;
  grain: number;
  vignette: number;
  /** Chromatic aberration at the frame edge, in drawing-buffer pixels. 0 disables the extra taps. */
  aberration: number;
  /** Over-exposure flash: 0..1, at 1 the frame is paper white. */
  flash: number;
  /** Fade to black: 0..1. */
  black: number;
  saturation: number;
  contrast: number;
  /** Additive lift of the shadows (display-referred, small values like 0.01). */
  lift: [number, number, number];
  /** Multiplicative white balance. */
  gain: [number, number, number];
}

export const DEFAULT_POST: Readonly<PostParams> = Object.freeze({
  exposure: 1,
  knee: 0.7,
  bloomStrength: 0.5,
  bloomRadius: 0.4,
  bloomThreshold: 1.6,
  halation: 0.12,
  grain: 0.034,
  vignette: 0.24,
  aberration: 0,
  flash: 0,
  black: 0,
  saturation: 1,
  contrast: 1,
  lift: [0, 0, 0] as [number, number, number],
  gain: [1, 1, 1] as [number, number, number],
});

export function resetPost(out: PostParams): PostParams {
  Object.assign(out, DEFAULT_POST);
  out.lift = [...DEFAULT_POST.lift];
  out.gain = [...DEFAULT_POST.gain];
  return out;
}

/** out = mix(a, b, t), field-wise. */
export function mixPost(out: PostParams, a: PostParams, b: PostParams, t: number): PostParams {
  for (const key of Object.keys(DEFAULT_POST) as (keyof PostParams)[]) {
    const va = a[key], vb = b[key];
    if (Array.isArray(va) && Array.isArray(vb)) {
      (out[key] as number[]) = va.map((v, i) => v + ((vb[i] ?? v) - v) * t);
    } else {
      (out[key] as number) = (va as number) + ((vb as number) - (va as number)) * t;
    }
  }
  return out;
}

const FINAL_FS = /* glsl */`
  uniform sampler2D tScene, tBloom;
  uniform vec2 uRes;
  uniform float uSeed, uExpo, uKnee, uHal, uGrain, uVig, uCA, uFlash, uBlack, uSat, uContrast;
  uniform vec3 uLift, uGain;
  varying vec2 vUv;
  float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  vec3 tone(vec3 x, float k){ vec3 o = max(x - k, 0.0); return min(x, vec3(k)) + (1.0 - k) * (1.0 - exp(-o / (1.0 - k))); }
  vec3 srgb(vec3 c){ c = clamp(c, 0.0, 1.0); return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c)); }
  void main(){
    vec3 c;
    if (uCA > 0.0) {
      vec2 dir = vUv - 0.5;
      vec2 off = dir * length(dir) * 2.0 * uCA / uRes;
      c = vec3(texture2D(tScene, vUv + off).r, texture2D(tScene, vUv).g, texture2D(tScene, vUv - off).b);
    } else {
      c = texture2D(tScene, vUv).rgb;
    }
    vec3 hb = texture2D(tBloom, vUv).rgb;
    c += hb * vec3(1.0, 0.36, 0.14) * uHal * 1.6;
    c *= uExpo;
    c *= 1.0 + pow(uFlash, 3.0) * 7.0;
    c = tone(c, uKnee);
    c *= uGain;
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
    c = max(mix(vec3(l), c, uSat), 0.0);
    vec2 q = (vUv - 0.5) * vec2(1.05, 1.25);
    c *= mix(1.0, smoothstep(0.95, 0.2, length(q)), uVig);
    c = mix(c, vec3(1.0, 0.985, 0.96), clamp(uFlash * 1.1 - 0.1, 0.0, 1.0));
    c *= 1.0 - uBlack;
    vec3 s = srgb(c);
    s = clamp((s - 0.5) * uContrast + 0.5, 0.0, 1.0);
    s += uLift * (1.0 - s);
    float sl = dot(s, vec3(0.333));
    float g = h(vUv * uRes + uSeed * 91.7) - 0.5;
    s += g * uGrain * (0.55 + 0.9 * sl * (1.0 - sl));
    gl_FragColor = vec4(s, 1.0);
  }`;

const QUAD_VS = /* glsl */`varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

/**
 * HDR scene buffer → bloom (+ halation) → grade/tone/grain → screen.
 * Owned by Engine; chapters never touch it directly, they only write PostParams.
 */
export class PostPipeline {
  readonly scene: WebGLRenderTarget;
  private readonly bloom: UnrealBloomPass;
  private readonly quad: FullScreenQuad;
  private readonly mat: ShaderMaterial;

  constructor(private readonly renderer: WebGLRenderer, samples: number) {
    this.scene = new WebGLRenderTarget(1, 1, { type: HalfFloatType, samples, minFilter: LinearFilter, magFilter: LinearFilter });
    this.bloom = new UnrealBloomPass(new Vector2(256, 256), 0.5, 0.4, 1.6);
    // warm falloff: tight core stays white, wide mips lean amber (sun through haze)
    this.bloom.bloomTintColors = [
      new Vector3(1, 1, 1), new Vector3(1, 0.95, 0.88), new Vector3(1, 0.86, 0.72), new Vector3(1, 0.76, 0.58), new Vector3(1, 0.66, 0.46),
    ];
    const cu = this.bloom.compositeMaterial.uniforms;
    cu['bloomTintColors']!.value = this.bloom.bloomTintColors;
    cu['bloomFactors']!.value = [1.0, 0.55, 0.18, 0.05, 0.0];
    this.mat = new ShaderMaterial({
      uniforms: {
        tScene: { value: this.scene.texture },
        tBloom: { value: this.bloom.renderTargetsHorizontal[0]!.texture },
        uRes: { value: new Vector2(1, 1) }, uSeed: { value: 0 },
        uExpo: { value: 1 }, uKnee: { value: 0.7 }, uHal: { value: 0 }, uGrain: { value: 0 }, uVig: { value: 0 },
        uCA: { value: 0 }, uFlash: { value: 0 }, uBlack: { value: 0 }, uSat: { value: 1 }, uContrast: { value: 1 },
        uLift: { value: new Vector3() }, uGain: { value: new Vector3(1, 1, 1) },
      },
      vertexShader: QUAD_VS,
      fragmentShader: FINAL_FS,
      depthTest: false,
      depthWrite: false,
    });
    this.quad = new FullScreenQuad(this.mat);
  }

  /** Drawing-buffer size in device pixels. */
  setSize(w: number, h: number): void {
    this.scene.setSize(w, h);
    this.bloom.setSize(w, h);
    this.mat.uniforms['uRes']!.value.set(w, h);
  }

  /** Bloom the HDR scene buffer in place, then grade it to the canvas. */
  render(p: PostParams, seed: number): void {
    const r = this.renderer;
    const bloomOn = p.bloomStrength > 0.001;
    if (bloomOn) {
      this.bloom.strength = p.bloomStrength;
      this.bloom.radius = p.bloomRadius;
      this.bloom.threshold = p.bloomThreshold;
      this.bloom.render(r, this.scene, this.scene, 0, false);
    }
    const u = this.mat.uniforms;
    u['uSeed']!.value = seed;
    u['uExpo']!.value = p.exposure;
    u['uKnee']!.value = Math.min(0.98, Math.max(0.05, p.knee));
    u['uHal']!.value = bloomOn ? p.halation : 0;
    u['uGrain']!.value = p.grain;
    u['uVig']!.value = p.vignette;
    u['uCA']!.value = p.aberration;
    u['uFlash']!.value = p.flash;
    u['uBlack']!.value = p.black;
    u['uSat']!.value = p.saturation;
    u['uContrast']!.value = p.contrast;
    u['uLift']!.value.set(...p.lift);
    u['uGain']!.value.set(...p.gain);
    r.setRenderTarget(null);
    this.quad.render(r);
  }

  dispose(): void {
    this.scene.dispose();
    this.bloom.dispose();
    this.mat.dispose();
    this.quad.dispose();
  }
}

export { QUAD_VS };
