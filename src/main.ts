/**
 * 主循环。滚动是原生的：不劫持滚轮，不改速度。画布跟随一个很短的弹簧，只抹平滚轮的台阶；
 * 与 DOM 对齐的物体每帧直接读元素位置，所以不会拖后。
 */
import { cutAt, type Span } from './film';
import { eclipseIntro, keys, lifeSpots, portrait } from './story';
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
import { bindPanel, openBy } from './ui/window';
import { Engine, type Post, type Shot } from './world/engine';
import { addRipple, flatShot } from './world/flat-shot';
import { mixWorld, unprojectWater, type View, type World } from './world/state';
import fieldFrag from './world/realms/field.frag?raw';
import flatFrag from './world/realms/flat.frag?raw';
import hallFrag from './world/realms/hall.frag?raw';
import orbitFrag from './world/realms/orbit.frag?raw';
import stormFrag from './world/realms/storm.frag?raw';

/** ?shot：固定分辨率、冻结时钟，只在画面变化时绘制（截图与视觉回归用）；?intro=秒 冻结开场的某一刻 */
const query = new URLSearchParams(location.search);
const shot = query.has('shot');
const root = document.documentElement;
const view: View = { w: root.clientWidth, h: innerHeight };
const nav = $('#nav');

mountBoard(); mountSync(); mountIndex(); mountCopy();
const live = mountLive(), desk = mountDesk(), run = mountRun(), night = mountNight(), gate = mountGate();
const threads = mountThreads(at => {
  dirty = true;                                                // 时钟冻结时画面可能已停笔，叫醒它
  if (at && !shot && !still.matches) addRipple(at.x, at.z, clock(), 1.4);
});
const lifeTags = [...document.querySelectorAll<HTMLElement>('#lives-tags article')];
const heroCopy = $('.hero-copy');
const nightText = $('#night .head p');
const vaultParts = [$('#vault .head'), gate.parentElement!];
/** 场景里的字幕：章节进度落在窗口内时出现 */
const LINES: [HTMLElement, string, number, number][] = [
  [$('#fly-line'), 'top', 0.44, 0.74],
  [$('#rise-a'), 'rise', 0.02, 0.2], [$('#rise-b'), 'rise', 0.32, 0.56], [$('#rise-c'), 'rise', 0.84, 2],
];

let engine: Engine | null = null;
try {
  engine = new Engine($<HTMLCanvasElement>('#sky'), { flat: flatFrag, hall: hallFrag, field: fieldFrag, orbit: orbitFrag, storm: stormFrag }, shot ? 1 : null);
} catch (err) {
  console.warn('改用静态画面：', err);
  goStatic();
}
function goStatic(): void {
  engine = null;
  root.classList.add('no-gl');
  const orbs = $('#orbs');
  orbs.inert = false;
  orbs.style.opacity = '';
  heroCopy.style.opacity = '';
  heroCopy.inert = false;
  [...vaultParts, nightText].forEach(el => { el.style.opacity = ''; });
  [live, desk.el].forEach(el => { el.style.clipPath = ''; });
}

/* ---------- 版面 ---------- */
interface Chapter extends Span { id: string; el: HTMLElement; light: boolean; fadeIn: boolean; fadeOut: boolean }
let chapters: Chapter[] = [];
let stops: { y: number; world: World; path: boolean }[] = [];

function layout(): void {
  view.w = root.clientWidth; view.h = innerHeight;
  const els = [...document.querySelectorAll<HTMLElement>('main > section')];
  const light = els.map(e => e.dataset['tone'] === 'light');
  chapters = els.map((el, i) => {
    const r = el.getBoundingClientRect();
    const top = r.top + scrollY, travel = r.height - view.h, pad = Math.max(0, 0.3 * view.h - travel) / 2;
    return {
      id: el.id, el, top, end: top + r.height, from: top - (i ? pad : 0), to: top + Math.max(travel, 1) + (i ? pad : 0), light: light[i]!,
      fadeIn: i > 0 && light[i] !== light[i - 1], fadeOut: i < els.length - 1 && light[i] !== light[i + 1],
    };
  });
  stops = keys(still.matches).map(k => {
    const c = chapter(k.section);
    return { y: c.from + (c.to - c.from) * k.at, world: k.make(view), path: k.path ?? false };
  });
  engine?.resize(view);
  dirty = true;
}
function chapter(id: string): Chapter { return chapters.find(c => c.id === id)!; }

