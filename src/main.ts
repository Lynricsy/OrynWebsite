/**
 * 主循环。滚动是原生的：不劫持滚轮，不改速度。画布跟随一个很短的弹簧，只抹平滚轮的台阶；
 * 与 DOM 对齐的物体每帧直接读元素位置，所以不会拖后。
 */
import { keys, lifeSpots, portrait } from './story';
import { mountBoard } from './ui/board';
import { mountCopy } from './ui/copy';
import { mountDesk } from './ui/desk';
import { $, Spring, clamp, ramp, still, type Frame } from './ui/dom';
import { mountGate } from './ui/gate';
import { mountIndex } from './ui/index-list';
import { mountLive } from './ui/live';
import { mountNight } from './ui/night';
import { mountRun } from './ui/run';
import { mountSync } from './ui/sync';
import { mountThreads } from './ui/threads';
import { bindSlab } from './ui/window';
import { Renderer } from './world/gl';
import { mixWorld, unprojectWater, type View, type World } from './world/state';

/** ?shot：固定分辨率、冻结时钟，只在画面变化时绘制（截图与视觉回归用） */
const shot = new URLSearchParams(location.search).has('shot');
const root = document.documentElement;
const view: View = { w: root.clientWidth, h: innerHeight };
const nav = $('#nav');

mountBoard(); mountSync(); mountIndex(); mountCopy();
const live = mountLive(), desk = mountDesk(), run = mountRun(), night = mountNight(), gate = mountGate();
const threads = mountThreads(at => {
  dirty = true;                                                // 时钟冻结时画面可能已停笔，叫醒它
  if (at && !shot && !still.matches) renderer?.addRipple(at.x, at.z, clock(), 1.4);
});
const lifeTags = [...document.querySelectorAll<HTMLElement>('#lives-tags article')];

let renderer: Renderer | null = null;
try {
  renderer = new Renderer($<HTMLCanvasElement>('#sky'), shot ? 1 : null);
} catch (err) {
  console.warn('改用静态画面：', err);
  goStatic();
}
function goStatic(): void {
  renderer = null;
  root.classList.add('no-gl');
  const orbs = $('#orbs');
  orbs.inert = false;
  orbs.style.opacity = '';
  [live, desk.el, gate].forEach(el => { el.style.clipPath = ''; });
}

/* ---------- 版面 ---------- */
interface Chapter { id: string; el: HTMLElement; top: number; len: number; from: number; to: number; light: boolean; fadeIn: boolean; fadeOut: boolean }
let chapters: Chapter[] = [];
let stops: { y: number; world: World }[] = [];

function layout(): void {
  view.w = root.clientWidth; view.h = innerHeight;
  const els = [...document.querySelectorAll<HTMLElement>('main > section')];
  const light = els.map(e => e.dataset['tone'] === 'light');
  chapters = els.map((el, i) => {
    const r = el.getBoundingClientRect();
    const top = r.top + scrollY, run = r.height - view.h, pad = Math.max(0, 0.3 * view.h - run) / 2;
    return {
      id: el.id, el, top, len: r.height, from: top - (i ? pad : 0), to: top + Math.max(run, 1) + (i ? pad : 0), light: light[i]!,
      fadeIn: i > 0 && light[i] !== light[i - 1], fadeOut: i < els.length - 1 && light[i] !== light[i + 1],
    };
  });
  stops = keys.map(k => {
    const c = chapters.find(x => x.id === k.section)!;
    return { y: c.from + (c.to - c.from) * k.at, world: k.make(view) };
  });
  renderer?.resize(view);
  dirty = true;
}
const chapter = (id: string): Chapter => chapters.find(c => c.id === id)!;

function worldAt(y: number): World {
  let i = stops.findIndex(s => s.y > y);
  if (i < 0) i = stops.length;
  if (i === 0) return stops[0]!.world;
  const a = stops[i - 1]!, b = stops[i];
  if (!b) return a.world;
  return mixWorld(a.world, b.world, ramp(y, a.y, b.y));
}

/* ---------- 循环 ---------- */
let dirty = true, last = performance.now(), idle = 0, odd = false, quiet = 0;
const lag = new Spring(scrollY, scrollY, 18);
const clock = (): number => (shot || still.matches ? 12 : performance.now() / 1000);

