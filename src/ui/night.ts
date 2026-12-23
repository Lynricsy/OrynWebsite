/** 一夜：滚动推着时间走。日志里的每件事都发生在地面上的某处：指到哪条，做这件事的城市就亮；指到哪座城，就说出那里是谁。 */
import * as orbit from '../world/realms/orbit';
import type { View } from '../world/state';
import { $, Spring, clamp, poke, ramp, still, type Frame, type Play } from './dom';
import { reach, type At } from './reach';

/** 地面上的三类光柱 */
const CREW = ['发布 Bot，盯着 v2.3 的 CI', '测试 Bot，跑多端回归', '工作线程，在自己的机器里改代码'] as const;
const EVENTS: { at: string; who: string; text: string; kind?: string; crew: readonly number[] }[] = [
  { at: '23:40', who: '你', text: '把 v2.3 发了，明早给我结果。', kind: 'me', crew: [0] },
  { at: '23:41', who: '发布 Bot', text: '记成事项 #12，写好完成标准，派出三条线程。', crew: [0, 2] },
  { at: '01:12', who: '发布 Bot', text: 'CI 挂了一项，是迁移脚本。已让原来的线程去修。', crew: [2] },
  { at: '02:05', who: '测试 Bot', text: '在群聊里接手了多端回归，结论写进白板。', crew: [1] },
  { at: '03:30', who: '', text: '没有新动静，所以没打扰你。', kind: 'quiet', crew: [] },
  { at: '06:48', who: '发布 Bot', text: 'CI 全绿，发布说明写好了。对外发布要你点头。', kind: 'ask', crew: [0] },
];
const mins = (s: string): number => { const [h, m] = s.split(':').map(Number); return ((h! + 24 - 23) % 24) * 60 + m!; };
const START = mins('23:40'), END = mins('07:10'), FROM = 0.04, SPAN = 0.82;
const crewOf = (bot: number): number => bot % 3;
const SHOUT = 4.5;