function worldAt(y: number): World {
  let i = stops.findIndex(s => s.y > y);
  if (i < 0) i = stops.length;
  if (i === 0) return stops[0]!.world;
  const a = stops[i - 1]!, b = stops[i];
  if (!b) return a.world;
  return mixWorld(a.world, b.world, a.path ? clamp((y - a.y) / (b.y - a.y)) : ramp(y, a.y, b.y));
}

/* ---------- 循环 ---------- */
let dirty = true, last = performance.now(), idle = 0, odd = false, quiet = 0, opened0 = Infinity;
let current: World | null = null;
const lag = new Spring(scrollY, scrollY, 18);
const clock = (): number => (shot || still.matches ? 12 : performance.now() / 1000);
/** 开场只在停在首屏时放一次，滚动就跳过 */
const INTRO = 4.2;
function introAt(nowMs: number): number {
  const pinned = query.get('intro');
  if (pinned !== null) return Number(pinned);
  return shot || still.matches ? INTRO : nowMs / 1000 - opened0 + (scrollY > 40 ? INTRO : 0);
}

function frame(nowMs: number): void {
  requestAnimationFrame(frame);
  const raw = (nowMs - last) / 1000, dt = Math.min(raw, 0.05);
  last = nowMs;
  const y = scrollY;
  if (Math.abs(y - lag.to) > view.h * 2.5) lag.x = y;          // 锚点跳转：直接到位，不穿越全站
  const moved = y !== lag.to || Math.abs(lag.x - y) > 0.3;
  lag.to = y;
  const sy = shot ? (lag.x = y) : lag.step(dt);

  const at = (id: string, s = y): number => { const c = chapter(id); return (s - c.from) / (c.to - c.from); };
  const info = (id: string): Frame => {
    const c = chapter(id);
    return { p: clamp(at(id)), seen: clamp((Math.min(c.end, y + view.h) - Math.max(c.top, y)) / view.h), dt, now: clock() };
  };
  run(info('steps')); night(info('night')); desk.frame(info('takeover'));

  let tone = false;
  for (const c of chapters) {
    const t = c.top - y, b = c.end - y;
    if (t <= 36 && b > 36) tone = c.light;
    if (c.fadeIn || c.fadeOut) {
      const o = (c.fadeIn ? ramp(1 - t / view.h, 0.56, 0.84) : 1) * (c.fadeOut ? ramp(b / view.h, 0.56, 0.86) : 1);
      c.el.style.opacity = o >= 1 ? '' : o.toFixed(3);
    }
  }
  nav.classList.toggle('on-light', tone);
  nav.classList.toggle('is-stuck', y > chapter('workbench').top - view.h * 0.5);

  if (!engine) return;
  const intro = introAt(nowMs);
  const away = 1 - ramp(at('top'), 0.1, 0.26);
  heroCopy.style.opacity = String(away * ramp(intro, 2.3, 3.6));
  heroCopy.style.transform = `translateY(${((1 - ramp(intro, 2.3, 3.9)) * 26 - (1 - away) * 60).toFixed(1)}px)`;
  heroCopy.inert = away < 0.5;
  nightText.style.opacity = (1 - ramp(at('night', sy), 0.84, 0.92)).toFixed(3);
  const calmed = still.matches ? 1 : ramp(at('vault', sy), 0.4, 0.54);
  vaultParts.forEach(el => { el.style.opacity = calmed.toFixed(3); });
  for (const [el, id, a, b] of LINES) {
    const p = at(id, sy), o = ramp(p, a, a + 0.07) * (1 - ramp(p, b - 0.07, b));
    el.style.opacity = o.toFixed(3);
    el.style.transform = `scale(${(0.96 + 0.08 * clamp((p - a) / (b - a))).toFixed(4)})`;
  }

  const th = chapter('threads');
  let w = worldAt(sy);
  if (sy < view.h && intro < INTRO) w = eclipseIntro(w, intro / INTRO);
  const weight = sy > chapter('steps').from && sy < chapter('rise').to ? 1 : 0;
  const presence = ramp(sy, th.top - view.h * 0.12, th.top + view.h * 0.1) * (1 - ramp(sy, th.to + view.h * 0.02, th.to + view.h * 0.25));
  w = threads(w, view, info('threads'), weight, presence);

  const cut = cutAt(sy, view.h, view.w / view.h, chapter, () => flatShot(w, clock()), () => flatPost(w, sy < view.h ? intro / INTRO : 1), still.matches);
  for (const s of [cut.first, cut.second]) if (s) align(s);
  if (!portrait(view)) lifeSpots(view).forEach(([x], i) => lifeTags[i]!.style.setProperty('--x', `${(x * view.h).toFixed(1)}px`));

  // 静止几秒后降到半帧率：水还在动，风扇不转
  idle = moved ? 0 : idle + dt;
  odd = !odd;
  if (shot || still.matches) {
    // 时钟冻结时，画面稳定后就停笔
    quiet = moved || dirty || Math.abs(lag.x - y) > 0.3 ? 0 : quiet + 1;
    if (quiet > (shot ? 4 : 40)) return;
  } else if (idle > 3 && intro > INTRO && odd) return;
  if (intro > INTRO) engine.measure(raw);
  if (engine.tooSlow) { goStatic(); return; }
  dirty = false;
  engine.draw(cut.first, clock(), cut.post, cut.second, cut.wipe);
  current = (cut.second && cut.wipe!.t > 0.5 ? cut.second : cut.first).realm === 'flat' ? w : null;
}

