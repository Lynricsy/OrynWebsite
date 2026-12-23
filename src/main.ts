/**
 * 主循环。滚动是原生的：不劫持滚轮，不改速度。画布跟随一个很短的弹簧，只抹平滚轮的台阶；
 * 与 DOM 对齐的物体每帧直接读元素位置，所以不会拖后。
 */
import { CLIPS, cutAt, type Realm, type Span } from './film';
import { eclipseIntro, keys } from './story';
import { mountBoard } from './ui/board';
import { mountCopy } from './ui/copy';
import { mountDesk } from './ui/desk';
import { $, Spring, clamp, line, poke, poked, ramp, still, type Frame, type Play } from './ui/dom';
import { mountGate } from './ui/gate';
import { mountIndex } from './ui/index-list';
import { mountLive } from './ui/live';
import { mountMoon } from './ui/moon';
import { mountNight } from './ui/night';
import { mountReach } from './ui/reach';
import { mountRise } from './ui/rise';
import { mountRun } from './ui/run';
import { mountSync } from './ui/sync';
import { mountThreads } from './ui/threads';
import { mountMemory } from './ui/memory';
import { mountRoom } from './ui/room';
import { mountSchedule } from './ui/schedule';
import { mountGuard } from './ui/guard';
import { mountShip } from './ui/ship';
import { mountPlan } from './ui/plan';
import { mountAway } from './ui/away';
import { mountPreview } from './ui/preview';
import { mountReview } from './ui/review';
import { Engine, type Post } from './world/engine';
import { addRipple, flatShot } from './world/flat-shot';
import { mixWorld, unprojectWater, type View, type World } from './world/state';

const FRAGS = import.meta.glob<string>('./world/realms/*.frag', { query: '?raw', import: 'default' });
const loadRealm = (name: string): Promise<string> => FRAGS[`./world/realms/${name}.frag`]!();

/** ?shot：固定分辨率、冻结时钟，只在画面变化时绘制（截图与视觉回归用）；?intro=秒 冻结开场的某一刻 */
const query = new URLSearchParams(location.search);
const shot = query.has('shot');
const root = document.documentElement;
const view: View = { w: root.clientWidth, h: innerHeight };
const nav = $('#nav');

const plays: Record<Realm, Play> = {
  hall: mountLive(), rig: mountRun(), lock: mountDesk(), field: mountRise(), orbit: mountNight(),
  studio: mountBoard(), strand: mountSync(), storm: mountGate(), atlas: mountIndex(),
  abyss: mountMemory(), stage: mountRoom(), tower: mountSchedule(), gorge: mountGuard(), pad: mountShip(),
  bridge: mountPlan(), train: mountAway(), cinema: mountPreview(), stele: mountReview(),
};
mountCopy(); mountReach();
const splash = (x: number, z: number, power: number): void => { if (!shot && !still.matches) addRipple(x, z, clock(), power); };
const threads = mountThreads(at => { if (at) splash(at.x, at.z, 1.4); });
const moon = mountMoon();
const heroCopy = $('.hero-copy');
const flyLine = $('#fly-line');

let engine: Engine | null = null;
try {
  engine = new Engine($<HTMLCanvasElement>('#sky'), loadRealm, poke, shot ? 1 : null);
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
  poke();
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

/** 眼前与前后各一段的场景：提前取着色器，滚到时已经编译好 */
function upcoming(y: number): string[] {
  const i = CLIPS.findLastIndex(c => chapter(c.section).top - view.h <= y);
  return CLIPS.slice(Math.max(0, i - 1), i + 3).map(c => c.name);
}

/* ---------- 循环 ---------- */
let last = performance.now(), idle = 0, odd = false, quiet = 0, opened0 = Infinity;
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
  const raw = (nowMs - last) / 1000, dt = Math.min(raw, shot ? 0.4 : 0.05);
  last = nowMs;
  const y = scrollY;
  if (Math.abs(y - lag.to) > view.h * 2.5) lag.x = y;          // 锚点跳转：直接到位，不穿越全站
  const moved = y !== lag.to || Math.abs(lag.x - y) > 0.3;
  lag.to = y;
  const sy = shot ? (lag.x = y) : lag.step(dt);

  const at = (id: string, s = y): number => { const c = chapter(id); return (s - c.from) / (c.to - c.from); };
  const info = (id: string): Frame => {
    const c = chapter(id);
    return { p: clamp(at(id)), lag: at(id, sy), seen: clamp((Math.min(c.end, y + view.h) - Math.max(c.top, y)) / view.h), dt, now: clock() };
  };
  for (const k in plays) { const play = plays[k as Realm]; play.frame?.(info(play.section)); }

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
  line(flyLine, at('top', sy), 0.44, 0.74);

  const th = chapter('threads');
  let w = worldAt(sy);
  if (sy < view.h && intro < INTRO) w = eclipseIntro(w, intro / INTRO);
  const weight = sy > chapter('ship').from && sy < chapter('rise').to ? 1 : 0;
  const presence = ramp(sy, th.top - view.h * 0.12, th.top + view.h * 0.1) * (1 - ramp(sy, th.to + view.h * 0.02, th.to + view.h * 0.25));
  w = threads(w, view, info('threads'), weight, presence);
  const dep = chapter('deploy').top, rising = ramp(sy, dep - view.h * 0.45, dep - view.h * 0.05);
  w = moon(w, view, info('top'), rising || 1 - ramp(at('top', sy), 0.02, 0.13), intro >= INTRO && !rising);

  const cut = cutAt(sy, view.h, view.w / view.h, chapter, plays, () => flatShot(w, clock()), () => flatPost(sy < view.h ? intro / INTRO : 1), still.matches);
  const t = cut.wipe?.t ?? 0;
  for (const [s, seen] of [[cut.first, 1 - t], [cut.second, t]] as const) if (s && s.realm !== 'flat') plays[s.realm as Realm].place?.(s, view, seen);

  // 静止几秒后降到半帧率：水还在动，风扇不转
  const active = poked() || moved;
  idle = active ? 0 : idle + dt;
  odd = !odd;
  if (shot || still.matches) {
    // 时钟冻结时，画面稳定后就停笔
    quiet = active ? 0 : quiet + 1;
    if (quiet > (shot ? 4 : 40)) return;
  } else if (idle > 3 && intro > INTRO && odd) return;
  if (intro > INTRO) engine.measure(raw);
  for (const name of upcoming(sy)) engine.warm(name);
  if (engine.tooSlow) { goStatic(); return; }
  engine.draw(cut.first, clock(), cut.post, cut.second, cut.wipe);
  current = (cut.second && cut.wipe!.t > 0.5 ? cut.second : cut.first).realm === 'flat' ? w : null;
}

function flatPost(intro: number): Partial<Post> {
  return { bloom: 0.17 + 0.22 * (1 - ramp(intro, 0.3, 0.75)), vignette: 0.32, black: 1 - ramp(intro, 0.02, 0.2) };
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

$('#sky').addEventListener('webglcontextrestored', poke);
new ResizeObserver(layout).observe($('#main'));
addEventListener('resize', layout);
still.addEventListener('change', poke);
// 任何操作都可能改变画面
for (const e of ['click', 'input', 'keydown']) addEventListener(e, poke);
layout();
// 首屏的着色器到了才开场，否则前半段动画会放给黑屏看
void Promise.all([document.fonts.ready, loadRealm('flat').catch(() => {})]).then(() => {
  layout();
  requestAnimationFrame(t => { last = t; opened0 = t / 1000; frame(t); root.dataset['ready'] = '1'; });
});
