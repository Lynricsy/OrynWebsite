/**
 * 功能索引就是一张星图：一条功能一颗星，一组一片星座。
 * 状态只有三样：搜索结果、读到哪一组、正看着哪一颗；星的明暗、连线、镜头和列表都由它们算出来。
 * Ctrl/⌘ K 从任何位置跳到搜索框。
 */
import type { Lens } from '../world/engine';
import { toScreen, type Spot } from '../world/lens';
import * as atlas from '../world/realms/atlas';
import type { View } from '../world/state';
import { $, Spring, clamp, poke, ramp, still, type Play } from './dom';
import { GROUPS } from './index-data';
import { reach, type At } from './reach';

const { STARS, LINES, CENTERS } = atlas;
const DOC = 'https://github.com/Lynricsy/Oryn/blob/main/docs/features.md#';
const ALL = STARS.map((_, i) => i);
const FLY = 3;

interface Link { a: number; b: number; glow: Spring; grow: Spring }

/** 把命中的星连起来：总是接上离已连部分最近的那颗 */
function chain(ids: number[]): [number, number][] {
  const done = ids.slice(0, 1), rest = ids.slice(1), out: [number, number][] = [];
  while (rest.length) {
    let best: [number, number, number] = [Infinity, 0, 0];
    for (const a of done) for (const b of rest) {
      const p = STARS[a]!.at, q = STARS[b]!.at, d = Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
      if (d < best[0]) best = [d, a, b];
    }
    out.push([best[1], best[2]]);
    done.push(best[2]);
    rest.splice(rest.indexOf(best[2]), 1);
  }
  return out;
}