export function mountNight(): Play {
  const log = $('#log'), clock = $('#clock'), intro = $('#night .head p'), tag = $('#bot-tag'), section = $('#night');
  log.innerHTML = EVENTS.map(e => `<li data-kind="${e.kind ?? ''}"><button type="button" class="at" aria-label="回到 ${e.at}"><time>${e.at}</time></button><div>${e.who ? `<b>${e.who}</b>` : ''}<p>${e.text}</p>${e.kind === 'ask' ? '<div class="ask"><button type="button" class="btn small call" data-a="y">发布</button><button type="button" class="btn small ghost" data-a="n">先不发</button></div>' : ''}</div></li>`).join('');
  const items = [...log.children] as HTMLElement[], ask = $('.ask', log);

  /** 每类光柱当前的亮度增量；quiet 是全体收暗 */
  const calls = CREW.map(() => new Spring(0, 0, 5));
  let shown = -1, latest = -1, flare = 0, hot = -1, bot = -1, linger = 0, answer = '', age = SHOUT, from: [number, number] = [0, 0], prog = 0;
  let view: View = { w: 1, h: 1 }, bots: Float32Array | null = null;

  ask.addEventListener('click', e => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset['a'];
    if (!a) return;
    answer = a;
    if (a === 'y') { age = 0; from = orbit.ahead(prog); }
    ask.outerHTML = `<p class="answered" role="status" tabindex="-1">${a === 'y' ? '已同意。v2.3 发布，事项 #12 完成。' : '已告诉发布 Bot 先等等，事项 #12 保持打开。'}</p>`;
    $('.answered', log).focus({ preventScroll: true });
  });
  items.forEach((li, i) => {
    li.addEventListener('pointerenter', () => { hot = i; poke(); });
    li.addEventListener('pointerleave', () => { hot = -1; poke(); });
    li.addEventListener('focusin', () => { hot = i; poke(); });
    li.addEventListener('focusout', () => { hot = -1; poke(); });
    $('.at', li).addEventListener('click', () => {
      const p = FROM + SPAN * (mins(EVENTS[i]!.at) + 1 - START) / (END - START), r = section.getBoundingClientRect();
      scrollTo({ top: r.top + scrollY + (r.height - innerHeight) * p });
    });
  });

  const near = (at: At): number => {
    if (!bots) return -1;
    const x = (at.x - view.w / 2) / view.h, y = 0.5 - at.y / view.h;
    let best = -1, d = 0.045;
    for (let i = 0; i < bots.length / 4; i++) {
      const [bx, by, h, on] = bots.subarray(i * 4, i * 4 + 4) as unknown as [number, number, number, number];
      const l = Math.hypot(x - bx, y - clamp(y, by, by + h));
      if (on > 0.15 && l < d) { d = l; best = i; }
    }
    return best;
  };
  reach('night', {
    over: at => { if (linger <= 0) bot = at ? near(at) : -1; return bot >= 0; },
    grab: at => near(at) >= 0,
    drop: (at, moved) => { const n = near(at); if (moved || n < 0) return; bot = n; linger = 2.6; poke(); },
  });

  return {
    section: 'night', post: orbit.post,
    frame(f: Frame) {
      prog = f.p;
      intro.style.opacity = (1 - ramp(f.lag, 0.84, 0.92)).toFixed(3);
      const now = Math.round(START + (END - START) * clamp((f.p - FROM) / SPAN));
      if (now !== shown) {
        shown = now;
        clock.textContent = `${String((Math.floor(now / 60) + 23) % 24).padStart(2, '0')}:${String(now % 60).padStart(2, '0')}`;
        items.forEach((li, i) => { const on = mins(EVENTS[i]!.at) <= now; li.classList.toggle('in', on); li.inert = !on; });
        const n = EVENTS.filter(e => mins(e.at) <= now).length - 1;
        if (n !== latest) { latest = n; flare = 1.6; }
      }
      if (flare > 0) { flare -= f.dt; poke(); }
      if (linger > 0) { linger -= f.dt; if (linger <= 0) bot = -1; poke(); }
      if (age < SHOUT && !still.matches) { age += f.dt; poke(); }
      const at = hot >= 0 ? hot : flare > 0 ? latest : -1, e = EVENTS[at];
      const waiting = !answer && latest === EVENTS.length - 1;
      calls.forEach((s, k) => {
        s.to = !e ? 0 : e.crew.includes(k) ? 2.4 : hot >= 0 || !e.crew.length ? -0.75 : 0;
        if (bot >= 0 && crewOf(bot) === k) s.to = Math.max(s.to, 0.6);
        if (waiting && k === 0) s.to = Math.max(s.to, 1.2);           // 天亮了，等你点头的那几座还亮着
        s.step(f.dt);
      });
      items.forEach((li, i) => li.classList.toggle('is-hot', bot >= 0 && EVENTS[i]!.crew.includes(crewOf(bot))));
    },
    shot(p, aspect) {
      const s = orbit.shot(p, aspect, Array.from({ length: 16 }, (_, i) => calls[crewOf(i)]!.x + (i === bot ? 3 : 0)));
      const t = still.matches && age < SHOUT ? 1.4 : age;
      s.values['shout'] = [from[0], from[1], 26 * (1 - Math.exp(-t * 0.9)), clamp(t * 5) * (1 - ramp(t, 2, SHOUT)) * 1.5];
      return s;
    },
    place(s, v, seen) {
      view = v; bots = s.values['bots'] as Float32Array;
      const on = bot >= 0 && seen > 0.6;
      tag.classList.toggle('is-on', on);
      if (!on) return;
      tag.textContent = CREW[crewOf(bot)]!;
      const x = (bots[bot * 4]! * v.h) + v.w / 2, half = tag.offsetWidth / 2 + 12;
      tag.style.transform = `translate(${clamp(x, half, v.w - half).toFixed(1)}px,${((0.5 - bots[bot * 4 + 1]! - bots[bot * 4 + 2]!) * v.h - 14).toFixed(1)}px) translate(-50%,-100%)`;
    },
  };
}
