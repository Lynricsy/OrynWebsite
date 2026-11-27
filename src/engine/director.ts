import { ShaderMaterial, Vector2, type IUniform, type WebGLRenderTarget } from 'three';
import { FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { Assets } from './assets';
import type { Engine } from './engine';
import { clamp } from './math';
import type { Params } from './params';
import { DEFAULT_POST, mixPost, resetPost, QUAD_VS, type PostParams } from './post';
import { TextTrack } from './text';
import { transitionDom, transitionWeight, type TransitionDef, type TransitionEntry } from './transitions';
import type { ChapterContext, ChapterDef, ChapterInstance, Disposable, FrameCtx } from './types';
import { VitrineLayer } from './vitrine';

/** One row of src/chapters.ts: a chapter, or a transition between the two chapters around it. */
export type TimelineEntry = ChapterDef | TransitionEntry;

/** The clock part of FrameCtx, shared by all chapters in a frame. */
type FrameClock = Pick<FrameCtx, 'time' | 'dt' | 'progress' | 'velocity'>;

const isTransition = (e: TimelineEntry): e is TransitionEntry => 'transition' in e;

/* ---------------------------------------------------------------------------------------------- */

class SharedPool {
  private readonly map = new Map<string, { value: Disposable; refs: number }>();

  acquire<T extends Disposable>(key: string, create: () => T): T {
    let e = this.map.get(key);
    if (!e) { e = { value: create(), refs: 0 }; this.map.set(key, e); }
    e.refs++;
    return e.value as T;
  }

  release(key: string): void {
    const e = this.map.get(key);
    if (!e || --e.refs > 0) return;
    e.value.dispose();
    this.map.delete(key);
  }
}

type SlotState = 'idle' | 'loading' | 'ready' | 'failed';

/** Runtime state of one chapter: DOM section, lazily built instance, its loader and layers. */
class ChapterSlot {
  state: SlotState = 'idle';
  instance: ChapterInstance | null = null;
  text: TextTrack | null = null;
  vitrine: VitrineLayer | null = null;
  readonly frame: FrameCtx;
  readonly post: PostParams = resetPost({ ...DEFAULT_POST, lift: [0, 0, 0], gain: [1, 1, 1] });
  private assets: Assets | null = null;
  private sharedKeys: string[] = [];
  private loading: Promise<void> | null = null;
  private wantUnload = false;
  private domOpacity = -1;

  constructor(readonly def: ChapterDef, readonly index: number, readonly section: HTMLElement, private readonly d: Director) {
    this.frame = {
      time: 0, dt: 0, progress: 0, local: 0, enter: 1, exit: 0, presence: 0, velocity: 0,
      viewport: d.engine.viewport, deterministic: d.params.deterministic,
      post: this.post, nav: def.nav ?? 'light',
    };
  }

  load(): Promise<void> {
    this.wantUnload = false;
    if (this.loading) return this.loading;
    this.state = 'loading';
    this.section.dataset['state'] = 'loading';
    this.loading = this.build().then(
      () => {
        this.state = 'ready';
        this.section.dataset['state'] = 'ready';
        if (this.wantUnload) this.unload();
      },
      err => {
        this.state = 'failed';
        this.section.dataset['state'] = 'failed';
        console.error(`[chapter ${this.def.id}] failed to load`, err);
      },
    );
    return this.loading;
  }

  private async build(): Promise<void> {
    const d = this.d;
    const factory = await this.def.load();
    this.assets = new Assets(d.engine.renderer);
    this.text = new TextTrack(this.section);
    const ctx: ChapterContext = {
      id: this.def.id,
      renderer: d.engine.renderer,
      params: d.params,
      section: this.section,
      text: this.text,
      assets: this.assets,
      chrome: d.chrome,
      viewport: d.engine.viewport,
      vitrine: () => {
        if (!this.vitrine) {
          this.vitrine = new VitrineLayer(d.vitrineRoot, this.def.id);
          this.vitrine.setSize(d.engine.viewport.width, d.engine.viewport.height);
          this.vitrine.setOpacity(0);
        }
        return this.vitrine;
      },
      shared: (key, create) => {
        this.sharedKeys.push(key);
        return d.shared.acquire(key, create);
      },
    };
    const inst = await factory(ctx);
    this.instance = inst;
    inst.resize?.(d.engine.viewport);
    await Promise.all([inst.ready, this.assets.ready()]);
    await d.engine.renderer.compileAsync(inst.scene, inst.camera);
  }

  /** Release everything; the slot can be loaded again later. */
  unload(): void {
    if (this.state === 'loading') { this.wantUnload = true; return; }
    if (this.state === 'idle') return;
    this.instance?.dispose();
    this.instance = null;
    this.text?.dispose();
    this.text = null;
    this.vitrine?.dispose();
    this.vitrine = null;
    this.assets?.dispose();
    this.assets = null;
    for (const k of this.sharedKeys) this.d.shared.release(k);
    this.sharedKeys = [];
    this.loading = null;
    this.state = 'idle';
    this.section.dataset['state'] = 'idle';
    this.setDom(0);
  }

  get ready(): boolean {
    return this.state === 'ready' && this.instance !== null;
  }

  /** Advance the chapter. `presence` = DOM/vitrine opacity the director applies right after. */
  update(local: number, enter: number, exit: number, presence: number, clock: FrameClock): void {
    const f = this.frame;
    f.time = clock.time; f.dt = clock.dt; f.progress = clock.progress; f.velocity = clock.velocity;
    f.local = local; f.enter = enter; f.exit = exit; f.presence = this.ready ? presence : 0;
    resetPost(this.post);
    f.nav = this.def.nav ?? 'light';
    this.instance?.update(local, f);
    this.text?.seek(local);
    this.setDom(f.presence);
  }

  render(target: WebGLRenderTarget): void {
    const r = this.d.engine.renderer;
    const inst = this.instance;
    if (!inst) {
      r.setRenderTarget(target);
      r.clear();
      return;
    }
    if (inst.render) inst.render(r, target, this.frame);
    else {
      r.setRenderTarget(target);
      r.clear();
      r.render(inst.scene, inst.camera);
    }
  }

  /** DOM text + vitrine opacity (0 hides the section from layout/a11y via visibility). */
  setDom(a: number): void {
    if (a !== this.domOpacity) {
      this.domOpacity = a;
      const s = this.section.style;
      s.opacity = a >= 0.999 ? '' : a.toFixed(3);
      s.visibility = a <= 0.001 ? 'hidden' : 'visible';
      this.section.toggleAttribute('inert', a < 0.5);
    }
    this.vitrine?.setOpacity(a);
  }

  /** CSS clip-path on the DOM text + vitrine layer (transition masks); null clears it. */
  setClip(clip: string | null): void {
    const v = clip ?? '';
    if (this.section.style.clipPath !== v) this.section.style.clipPath = v;
    if (this.vitrine && this.vitrine.element.style.clipPath !== v) this.vitrine.element.style.clipPath = v;
  }

  renderVitrine(): void {
    if (this.vitrine && this.instance) this.vitrine.render(this.instance.camera);
  }
}

/* ---------------------------------------------------------------------------------------------- */

interface ChapterSegment { kind: 'chapter'; id: string; start: number; end: number; slot: ChapterSlot }
interface TransitionSegment {
  kind: 'transition'; id: string; start: number; end: number;
  from: ChapterSlot; to: ChapterSlot; def: TransitionDef; material: ShaderMaterial | null;
}
export type Segment = ChapterSegment | TransitionSegment;

const COMPOSITE_HEAD = /* glsl */`
  uniform sampler2D tA, tB; uniform float uT, uAspect, uTime; uniform vec2 uRes;
  varying vec2 vUv;
  vec3 getA(vec2 uv){ return texture2D(tA, uv).rgb; }
  vec3 getB(vec2 uv){ return texture2D(tB, uv).rgb; }
`;

export interface DirectorOptions {
  engine: Engine;
  entries: readonly TimelineEntry[];
  params: Params;
  textRoot: HTMLElement;
  vitrineRoot: HTMLElement;
  nav: HTMLElement;
  /** Replace every transition (dev try-out, ?tx=). */
  transitionOverride?: TransitionDef | null;
}

/**
 * Maps global progress → segment, keeps a window of chapters alive around it, renders the active
 * chapter (or the A/B composite of a transition), applies post, drives DOM text and vitrines.
 */
export class Director {
  readonly engine: Engine;
  readonly params: Params;
  readonly segments: Segment[] = [];
  readonly slots: ChapterSlot[] = [];
  /** Total scroll length in vh. */
  readonly totalVh: number;
  readonly shared = new SharedPool();
  readonly vitrineRoot: HTMLElement;
  readonly chrome: { nav: HTMLElement };
  private readonly quad = new FullScreenQuad();
  private readonly post: PostParams = resetPost({ ...DEFAULT_POST, lift: [0, 0, 0], gain: [1, 1, 1] });
  private current: Segment | null = null;
  private seed = 0;
  private lastT = 0;

  constructor(o: DirectorOptions) {
    this.engine = o.engine;
    this.params = o.params;
    this.vitrineRoot = o.vitrineRoot;
    this.chrome = { nav: o.nav };
    let vh = 0;
    let prev: ChapterSlot | null = null;
    let pending: TransitionEntry | null = null;
    for (const e of o.entries) {
      if (isTransition(e)) {
        if (!prev || pending) throw new Error('chapters.ts: a transition must sit between two chapters');
        pending = e;
        continue;
      }
      if (this.slots.some(s => s.def.id === e.id)) throw new Error(`chapters.ts: duplicate chapter id "${e.id}"`);
      const section = document.createElement('section');
      section.dataset['chapter'] = e.id;
      section.className = 'chapter';
      section.setAttribute('aria-label', e.title);
      section.innerHTML = e.html;
      section.dataset['state'] = 'idle';
      o.textRoot.appendChild(section);
      const slot = new ChapterSlot(e, this.slots.length, section, this);
      slot.setDom(0);
      if (pending && prev) {
        const def = o.transitionOverride ?? pending.transition;
        this.segments.push({
          kind: 'transition', id: pending.id ?? `${prev.def.id}--${e.id}`, start: vh, end: vh + pending.length,
          from: prev, to: slot, def, material: null,
        });
        vh += pending.length;
        pending = null;
      }
      this.segments.push({ kind: 'chapter', id: e.id, start: vh, end: vh + e.length, slot });
      vh += e.length;
      this.slots.push(slot);
      prev = slot;
    }
    if (pending) throw new Error('chapters.ts: trailing transition without a target chapter');
    this.totalVh = vh;
  }

  /** Global progress of a segment-local position (for ?ch=&cp= and the debug bar). */
  progressOf(id: string, local: number): number | null {
    const s = this.segments.find(x => x.id === id);
    if (!s) return null;
    // keep strictly inside the segment so boundaries resolve to the requested one
    const v = s.start + (s.end - s.start) * clamp(local, 0.0001, 0.9999);
    return v / this.totalVh;
  }

  locate(p: number): { seg: Segment; t: number } {
    const v = clamp(p) * this.totalVh;
    let seg = this.segments[this.segments.length - 1]!;
    for (const s of this.segments) if (v < s.end) { seg = s; break; }
    return { seg, t: clamp((v - seg.start) / (seg.end - seg.start)) };
  }

  /** Chapters the segment needs right now (render set). */
  private needs(seg: Segment): ChapterSlot[] {
    return seg.kind === 'chapter' ? [seg.slot] : [seg.from, seg.to];
  }

  /** Keep a window [first-1, last+2] of chapters loaded; load in priority order, one at a time. */
  private schedule(seg: Segment): void {
    const need = this.needs(seg);
    const lo = need[0]!.index, hi = need[need.length - 1]!.index;
    const order = [...need.map(s => s.index), hi + 1, lo - 1, hi + 2].filter(i => i >= 0 && i < this.slots.length);
    for (const s of this.slots) if (s.index < lo - 1 || s.index > hi + 2) s.unload();
    const next = order.map(i => this.slots[i]!).find(s => s.state === 'idle');
    if (next && !this.slots.some(s => s.state === 'loading')) void next.load();
  }

  /** Resolves when everything the given progress needs is built, loaded and compiled. */
  async whenReady(p: number): Promise<void> {
    const { seg } = this.locate(p);
    this.schedule(seg);
    await Promise.all(this.needs(seg).map(s => s.load()));
  }

  resize(): void {
    const vp = this.engine.viewport;
    for (const s of this.slots) {
      if (s.instance) s.instance.resize?.(vp);
      s.vitrine?.setSize(vp.width, vp.height);
    }
  }

  get active(): { id: string; t: number } | null {
    return this.current ? { id: this.current.id, t: this.lastT } : null;
  }

  /** One frame: update active chapters, render, post, DOM. */
  frame(p: number, time: number, dt: number, velocity: number): void {
    const { seg, t } = this.locate(p);
    if (seg !== this.current) {
      // hide whatever is no longer part of the frame
      const keep = new Set(this.needs(seg));
      if (this.current) {
        for (const s of this.needs(this.current)) {
          s.setClip(null);
          if (!keep.has(s)) s.setDom(0);
        }
      }
      this.current = seg;
    }
    this.lastT = t;
    this.schedule(seg);
    const clock: FrameClock = { time, dt, progress: p, velocity };
    const r = this.engine.renderer;
    const out = this.engine.post.scene;
    let navDark: boolean;

    if (seg.kind === 'chapter') {
      const s = seg.slot;
      s.update(t, 1, 0, 1, clock);
      s.render(out);
      Object.assign(this.post, s.post);
      s.renderVitrine();
      navDark = s.frame.nav === 'dark';
    } else {
      const { from: a, to: b, def } = seg;
      const vp = this.engine.viewport;
      const [da, db] = transitionDom(def, t);
      b.setClip(def.clipB?.(t, vp.width / vp.height) ?? null);
      a.update(1, 1, t, da, clock);
      b.update(0, t, 0, db, clock);
      const w = transitionWeight(def, t);
      if (a.ready && b.ready) {
        const [ta, tb] = this.engine.transitionTargets();
        a.render(ta);
        b.render(tb);
        const m = (seg.material ??= this.compile(def));
        const u = m.uniforms;
        u['tA']!.value = ta.texture;
        u['tB']!.value = tb.texture;
        u['uT']!.value = t;
        u['uTime']!.value = time;
        u['uAspect']!.value = vp.width / vp.height;
        u['uRes']!.value.set(this.engine.bufferWidth, this.engine.bufferHeight);
        mixPost(this.post, a.post, b.post, w);
        def.update?.(t, u, this.post, b.frame);
        this.quad.material = m;
        r.setRenderTarget(out);
        this.quad.render(r);
      } else {
        // one side still loading: show whichever exists rather than a black hole
        const s = b.ready ? b : a;
        s.render(out);
        Object.assign(this.post, s.post);
      }
      a.renderVitrine();
      b.renderVitrine();
      navDark = (w < 0.5 ? a : b).frame.nav === 'dark';
    }

    this.seed = this.params.deterministic ? 0.37 : (this.seed + 0.6180339) % 1;
    this.engine.post.render(this.post, this.seed);
    const nav = this.chrome.nav;
    if (nav.classList.contains('ink') !== navDark) nav.classList.toggle('ink', navDark);
  }

  private compile(def: TransitionDef): ShaderMaterial {
    const uniforms: Record<string, IUniform> = {
      tA: { value: null }, tB: { value: null }, uT: { value: 0 }, uTime: { value: 0 }, uAspect: { value: 1 },
      uRes: { value: new Vector2(1, 1) },
      ...def.uniforms,
    };
    return new ShaderMaterial({
      uniforms,
      vertexShader: QUAD_VS,
      fragmentShader: `${COMPOSITE_HEAD}\n${def.glsl}\nvoid main(){ gl_FragColor = vec4(transition(vUv), 1.0); }`,
      depthTest: false,
      depthWrite: false,
    });
  }
}