export function mountIndex(): Play {
  const root = $('#everything'), host = $('#index'), q = $<HTMLInputElement>('#q'), empty = $('#index-empty');
  const map = $('#starmap'), tags = $('#star-tags'), say = $('#star-say'), tabs = $('#index-tabs'), bar = $('.finder-bar', root);
  const items = GROUPS.flatMap(g => g.items.map(i => ({ ...i, key: `${g.title} ${i.name} ${i.text} ${i.more ?? ''}`.toLowerCase() })));
  host.innerHTML = GROUPS.map(g => `<section><h3>${g.title}</h3><ul>${g.items.map(i => `<li><a href="${DOC}${i.anchor}"><b>${i.name}</b><span>${i.text}</span></a></li>`).join('')}</ul></section>`).join('');
  tabs.innerHTML = GROUPS.map(g => `<button type="button">${g.title}</button>`).join('');
  tags.innerHTML = GROUPS.map(g => `<button class="fig-tag" type="button" tabindex="-1">${g.title}</button>`).join('') + items.map(i => `<span class="star-tag"><b>${i.name}</b><i>${i.text}</i></span>`).join('');
  const rows = [...host.querySelectorAll<HTMLElement>('li')], links = rows.map(r => $<HTMLAnchorElement>('a', r));
  const parts = [...host.querySelectorAll('section')], fading = [...host.querySelectorAll<HTMLElement>('h3, li')];
  const tabEls = [...tabs.children] as HTMLElement[], figTags = [...tags.querySelectorAll<HTMLElement>('.fig-tag')], starTags = [...tags.querySelectorAll<HTMLElement>('.star-tag')];

  /* ---------- 状态 ---------- */
  let hits: number[] | null = null;       // null：没在搜索
  let reading = -1;                       // 读到哪一组；-1 是全景
  let fromList = -1, fromSky = -1;        // 列表与星空各自指着的那颗
  let dirty = true;
  const lit = STARS.map(() => new Spring(1, 1, 7)), heat = STARS.map(() => new Spring(0, 0, 7));
  const wires = new Map<string, Link>();
  const gas = new Spring(1, 1, 3), hero = new Spring(0, 0, 3.2), wake = new Spring(1, 1, 1.1);
  const cam = { x: new Spring(0, 0, FLY), y: new Spring(0, 0, FLY), z: new Spring(0, 0, FLY), far: new Spring(3, 3, FLY), yaw: new Spring(0, 0, FLY), pitch: new Spring(0, 0, FLY), sx: new Spring(0, 0, FLY), sy: new Spring(0, 0, FLY) };
  const turn = new Spring(0, 0, 4), tilt = new Spring(0, 0, 4), drift = new Spring(0, 0, 6);
  let heroStar = 0, leave = 0, now = 0, framed = '', placed = false, marked = -1;

  const wire = (a: number, b: number): Link => {
    const k = a < b ? `${a}-${b}` : `${b}-${a}`;
    let w = wires.get(k);
    if (!w) wires.set(k, w = { a, b, glow: new Spring(0, 0, 6), grow: new Spring(0, 1, 4) });
    return w;
  };

  /** 状态 → 星、连线与文字的目标 */
  function settle(): void {
    const hot = fromSky >= 0 ? fromSky : fromList, single = hits?.length === 1 ? hits[0]! : -1;
    const hotGroup = hot >= 0 ? STARS[hot]!.group : -1, group = hits ? -1 : hotGroup >= 0 && fromSky < 0 ? hotGroup : reading;
    const found = hits && new Set(hits);
    STARS.forEach((s, i) => {
      // 清空搜索后，星一颗接一颗地亮回来
      const back = ramp(wake.x * 1.7, i * 0.618 % 1 * 0.7, i * 0.618 % 1 * 0.7 + 1);
      const calm = group < 0 ? 1 : s.group === group ? 1.35 : 0.42;
      lit[i]!.to = i === hot && (!found || found.has(i)) ? 3 : found ? (found.has(i) ? 2.1 : found.size ? 0.04 : 0) : (s.group === hotGroup ? Math.max(calm, 1.2) : calm) * back;
      heat[i]!.to = i === hot || found?.has(i) ? 1 : 0;
    });
    for (const w of wires.values()) w.glow.to = 0;
    if (hits) for (let g = 0; g < GROUPS.length; g++) for (const [a, b] of chain(hits.filter(i => STARS[i]!.group === g))) wire(a, b).glow.to = 1;
    else for (const { group: g, ends: [a, b] } of LINES) wire(a, b).glow.to = (g === hotGroup ? 1 : g === group ? 0.6 : group < 0 ? 0.2 : 0.07) * wake.x;
    gas.to = hits ? (hits.length ? 0.4 : 0.03) : 0.3 + 0.7 * wake.x;
    if (single >= 0) heroStar = single;
    hero.to = single >= 0 ? 1 : 0;

    rows.forEach((r, i) => r.classList.toggle('is-lit', i === hot || i === single));
    starTags.forEach((t, i) => { t.classList.toggle('is-hot', i === hot && i !== single); t.classList.toggle('is-hero', i === single); });
    tabEls.forEach((t, g) => {
      t.classList.toggle('is-lit', g === hotGroup || !!hits?.some(i => STARS[i]!.group === g));
      if (g === group) t.setAttribute('aria-current', 'true'); else t.removeAttribute('aria-current');
    });
    // 手机上分组是一条横排，读到哪组就把它带进来
    const near = hits?.length ? STARS[hits[0]!]!.group : group;
    if (near !== marked && near >= 0) tabs.scrollTo({ left: tabEls[near]!.offsetLeft - 60 });
    marked = near;
    const text = !hits ? (matchMedia('(hover: none)').matches ? '点一颗星看它是什么，再点一次打开。' : '拖动可以转动星空，点一颗星打开它的说明。')
      : !hits.length ? '没有一颗星亮着。' : single >= 0 ? '只剩这一颗，按回车打开它的说明。' : `亮着 ${hits.length} 颗，同组的连成了线。`;
    if (say.textContent !== text) say.textContent = text;
    dirty = false;
  }

  /** 镜头去哪：搜索结果 → 正指着的那一组 → 读到的那一组 → 全景 */
  function aim(aspect: number): void {
    const group = fromList >= 0 && fromSky < 0 ? STARS[fromList]!.group : reading;
    const ids = hits?.length ? hits : hits || group < 0 ? ALL : ALL.filter(i => STARS[i]!.group === group);
    const key = `${ids.join()}|${aspect.toFixed(3)}|${hits?.length}`;
    if (key === framed) return;
    framed = key;
    const pose = atlas.frameStars(ids, aspect, hits ? 'found' : group < 0 ? 'all' : 'group');
    const to = [pose.at[0], pose.at[1], pose.at[2], Math.log(pose.dist * (hits && !hits.length ? 1.2 : 1)), pose.yaw, pose.pitch, pose.shift[0], pose.shift[1]];
    Object.values(cam).forEach((s, i) => { s.to = to[i]!; if (!placed) s.x = s.to; });
    placed = true;
    turn.to = tilt.to = 0;
  }

  /* ---------- 列表与搜索 ---------- */
  const point = (i: number) => { if (i !== fromList) { fromList = i; dirty = true; poke(); } };
  const rowOf = (e: Event) => rows.indexOf((e.target as Element).closest('li')!);
  host.addEventListener('pointerover', e => { if (e.pointerType === 'mouse') point(rowOf(e)); });
  host.addEventListener('pointerleave', () => point(rows.indexOf(document.activeElement?.closest('li') as HTMLElement)));
  host.addEventListener('focusin', e => point(rowOf(e)));
  host.addEventListener('focusout', () => point(-1));

  const search = () => {
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean), was = hits;
    hits = words.length ? ALL.filter(i => words.every(w => items[i]!.key.includes(w))) : null;
    if (was && !hits) { wake.x = 0; wake.to = 1; }
    rows.forEach((r, i) => { r.hidden = !!hits && !hits.includes(i); });
    parts.forEach((s, g) => { s.hidden = !!hits && !hits.some(i => STARS[i]!.group === g); });
    empty.hidden = !hits || hits.length > 0;
    root.classList.toggle('is-finding', !!hits);
    fromSky = -1;
    dirty = true;
    // 结果从本章开头排起；列表变短时页面因此不会跳到别的章
    if (!!was !== !!hits && root.getBoundingClientRect().top < 0) root.scrollIntoView({ behavior: 'instant' });
    poke();
  };
  q.addEventListener('input', search);
  q.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); links[hits ? hits[0] ?? -1 : 0]?.focus(); }
    else if (e.key === 'Enter' && hits?.length === 1) links[hits[0]!]!.click();
  });
  const visit = (g: number) => {
    if (hits) { q.value = ''; search(); }
    parts[g]!.scrollIntoView();
  };
  tabEls.forEach((t, g) => t.addEventListener('click', () => visit(g)));
  figTags.forEach((t, g) => t.addEventListener('click', () => visit(g)));

  if (/Mac|iPhone|iPad/.test(navigator.platform)) $('#q-key').textContent = '⌘ K';
  addEventListener('keydown', e => {
    if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
    e.preventDefault();
    root.scrollIntoView();
    q.focus({ preventScroll: true });
    q.select();
  });

  /* ---------- 伸手进星空 ---------- */
  let lens: Lens | null = null, view: View = { w: 1, h: 1 }, spots: (Spot | null)[] = [];
  const touch = matchMedia('(hover: none)');
  const nearest = (at: At): number => {
    let best = -1, d = touch.matches ? 34 : 30;
    spots.forEach((s, i) => {
      if (!s || lit[i]!.to < 0.05) return;
      const r = Math.hypot(s.x - at.x, s.y - at.y) - (i === heroStar ? hero.x * 40 : 0);
      if (r < d) { d = r; best = i; }
    });
    return best;
  };
  const look = (i: number) => { if (i !== fromSky) { fromSky = i; dirty = true; poke(); } };
  const swing = (dx: number, dy: number) => {
    turn.to = clamp(turn.to - dx, -0.5, 0.5);
    tilt.to = clamp(tilt.to + dy, -0.35, 0.35);
    poke();
  };
  let from: At | null = null;
  reach('everything', {
    over(at) { look(at && lens ? nearest(at) : -1); return !!at && !!lens; },
    grab(at) { if (!lens) return false; from = at; return true; },
    drag(at) {
      swing(((at.x - from!.x) / view.h) * 1.5, ((at.y - from!.y) / view.h) * 1.1);
      // 跟手：拖着的时候不留弹簧的滞后
      turn.x = turn.to; tilt.x = tilt.to;
      from = at;
    },
    drop(at, moved) {
      if (moved) return;
      const i = nearest(at);
      // 触屏没有悬停：先认出它，再点一次才打开
      if (i >= 0 && (!touch.matches || i === fromSky || hits?.length === 1)) links[i]!.click();
      else look(i);
    },
  });
  map.addEventListener('keydown', e => {
    const step = { ArrowLeft: [-0.12, 0], ArrowRight: [0.12, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] }[e.key];
    if (e.key === 'Escape') turn.to = tilt.to = 0;
    else if (step) swing(step[0]!, step[1]!);
    else return;
    e.preventDefault();
    poke();
  });

  /* ---------- 每帧 ---------- */
  /** 列表从钉住的搜索栏（手机上是星图）下面钻过去时淡出，并认出正读到哪一组 */
  function readList(lag: number): void {
    const gl = !document.documentElement.classList.contains('no-gl'), narrow = innerWidth <= 820;
    const edge = narrow ? innerHeight * 0.45 : bar.getBoundingClientRect().bottom;
    const tops = fading.map(el => el.getBoundingClientRect().top), heads = parts.map(s => s.getBoundingClientRect().top);
    fading.forEach((el, i) => {
      const o = gl && tops[i] ? ramp(tops[i]!, edge - 14, edge + 26) : 1, v = o >= 1 ? '' : o.toFixed(2);
      if (el.style.opacity !== v) { el.style.opacity = v; el.classList.toggle('is-under', o < 0.3); }
    });
    const past = lag * (root.offsetHeight - innerHeight);
    let next = -1;
    if (past > innerHeight * 0.1) heads.forEach((t, g) => { if (t < edge + innerHeight * (narrow ? 0.16 : 0.34)) next = g; });
    if (!hits && next !== reading) { reading = next; fromSky = -1; dirty = true; }
    leave = still.matches ? 0 : ramp(past / innerHeight, (root.offsetHeight / innerHeight) - 1.6, (root.offsetHeight / innerHeight) - 0.4);
  }

  /** 已占用的字块：新标签依次试右、左、下、上 */
  const sides: number[] = STARS.map(() => 0);
  function label(el: HTMLElement, x: number, y: number, gap: number, prefer: number, taken: number[][], room: number[]): number {
    const w = el.offsetWidth, h = el.offsetHeight;
    for (let k = 0; k < 4; k++) {
      const s = k === 0 ? prefer : (k <= prefer ? k - 1 : k);
      const bx = s === 0 ? x + gap : s === 1 ? x - gap - w : x - w / 2, by = s === 2 ? y + gap : s === 3 ? y - gap - h : y - h / 2;
      if (bx < room[0]! || by < room[1]! || bx + w > room[2]! || by + h > room[3]!) continue;
      if (taken.some(t => bx < t[2]! && bx + w > t[0]! && by < t[3]! && by + h > t[1]!)) continue;
      taken.push([bx, by, bx + w, by + h]);
      el.style.transform = `translate(${bx.toFixed(1)}px,${by.toFixed(1)}px)`;
      return s;
    }
    return -1;
  }

  return {
    section: 'everything',
    post: atlas.post,
    frame(f) {
      now = f.now;
      if (f.seen > 0) readList(f.lag);
      const waking = wake.x;
      if (wake.step(f.dt) !== waking) dirty = true;
      if (dirty) settle();
      aim(document.documentElement.clientWidth / innerHeight);
      for (const s of [...lit, ...heat, ...Object.values(cam), gas, hero, turn, tilt, drift]) s.step(f.dt);
      for (const [k, w] of wires) { w.glow.step(f.dt); w.grow.step(f.dt); if (!w.glow.to && w.glow.x < 0.004) wires.delete(k); }
    },
    shot(p, aspect) {
      if (!drift.to) drift.x = p;
      drift.to = p;
      // 飞越星座之间时先退后再推近
      const rush = Math.hypot(cam.x.v, cam.y.v, cam.z.v) * 0.22;
      return atlas.shot(drift.x, aspect, {
        pose: {
          at: [cam.x.x, cam.y.x, cam.z.x], dist: Math.exp(cam.far.x) + rush, shift: [cam.sx.x, cam.sy.x],
          yaw: cam.yaw.x + turn.x + 0.03 * Math.sin(now * 0.11), pitch: cam.pitch.x + tilt.x + 0.018 * Math.sin(now * 0.083),
        },
        lit: lit.map(s => s.x), heat: heat.map(s => s.x),
        links: [...wires.values()].map(w => ({ a: w.a, b: w.b, glow: w.glow.x, grow: w.grow.x, heat: Math.min(heat[w.a]!.x, heat[w.b]!.x) })),
        gas: gas.x, hero: heroStar, bloom: hero.x, leave,
      });
    },
    place(s, v, seen) {
      lens = seen > 0.5 ? s.lens : null;
      view = v;
      spots = STARS.map(({ at }) => toScreen(s.lens, v, at));
      const top = map.getBoundingClientRect().top, narrow = v.w <= 820, show = seen * (1 - leave);
      const hot = fromSky >= 0 ? fromSky : fromList, single = hits?.length === 1 ? hits[0]! : -1;
      const wide = reading < 0 || !!hits;
      const room = narrow ? [8, wide ? 230 : 160, v.w - 8, v.h * (wide ? 0.655 : 0.46)] : [16, 84, v.w - bar.offsetWidth - parseFloat(getComputedStyle(root).paddingRight) - 24, v.h - 20];
      const taken: number[][] = [];
      const put = (el: HTMLElement, i: number, x: number, y: number, gap: number, prefer: number, o: number): number => {
        const side = o > 0.02 ? label(el, x, y - top, gap, prefer, taken, room) : -1;
        el.style.opacity = side < 0 ? '0' : o.toFixed(2);
        if (i < 0) el.style.pointerEvents = side < 0 || o < 0.4 ? 'none' : '';
        return side;
      };
      // 先放正看着的那颗，再放星座名，最后是同组其余的星名
      const order = [...ALL].sort((a, b) => Number(b === hot || b === single) - Number(a === hot || a === single));
      const stars = (list: number[]) => list.forEach(i => {
        const c = spots[i], t = starTags[i]!, big = i === hot || i === single;
        const wanted = big || (hits ? hits.includes(i) && hits.length <= 12 : STARS[i]!.group === reading);
        const side = c ? put(t, i, c.x, c.y, i === single ? 22 + 0.38 * c.scale : big ? 22 : 13, sides[i]!, wanted ? show * clamp(lit[i]!.x) * (big ? 1 : 0.82) : 0) : -1;
        if (!c) t.style.opacity = '0';
        if (side >= 0) sides[i] = side;
      });
      stars(order.slice(0, 1));
      figTags.forEach((t, g) => {
        const low = Math.min(...STARS.filter(s => s.group === g).map(s => s.at[1])), c = toScreen(s.lens, v, [CENTERS[g]![0], low - 0.25, CENTERS[g]![2]]);
        if (c) put(t, -1, c.x, c.y, 0, 2, hits || g === reading ? 0 : show * (reading < 0 ? 0.95 : 0.5) * wake.x);
        else t.style.opacity = '0';
      });
      stars(order.slice(1));
      say.style.opacity = (narrow && (hits || reading >= 0) ? 0 : show).toFixed(2);
    },
  };
}
