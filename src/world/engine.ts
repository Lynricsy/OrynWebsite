/**
 * 多场景 HDR 渲染器。每帧给它一个或两个镜头（Shot）；两个时按转场合成。
 * 管线：场景（线性 HDR）→ 转场 → 泛光金字塔 → 色调映射 → FXAA 上屏。
 */
import bloomSrc from './bloom.frag?raw';
import common from './common.glsl?raw';
import gradeSrc from './grade.frag?raw';
import mixSrc from './mix.frag?raw';
import presentSrc from './present.frag?raw';

export interface Lens {
  pos: [number, number, number];
  /** 弧度。yaw 向左为正，pitch 向上为正，roll 逆时针为正 */
  yaw?: number; pitch?: number; roll?: number;
  focal: number;
  /** 移轴（屏高单位）：改变构图而不产生透视倾斜 */
  shift?: [number, number];
}
/** 键 foo 对应着色器里的 uFoo；Float32Array 作为 vec4 数组传给 uFoo[0]；整数 uniform 用 { int } */
export type Values = Record<string, number | readonly number[] | Float32Array | { int: number }>;
export interface Shot { realm: string; lens: Lens; values: Values }
export interface Post { exposure: number; bloom: number; vignette: number; flash: number; black: number; grain: number }
export const POST: Post = { exposure: 1, bloom: 0.16, vignette: 0.25, flash: 0, black: 0, grain: 0.014 };
export const WIPE = { flash: 0, slit: 1, water: 2, cloud: 3, blend: 4 } as const;
export interface Wipe { kind: keyof typeof WIPE; t: number; at?: [number, number] }

const VERT = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;
const LEVELS = 6;

interface Program { id: WebGLProgram; checked: boolean; loc: Map<string, WebGLUniformLocation | null> }
interface Target { tex: WebGLTexture; fbo: WebGLFramebuffer; w: number; h: number }

export function rotation(l: Lens): number[] {
  const [y, p, r] = [l.yaw ?? 0, l.pitch ?? 0, l.roll ?? 0];
  const cy = Math.cos(y), sy = Math.sin(y), cp = Math.cos(p), sp = Math.sin(p), cr = Math.cos(r), sr = Math.sin(r);
  // Ry · Rx · Rz，列主序
  return [cy * cr + sy * sp * sr, cp * sr, -sy * cr + cy * sp * sr, -cy * sr + sy * sp * cr, cp * cr, sy * sr + cy * sp * cr, sy * cp, -sp, cy * cp];
}

export class Engine {
  readonly gl: WebGL2RenderingContext;
  scale: number;
  tooSlow = false;
  private view = { w: 1, h: 1 };
  private programs = new Map<string, Program>();
  private a!: Target; private b!: Target; private m!: Target; private ldr!: Target;
  private pyramid: Target[] = [];
  private lost = false;
  private sources = new Map<string, string>();
  private asked = new Set<string>();

