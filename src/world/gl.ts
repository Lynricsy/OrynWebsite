/**
 * WebGL2 渲染器：一个全屏三角形、两个通道（世界 → 上屏）。没有三维库，也没有贴图资源。
 * 渲染尺度按帧时间自适应：先保证滚动跟手，再谈像素。
 */
import presentSrc from './present.frag?raw';
import worldSrc from './world.frag?raw';
import { MAX_ORBS, MOON_OVER_SUN, type Orb, type View, type World } from './state';

const VERT = `#version 300 es
void main() { vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

const MAX_RIPPLES = 6;
const RIPPLE_LIFE = 6;

interface Program {
  use(): void;
  loc(name: string): WebGLUniformLocation | null;
}

function program(gl: WebGL2RenderingContext, frag: string): Program {
  const p = gl.createProgram();
  for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    const logs = (gl.getAttachedShaders(p) ?? []).map(s => gl.getShaderInfoLog(s)).join('\n');
    throw new Error(`着色器编译失败：${gl.getProgramInfoLog(p) ?? ''}\n${logs}`);
  }
  const cache = new Map<string, WebGLUniformLocation | null>();
  return {
    use: () => gl.useProgram(p),
    loc: name => {
      if (!cache.has(name)) cache.set(name, gl.getUniformLocation(p, name));
      return cache.get(name)!;
    },
  };
}

export class Renderer {
  readonly gl: WebGL2RenderingContext;
  /** 渲染尺度：场景像素 / CSS 像素 */
  scale: number;
  /** 尺度降到底仍然吃不消：调用方应改用静态画面 */
  tooSlow = false;
  private world!: Program;
  private present!: Program;
  private tex!: WebGLTexture;
  private fbo!: WebGLFramebuffer;
  private size = { w: 0, h: 0 };
  private view: View = { w: 1, h: 1 };
  private readonly ripples: { x: number; z: number; born: number; power: number }[] = [];
  private readonly orbA = new Float32Array(MAX_ORBS * 4);
  private readonly orbB = new Float32Array(MAX_ORBS * 4);
  private readonly rip = new Float32Array(MAX_RIPPLES * 4);
  private lost = false;

  constructor(private readonly canvas: HTMLCanvasElement, private readonly fixedScale: number | null) {
    const gl = canvas.getContext('webgl2', {
      alpha: false, antialias: false, depth: false, stencil: false,
      powerPreference: 'high-performance', preserveDrawingBuffer: fixedScale !== null,
    });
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
    this.world = program(gl, worldSrc);
    this.present = program(gl, presentSrc);
    gl.bindVertexArray(gl.createVertexArray());
    this.tex = gl.createTexture();
    this.fbo = gl.createFramebuffer();
    this.size = { w: 0, h: 0 };
  }

  resize(view: View): void {
    this.view = view;
    const out = Math.min(devicePixelRatio || 1, 2);
    this.canvas.width = Math.round(view.w * out);
    this.canvas.height = Math.round(view.h * out);
    this.allocate();
  }

  private allocate(): void {
    const { gl } = this;
    const w = Math.max(2, Math.round(this.view.w * this.scale));
    const h = Math.max(2, Math.round(this.view.h * this.scale));
    if (w === this.size.w && h === this.size.h) return;
    this.size = { w, h };
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.tex, 0);
  }

  addRipple(x: number, z: number, now: number, power: number): void {
    if (this.ripples.length >= MAX_RIPPLES) this.ripples.shift();
    this.ripples.push({ x, z, born: now, power });
  }

  /* 帧时间自适应：取中位数，避开偶发长帧；升降之间留足滞回 */
  private samples: number[] = [];
  measure(dt: number): void {
    if (this.fixedScale !== null || dt > 0.6) return;
    this.samples.push(dt);
    if (this.samples.length < 24) return;
    const mid = this.samples.sort((a, b) => a - b)[12]!;
    this.samples = [];
    const cap = Math.min(devicePixelRatio || 1, 1.5);
    let next = this.scale;
    if (mid > 1 / 32) next = this.scale * 0.72;
    else if (mid > 1 / 50) next = this.scale * 0.86;
    else if (mid < 1 / 57 && this.scale < cap && this.headroom++ > 6) { next = this.scale * 1.12; this.headroom = -12; }
    next = Math.min(cap, Math.max(0.42, next));
    this.tooSlow = this.scale <= 0.42 && mid > 1 / 18;
    if (Math.abs(next - this.scale) > 0.01) { this.scale = next; this.allocate(); }
  }
  private headroom = 0;

  draw(w: World, now: number): void {
    if (this.lost) return;
    const { gl, world: p, size } = this;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.fbo);
    gl.viewport(0, 0, size.w, size.h);
    p.use();
    gl.uniform2f(p.loc('uRes'), size.w, size.h);
    gl.uniform1f(p.loc('uTime'), now % 3600);
    gl.uniform3f(p.loc('uCam'), w.cam[0], w.cam[1], w.cam[2]);
    gl.uniform3f(p.loc('uLens'), 0, w.horizon, w.focal);

    const s = w.sun;
    const sl = Math.hypot(s.x, s.y, 1);
    gl.uniform4f(p.loc('uSun'), s.x / sl, s.y / sl, -1 / sl, s.r);

    // 月缘露出多少光球，眩光就从那一点涨起来
    const k = Math.hypot(w.moon.x, w.moon.y);
    const open = 1 + (1 - w.moon.lock) * 9;                       // 月亮离开后太阳全露
    const seen = Math.min(2, Math.max(0, 1 + (k * open - MOON_OVER_SUN)));
    const free = w.moon.lock < 0.02 ? 2 : seen;
    const mid = (-1 + (free - 1)) / 2;
    const ux = k > 1e-4 ? w.moon.x / k : 1;
    const uy = k > 1e-4 ? w.moon.y / k : 0;
    gl.uniform3f(p.loc('uGlare'), ux * mid, uy * mid, s.power * Math.pow(free / 2, 0.42) * (free > 0 ? 1 : 0));

    gl.uniform4f(p.loc('uAir'), w.corona, w.stars, w.salt, w.exposure);
    gl.uniform3fv(p.loc('uZenith'), w.mood.zenith);
    gl.uniform3fv(p.loc('uMid'), w.mood.mid);
    gl.uniform3fv(p.loc('uHorizon'), w.mood.horizon);
    gl.uniform3fv(p.loc('uBand'), w.mood.band);
    gl.uniform4f(p.loc('uSpin'), w.spin, w.clouds, w.ripple, w.moon.cut);

    const orbs = resolveOrbs(w).filter(o => o.r > 0.002).sort((a, b) => a.z - b.z).slice(0, MAX_ORBS);
    orbs.forEach((o, i) => {
      this.orbA.set([o.x, o.y, o.z, o.r], i * 4);
      this.orbB.set([o.glass, o.awake, o.frost, o.tint], i * 4);
    });
    gl.uniform1i(p.loc('uOrbN'), orbs.length);
    gl.uniform4fv(p.loc('uOrb[0]'), this.orbA);
    gl.uniform4fv(p.loc('uOrbP[0]'), this.orbB);

    const b = w.slab;
    gl.uniform3f(p.loc('uSlabC'), b.x, b.y, b.z);
    gl.uniform4f(p.loc('uSlabH'), b.hw, b.hh, b.hd, Math.min(b.radius, b.hw * 0.98, b.hh * 0.98, b.hd * 0.98));
    gl.uniform4f(p.loc('uSlabP'), b.on, b.screen, b.seam, 0);
    gl.uniform3fv(p.loc('uSlabGlow'), b.glow);

    this.rip.fill(0);
    this.ripples.forEach((r, i) => {
      const age = now - r.born;
      if (age >= 0 && age < RIPPLE_LIFE) this.rip.set([r.x, r.z, age, r.power], i * 4);
    });
    gl.uniform4fv(p.loc('uRip[0]'), this.rip);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    const q = this.present;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    q.use();
    gl.uniform2f(q.loc('uOut'), this.canvas.width, this.canvas.height);
    gl.uniform2f(q.loc('uTexel'), 1 / size.w, 1 / size.h);
    gl.uniform1f(q.loc('uSeed'), this.fixedScale !== null ? 0 : (now * 60) % 997);
    gl.uniform1f(q.loc('uGrain'), w.grain);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/** 把被钉在日面上的黑月换算成世界坐标 */
export function resolveOrbs(w: World): Orb[] {
  const first = w.orbs[0];
  if (!first || w.moon.lock <= 0) return w.orbs;
  const { sun, moon } = w;
  const dx = sun.x + moon.x * sun.r;
  const dy = sun.y + moon.y * sun.r;
  const l = Math.hypot(dx, dy, 1);
  const dist = Math.exp(moon.far);
  const at = { x: w.cam[0] + (dx / l) * dist, y: w.cam[1] + (dy / l) * dist, z: w.cam[2] - dist / l };
  const r = Math.sin(Math.atan(sun.r * MOON_OVER_SUN)) * dist;
  const k = moon.lock;
  const m = (a: number, b: number) => a + (b - a) * k;
  return [{ ...first, x: m(first.x, at.x), y: m(first.y, at.y), z: m(first.z, at.z), r: m(first.r, r) }, ...w.orbs.slice(1)];
}