function frame(nowMs: number): void {
  requestAnimationFrame(frame);
  const raw = (nowMs - last) / 1000, dt = Math.min(raw, 0.05);
  last = nowMs;
  const y = scrollY;
  if (Math.abs(y - lag.to) > view.h * 2.5) lag.x = y;          // 锚点跳转：直接到位，不穿越全站
  const moved = y !== lag.to || Math.abs(lag.x - y) > 0.3;
  lag.to = y;
  const sy = shot ? (lag.x = y) : lag.step(dt);

  const info = (id: string): Frame => {
    const c = chapter(id);
    const vis = Math.min(c.top + c.len, y + view.h) - Math.max(c.top, y);
    return { p: clamp((y - c.from) / (c.to - c.from)), seen: clamp(vis / view.h), dt, now: clock() };
  };
  run(info('steps')); night(info('night')); desk.frame(info('takeover'));

  let tone = false;
  for (const c of chapters) {
    const t = c.top - y, b = t + c.len;
    if (t <= 36 && b > 36) tone = c.light;
    if (c.fadeIn || c.fadeOut) {
      const o = (c.fadeIn ? ramp(1 - t / view.h, 0.56, 0.84) : 1) * (c.fadeOut ? ramp(b / view.h, 0.56, 0.86) : 1);
      c.el.style.opacity = o >= 1 ? '' : o.toFixed(3);
    }
  }
  nav.classList.toggle('on-light', tone);
  nav.classList.toggle('is-stuck', y > view.h * 0.5);

  if (!renderer) return;
  const top = chapter('top'), th = chapter('threads'), nt = chapter('night');
  let w = worldAt(sy);
  const weight = sy < top.to ? 0 : 1 - ramp(sy, nt.from - view.h * 0.7, nt.from);
  const presence = ramp(sy, th.from + (th.to - th.from) * 0.02, th.from + (th.to - th.from) * 0.18) * (1 - ramp(sy, th.to + view.h * 0.02, th.to + view.h * 0.25));
  w = threads(w, view, info('threads'), weight, presence);

  const slabOn = (el: HTMLElement) => { const r = el.getBoundingClientRect(); return r.bottom > -40 && r.top < view.h; };
  if (slabOn(live)) w = bindSlab(w, view, live, { open: opened(live), on: 1, screen: 0.05, glow: [0.35, 0.62, 0.72] });
  else if (slabOn(desk.el)) w = bindSlab(w, view, desk.el, { open: opened(desk.el), on: 1, screen: 0.10, glow: [0.7, 0.8, 0.86] });
  else if (slabOn(gate)) w = bindSlab(w, view, gate, { open: 1, on: 1, screen: 0, glow: [1, 0.78, 0.5] });

  if (!portrait(view)) lifeSpots(view).forEach(([x], i) => lifeTags[i]!.style.setProperty('--x', `${(x * view.h).toFixed(1)}px`));

  // 静止几秒后降到半帧率：水还在动，风扇不转
  idle = moved ? 0 : idle + dt;
  odd = !odd;
  const settled = Math.abs(lag.x - y) < 0.3;
  if (shot || still.matches) {
    // 时钟冻结时，画面稳定后就停笔
    quiet = moved || dirty || !settled ? 0 : quiet + 1;
    if (quiet > 40) return;
  } else if (idle > 3 && odd) return;
  renderer.measure(raw);
  if (renderer.tooSlow) { goStatic(); return; }
  dirty = false;
  renderer.draw(w, clock());
  current = w;
}
/** 窗口从一道竖线展开：进入视口下沿时是碑，走到中段时是窗 */
function opened(el: HTMLElement): number {
  if (still.matches) return 1;
  const r = el.getBoundingClientRect();
  return ramp(1 - r.top / view.h, 0.12, 0.52);
}

/* ---------- 水面回应指针 ---------- */
let current: World | null = null, lastDrop = 0, px = 0, py = 0;
function drop(e: PointerEvent, power: number): void {
  if (!current || !renderer || still.matches) return;
  const hit = unprojectWater(current, view, e.clientX, e.clientY);
  if (hit && hit[1] > -30) renderer.addRipple(hit[0], hit[1], clock(), power);
}
addEventListener('pointermove', e => {
  if (e.pointerType !== 'mouse') return;
  const far = Math.hypot(e.clientX - px, e.clientY - py);
  if (far < 90 || e.timeStamp - lastDrop < 260) return;
  px = e.clientX; py = e.clientY; lastDrop = e.timeStamp;
  drop(e, 0.45);
}, { passive: true });
addEventListener('pointerdown', e => { if (!(e.target as Element).closest('a,button,input,label')) drop(e, 1.5); }, { passive: true });

$('#sky').addEventListener('webglcontextrestored', () => { dirty = true; });
new ResizeObserver(layout).observe($('#main'));
addEventListener('resize', layout);
still.addEventListener('change', () => { dirty = true; });
layout();
void document.fonts.ready.then(() => {
  layout();
  requestAnimationFrame(t => { last = t; frame(t); root.dataset['ready'] = '1'; });
});