  constructor(private readonly canvas: HTMLCanvasElement, private readonly load: (realm: string) => Promise<string>, private readonly onReady: () => void, private readonly fixedScale: number | null) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: fixedScale !== null });
    if (!gl) throw new Error('需要 WebGL2');
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
    if (fixedScale === null && /swiftshader|llvmpipe|softpipe|basic render/i.test(name)) throw new Error(`没有硬件加速（${name}）`);
    this.gl = gl;
    this.scale = fixedScale ?? Math.min(devicePixelRatio || 1, 1.25);
    this.build();
    canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); this.lost = true; });
    canvas.addEventListener('webglcontextrestored', () => { this.build(); this.lost = false; this.resize(this.view); });
  }

  private build(): void {
    const { gl } = this;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('不支持浮点渲染目标');
    this.programs.clear();
    gl.bindVertexArray(gl.createVertexArray());
    const target = (): Target => ({ tex: gl.createTexture(), fbo: gl.createFramebuffer(), w: 0, h: 0 });
    this.a = target(); this.b = target(); this.m = target(); this.ldr = target();
    this.pyramid = Array.from({ length: LEVELS }, target);
  }

  /** 取来源码并交给驱动并行编译；不查询状态，所以不阻塞。可以反复调用 */
  warm(realm: string): void {
    if (this.lost) return;
    const src = this.sources.get(realm);
    if (src !== undefined) { this.program(realm, src, false); return; }
    if (this.asked.has(realm)) return;
    this.asked.add(realm);
    this.load(realm).then(
      s => { this.sources.set(realm, common + s); if (!this.lost) this.program(realm, common + s, false); this.onReady(); },
      () => { this.asked.delete(realm); });      // 网络抖动：下一帧再要一次
  }

  private program(key: string, frag: string, check = true): Program {
    const { gl } = this;
    let p = this.programs.get(key);
    if (p?.checked) return p;
    if (!p) this.programs.set(key, p = { id: this.link(frag), checked: false, loc: new Map() });
    if (check) {
      if (!gl.getProgramParameter(p.id, gl.LINK_STATUS)) throw new Error(`着色器 ${key} 编译失败：\n${(gl.getAttachedShaders(p.id) ?? []).map(s => gl.getShaderInfoLog(s)).join('\n')}`);
      p.checked = true;
    }
    return p;
  }
  private link(frag: string): WebGLProgram {
    const { gl } = this, id = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(id, s);
    }
    gl.linkProgram(id);
    return id;
  }
  private set(p: Program, name: string, v: Values[string]): void {
    const { gl } = this;
    const key = v instanceof Float32Array ? `${name}[0]` : name;
    if (!p.loc.has(key)) p.loc.set(key, gl.getUniformLocation(p.id, key));
    const at = p.loc.get(key)!;
    if (at === null) return;
    if (typeof v === 'number') gl.uniform1f(at, v);
    else if (v instanceof Float32Array) gl.uniform4fv(at, v);
    else if ('int' in v) gl.uniform1i(at, v.int);
    else if (v.length === 2) gl.uniform2fv(at, v as number[]);
    else if (v.length === 3) gl.uniform3fv(at, v as number[]);
    else if (v.length === 4) gl.uniform4fv(at, v as number[]);
    else gl.uniformMatrix3fv(at, false, v as number[]);
  }
  private pass(key: string, frag: string, to: Target | null, values: Values, textures: WebGLTexture[] = [], names: string[] = []): void {
    const { gl } = this, p = this.program(key, frag);
    gl.bindFramebuffer(gl.FRAMEBUFFER, to?.fbo ?? null);
    gl.viewport(0, 0, to?.w ?? this.canvas.width, to?.h ?? this.canvas.height);
    gl.useProgram(p.id);
    textures.forEach((t, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, t); this.set(p, names[i]!, { int: i }); });
    for (const k in values) this.set(p, `u${k[0]!.toUpperCase()}${k.slice(1)}`, values[k]!);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  resize(view: { w: number; h: number }): void {
    this.view = view;
    const out = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(view.w * out);
    this.canvas.height = Math.round(view.h * out);
    this.allocate();
  }
  private size(t: Target, w: number, h: number, hdr: boolean): void {
    if (t.w === w && t.h === h) return;
    const { gl } = this;
    t.w = w; t.h = h;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    if (hdr) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null);
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, t.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
  }
  private allocate(): void {
    const w = Math.max(2, Math.round(this.view.w * this.scale)), h = Math.max(2, Math.round(this.view.h * this.scale));
    this.size(this.a, w, h, true);
    this.size(this.ldr, w, h, false);
    // 第二个场景与合成目标只在转场时才分配
    if (this.b.w) { this.size(this.b, w, h, true); this.size(this.m, w, h, true); }
    this.pyramid.forEach((t, i) => this.size(t, Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1)), true));
  }

  private samples: number[] = [];
  private headroom = 0;
  /** 帧时间自适应：取中位数，避开偶发长帧；升降之间留足滞回 */
  measure(dt: number): void {
    if (this.fixedScale !== null || dt > 0.6) return;
    this.samples.push(dt);
    if (this.samples.length < 24) return;
    const mid = this.samples.sort((a, b) => a - b)[12]!;
    this.samples = [];
    const cap = Math.min(devicePixelRatio || 1, 1.5);
    let next = this.scale;
    if (mid > 1 / 32) next *= 0.72;
    else if (mid > 1 / 50) next *= 0.86;
    else if (mid < 1 / 57 && this.scale < cap && this.headroom++ > 6) { next *= 1.12; this.headroom = -12; }
    next = Math.min(cap, Math.max(0.42, next));
    this.tooSlow = this.scale <= 0.42 && mid > 1 / 18;
    if (Math.abs(next - this.scale) > 0.01) { this.scale = next; this.allocate(); }
  }

  private scene(to: Target, s: Shot, time: number): void {
    const l = s.lens, sh = l.shift ?? [0, 0];
    this.pass(s.realm, this.sources.get(s.realm)!, to, { res: [to.w, to.h], time, cam: l.pos, rot: rotation(l), lens: [sh[0], sh[1], l.focal], ...s.values });
  }

  draw(first: Shot, now: number, post: Post, second?: Shot, wipe?: Wipe): void {
    if (this.lost) return;
    // 还没到货的场景：保留上一帧画面，到货后 onReady 会叫醒主循环
    const late = [first, second].filter(s => s && !this.sources.has(s.realm));
    if (late.length) { late.forEach(s => this.warm(s!.realm)); return; }
    const { gl, a, ldr, pyramid } = this, time = now % 3600;
    let src = a;
    if (second && wipe && wipe.t > 0 && wipe.t < 1) {
      this.size(this.b, a.w, a.h, true); this.size(this.m, a.w, a.h, true);
      this.scene(a, first, time); this.scene(this.b, second, time);
      this.pass('mix', mixSrc, this.m, { res: [a.w, a.h], t: wipe.t, kind: { int: WIPE[wipe.kind] }, at: wipe.at ?? [0.5, 0.5] }, [a.tex, this.b.tex], ['uA', 'uB']);
      src = this.m;
    } else this.scene(a, second && wipe && wipe.t >= 1 ? second : first, time);

    pyramid.forEach((t, i) => {
      const from = i ? pyramid[i - 1]! : src;
      this.pass('bloom', bloomSrc, t, { out: [t.w, t.h], texel: [1 / from.w, 1 / from.h], mode: { int: i ? 1 : 0 }, gain: 1 }, [from.tex], ['uTex']);
    });
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    for (let i = LEVELS - 1; i > 0; i--) {
      const from = pyramid[i]!, t = pyramid[i - 1]!;
      this.pass('bloom', bloomSrc, t, { out: [t.w, t.h], texel: [0.5 / from.w, 0.5 / from.h], mode: { int: 2 }, gain: 0.85 }, [from.tex], ['uTex']);
    }
    gl.disable(gl.BLEND);
    // 各级能量之和归一：1 + .85 + .85² …
    const norm = (1 - 0.85 ** LEVELS) / (1 - 0.85);
    this.pass('grade', gradeSrc, ldr, { out: [ldr.w, ldr.h], post: [post.exposure, post.bloom, post.vignette, post.flash], black: post.black, bloomNorm: 1 / norm }, [src.tex, pyramid[0]!.tex], ['uScene', 'uBloom']);
    this.pass('present', presentSrc, null, { out: [this.canvas.width, this.canvas.height], texel: [1 / ldr.w, 1 / ldr.h], seed: this.fixedScale !== null ? 0 : (now * 60) % 997, grain: post.grain }, [ldr.tex], ['uTex']);
  }
}
