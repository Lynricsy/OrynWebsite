import { gsap } from 'gsap';
import { mountDebugBar } from './debug';
import { Director, type TimelineEntry } from './director';
import { Engine, hasWebGL2 } from './engine';
import { readParams } from './params';
import { Scroll } from './scroll';
import { mountStatic } from './static';
import { dive, flash, mask, type TransitionDef } from './transitions';

/** Handle exposed on window.__oryn for capture scripts and the console. */
export interface OrynHandle {
  director: Director;
  scroll: Scroll;
  /** Resolves after the first frames at the requested position are on screen. */
  ready: Promise<void>;
  seek(p: number): void;
  seekChapter(id: string, local: number): void;
}

declare global {
  interface Window {
    __oryn?: OrynHandle;
    __ready?: boolean;
  }
}

const byId = <T extends HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`index.html is missing #${id}`);
  return el as T;
};

const TX: Record<string, () => TransitionDef> = {
  flash: () => flash(),
  mask: () => mask({ shape: 'circle' }),
  slit: () => mask({ shape: 'slit' }),
  dive: () => dive(),
};

function markReady(): void {
  window.__ready = true;
  document.documentElement.dataset['ready'] = '1';
}

/** Mount the whole site from the registry. */
export async function boot(entries: readonly TimelineEntry[]): Promise<void> {
  const params = readParams();
  const root = document.documentElement;
  if (params.notext) root.classList.add('notext');
  const textRoot = byId('chapters');

  const goStatic = params.forceStatic || params.reducedMotion || !hasWebGL2();
  let engine: Engine | null = null;
  if (!goStatic) {
    try {
      engine = new Engine(byId<HTMLCanvasElement>('gl'), params.deterministic);
    } catch (err) {
      console.warn('[engine] WebGL unavailable, static fallback', err);
    }
  }
  if (!engine) {
    mountStatic(entries, textRoot);
    markReady();
    return;
  }

  if (params.deterministic) history.scrollRestoration = 'manual';
  const director = new Director({
    engine,
    entries,
    params,
    textRoot,
    vitrineRoot: byId('vitrines'),
    nav: byId('site-nav'),
    transitionOverride: params.tx ? TX[params.tx]?.() ?? null : null,
  });
  const scroll = new Scroll({ spacer: byId('story'), totalVh: director.totalVh, smooth: !params.deterministic });

  let fixed: number | null = params.p;
  if (fixed === null && params.ch !== null) {
    fixed = director.progressOf(params.ch, params.cp);
    if (fixed === null) console.warn(`[engine] ?ch=${params.ch}: no such chapter/transition`);
  }
  if (fixed === null && params.t !== null) fixed = 0;
  if (fixed !== null) scroll.scrollTo(fixed, true);
  const progress = () => fixed ?? scroll.progress;

  // <a data-goto="<segment id>:<local>"> glides to a chapter/transition position (e.g. "hero:0.6")
  root.addEventListener('click', e => {
    const a = (e.target as Element | null)?.closest<HTMLElement>('[data-goto]');
    if (!a) return;
    const [id = '', local = '0'] = (a.dataset['goto'] ?? '').split(':');
    const p = director.progressOf(id, parseFloat(local));
    if (p === null) return;
    e.preventDefault();
    scroll.scrollTo(p);
  });

  /*
   * CSS3D 浮层的命中测试在部分机位下会失效（Chromium 对 preserve-3d 里的元素打不中，点击落到画布上，
   * 实测 assistant 章确认卡的「是 / 否」）。点击落在画布上时，按屏幕矩形找到浮层里可见的按钮/链接代为触发。
   */
  const canvas = byId<HTMLCanvasElement>('gl');
  const vitrines = byId('vitrines');
  /** 累乘到 #vitrines 为止的不透明度：淡入/淡出中的浮层（如半透明父层）不应被代点 */
  const shownOpacity = (el: HTMLElement): number => {
    let o = 1;
    for (let e: HTMLElement | null = el; e && e !== vitrines; e = e.parentElement) o *= Number(getComputedStyle(e).opacity);
    return o;
  };
  const controlAt = (x: number, y: number): HTMLElement | null => {
    let best: HTMLElement | null = null;
    let bestArea = Infinity;
    for (const el of vitrines.querySelectorAll<HTMLElement>('.vitrine a, .vitrine button')) {
      const r = el.getBoundingClientRect();
      if (!r.width || x < r.left || x > r.right || y < r.top || y > r.bottom) continue;
      if (el.closest('[inert]') || (el as HTMLButtonElement).disabled || getComputedStyle(el).visibility !== 'visible') continue;
      if (shownOpacity(el) < 0.5) continue;
      const area = r.width * r.height;
      if (area < bestArea) { best = el; bestArea = area; }
    }
    return best;
  };
  canvas.addEventListener('click', e => controlAt(e.clientX, e.clientY)?.click());
  let hoverQueued = false;
  canvas.addEventListener('pointermove', e => {
    if (hoverQueued) return;
    hoverQueued = true;
    requestAnimationFrame(() => {
      hoverQueued = false;
      canvas.style.cursor = controlAt(e.clientX, e.clientY) ? 'pointer' : '';
    });
  });

  const debugTick = params.debug ? mountDebugBar(director, scroll) : null;

  /* render loop on the GSAP ticker (shared with Lenis + ScrollTrigger) */
  let last = performance.now() / 1000;
  let lastP = progress();
  let velocity = 0;
  let visible = true;
  let staticFrames = 0;
  const tick = () => {
    const now = performance.now() / 1000;
    const dt = Math.min(0.1, now - last);
    last = now;
    const p = progress();
    if (dt > 0) velocity += ((p - lastP) / dt - velocity) * Math.min(1, dt * 8);
    lastP = p;
    if (!visible) return;
    // deterministic shots: render a few settled frames, then stop burning the (software) GPU
    if (params.deterministic && staticFrames > 4) return;
    director.frame(p, params.deterministic ? params.time : now, params.deterministic ? 0 : dt, velocity);
    if (params.deterministic) staticFrames++;
    debugTick?.();
  };

  const io = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; }, { rootMargin: '100px' });
  io.observe(byId('story'));

  addEventListener('resize', () => {
    engine.resize();
    director.resize();
    scroll.refresh();
    staticFrames = 0;
  });

  const { promise: ready, resolve } = Promise.withResolvers<void>();
  window.__oryn = {
    director,
    scroll,
    ready,
    seek: p => { fixed = params.deterministic ? p : null; scroll.scrollTo(p, true); staticFrames = 0; },
    seekChapter: (id, local) => {
      const p = director.progressOf(id, local);
      if (p !== null) window.__oryn?.seek(p);
    },
  };

  await document.fonts.ready;
  await director.whenReady(progress());
  gsap.ticker.add(tick);
  // two presented frames after everything needed is compiled
  let n = 0;
  const settle = () => {
    if (++n < 3) return;
    gsap.ticker.remove(settle);
    markReady();
    resolve();
  };
  gsap.ticker.add(settle);
}