function flatPost(w: World, intro: number): Partial<Post> {
  const day = w.salt;
  return { bloom: 0.17 - 0.12 * day + 0.22 * (1 - ramp(intro, 0.3, 0.75)), vignette: 0.32 - 0.28 * day, black: 1 - ramp(intro, 0.02, 0.2) };
}
/** 让场景里的物体贴住 DOM */
function align(s: Shot): void {
  if (s.realm === 'hall') {
    const near = [live, desk.el].map(el => ({ el, r: el.getBoundingClientRect() })).find(({ r }) => r.bottom > -40 && r.top < view.h);
    [live, desk.el].forEach(el => { el.style.clipPath = ''; });
    if (near) bindPanel(s, view, near.el, still.matches ? 1 : openBy(near.r, view), near.el === live ? [0.35, 0.62, 0.72, 0.1] : [0.7, 0.82, 0.88, 0.22]);
  } else if (s.realm === 'storm') {
    const c = s.values['pillarC'] as number[], h = s.values['pillarH'] as number[], l = s.lens;
    gate.style.width = `${((2 * h[0]! * l.focal) / Math.max(l.pos[2] - c[2]! - h[2]!, 0.1) * view.h).toFixed(1)}px`;
  }
}

/* ---------- 水面回应指针 ---------- */
let lastDrop = 0, px = 0, py = 0;
function drop(e: PointerEvent, power: number): void {
  if (!current || !engine || still.matches) return;
  const hit = unprojectWater(current, view, e.clientX, e.clientY);
  if (hit && hit[1] > -30) addRipple(hit[0], hit[1], clock(), power);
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
  requestAnimationFrame(t => { last = t; opened0 = t / 1000; frame(t); root.dataset['ready'] = '1'; engine?.warm(); });
});
