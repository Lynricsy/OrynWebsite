/**
 * 审计划：一步是一跨。计划没批准时桥只是虚影，去掉一步，那一跨就没了；批准之后一跨跨落成石头。
 * 文字的先后由定时器推进，没有画布时也照常走完；画面的落成只取决于批准后过了多少秒，所以重新审计划时能原样倒着拆。
 */
import type { Shot } from '../world/engine';
import { rayAt, toScreen } from '../world/lens';
import * as bridge from '../world/realms/bridge';
import type { Vec3, View } from '../world/state';
import { $, Spring, clamp, mix, poke, ramp, still, type Play } from './dom';
import { reach, type At } from './reach';

const STEPS = [
  { name: '复现第 8 台的失败', short: '复现失败', lack: '没先复现，改完也说不清第 8 台到底好没好。' },
  { name: '<code>resume()</code> 整段持锁', short: '整段持锁', lack: '不持锁，几台同时唤醒时还会抢着换令牌。' },
  { name: '先换令牌，再启动', short: '先换令牌', lack: '还是先启动再换，第 8 台照样拿着第 7 代令牌。' },
  { name: '从 1 台跑到 8 台', short: '跑到 8 台', lack: '不加到 8 台，就不知道并发时还会不会错。' },
  { name: '写成回归测试', short: '回归测试', lack: '没有回归测试，下次有人改坏了也没人发现。' },
  { name: '顺手重构整个 provider 包', short: '顺手重构', lack: '' },
] as const;
const SPANS = 5, EXTRA = 5;
const ASKS = [
  { q: '怎样算修好？', options: ['8 台同时唤醒都成功', '还要 -race 没有告警'] },
  { q: '可以改到哪里？', options: ['只改 resume()，别处先问我', '整个包都可以动'] },
] as const;
const DONE = ['8 台同时唤醒都成功，令牌都是第 8 代。', '8 台同时唤醒都成功，-race 没有告警。'] as const;
const ORDINAL = ['一', '二', '三', '四', '五', '六'] as const;

/** 批准之后：每一跨隔多少秒开工、多久落定；机器晚多久上桥 */
const BEAT = 1.05, LAND = 1.5, FOLLOW = 1.5;

export function mountPlan(): Play {
  const card = $('#proposal'), doc = $('#plan-doc'), ask = $('#plan-ask'), list = $('#plan-steps'), marks = $('#plan-marks');
  const question = $('#plan-q'), options = $('#plan-options'), done = $('#plan-done'), say = $('#plan-say');
  const go = $<HTMLButtonElement>('#plan-go'), again = $<HTMLButtonElement>('#plan-again');
  const modes = [...card.querySelectorAll<HTMLButtonElement>('[data-m]')];
  list.innerHTML = STEPS.map(s => `<li><button type="button"><i></i><b>${s.name}</b><span></span></button></li>`).join('');
  marks.innerHTML = STEPS.map((s, i) => `<span><b>${i + 1}</b><i>${s.short}</i></span>`).join('');
  const rows = [...list.querySelectorAll('button')], tags = [...marks.children] as HTMLElement[];

  /* ---------- 状态 ---------- */
  const kept = STEPS.map(() => true);
  /** 还剩哪个问题没答；null 表示计划已经在眼前 */
  let asking: number | null = null, wide = true, goal = 0;
  let approved = false, landed = 0, last = -1, hot = -1, timer = 0;
  /** 批准后过了多少秒；重新审时倒着走 */
  let u = 0;
  let seenAt: { shot: Shot; view: View } | null = null, held: number | 'ball' | null = null;
  const ghost = STEPS.map(() => new Spring(1, 1, 7)), clear = STEPS.map(() => new Spring(1, 1, 2.6)), touch = STEPS.map(() => new Spring(0, 0, 12));
  const span = new Float32Array(20), pier = new Float32Array(24);

  const on = (i: number): boolean => kept[i]! && (i !== EXTRA || wide);
  const order = (): number[] => STEPS.map((_, i) => i).filter(on);
  const gap = (): number => kept.findIndex((k, i) => !k && i < SPANS);
  const total = (): number => order().length * BEAT + LAND;
  /** 第 i 步在批准后第几秒开工。没留下的步骤永远不开工 */
  const start = (i: number): number => { const k = order().indexOf(i); return k < 0 ? Infinity : 0.25 + k * BEAT; };

  function paint(): void {
    const busy = asking !== null;
    ask.hidden = !busy; doc.hidden = busy;
    go.hidden = busy || approved; again.hidden = !approved;
    card.classList.toggle('is-waiting', !approved);
    card.classList.toggle('is-off', approved && landed >= order().length && (gap() >= 0 || on(EXTRA)));
    if (busy) {
      const a = ASKS[asking!]!;
      question.textContent = a.q;
      options.innerHTML = a.options.map(o => `<button type="button" class="btn ghost">${o}</button>`).join('');
      [...options.children].forEach((b, k) => b.addEventListener('click', () => answer(k)));
    }
    done.textContent = DONE[goal]!;
    const at = order();
    rows.forEach((b, i) => {
      const built = approved && at.indexOf(i) >= 0 && at.indexOf(i) < landed;
      b.parentElement!.hidden = i === EXTRA && !wide;
      b.disabled = approved;
      b.dataset['s'] = built ? 'built' : kept[i] ? 'kept' : 'cut';
      $('i', b).textContent = built ? '✓' : String(i + 1);
      $('span', b).textContent = approved ? (kept[i] ? '' : '没做') : kept[i] ? '不要这步' : '还是要';
      tags[i]!.dataset['s'] = b.dataset['s'];
      tags[i]!.hidden = busy || (i === EXTRA && (!wide || !kept[i]));
    });
    modes.forEach(b => {
      const me = (b.dataset['m'] === 'ask') === guided;
      b.setAttribute('aria-checked', String(me)); b.tabIndex = me ? 0 : -1;
    });
    poke();
  }

  /** 计划现在缺什么、多什么，直说 */
  function verdict(): string {
    const g = last >= 0 && last < SPANS && !kept[last] ? last : gap();
    if (g >= 0) return STEPS[g]!.lack;
    if (on(EXTRA)) return guided ? '你让它动整个包，所以多了第 6 步。' : '第 6 步你没让它做，告诉它不要。';
    return last === EXTRA ? '改好了。只修令牌，不动别处。' : '五步都在。你点头，它才动手。';
  }
  function toggle(i: number): void {
    if (approved || asking !== null || (i === EXTRA && !wide)) return;
    kept[i] = !kept[i]; last = i;
    say.textContent = verdict();
    paint();
  }

  /* ---------- 先问我 ---------- */
  let guided = false;
  function begin(mode: 'plan' | 'ask'): void {
    clearTimeout(timer);
    guided = mode === 'ask'; approved = false; landed = 0; last = hot = -1; kept.fill(true);
    wide = !guided; goal = 0; asking = guided ? 0 : null;
    say.textContent = guided ? '想法模糊也行，它先问清楚再列计划。' : verdict();
    clear.forEach(s => { s.to = guided ? 0.1 : 1; });
    paint(); light();
  }
  function answer(k: number): void {
    if (asking === 0) {
      goal = k; asking = 1;
      say.textContent = '验收标准定了。再问一个。';
      clear.forEach((s, i) => { if (i < 3) s.to = 1; });
      paint(); question.focus({ preventScroll: true });
      return;
    }
    wide = k === 1; asking = null;
    clear.forEach(s => { s.to = 1; });
    say.textContent = wide ? verdict() : '问清楚了，计划就按你说的范围列。';
    paint(); go.focus({ preventScroll: true });
  }
  modes.forEach((b, i) => {
    b.addEventListener('click', () => { const m = b.dataset['m'] === 'ask' ? 'ask' : 'plan'; if (m === 'ask' || guided) begin(m); });
    b.addEventListener('keydown', e => {
      if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
      e.preventDefault(); const other = modes[1 - i]!; other.click(); other.focus({ preventScroll: true });
    });
  });

  /* ---------- 批准 ---------- */
  function outcome(): string {
    const g = gap();
    if (g >= 0) return `第${ORDINAL[g]}步没做，桥断在这里，它过不去。`;
    return on(EXTRA) ? '令牌修好了，可整个包也被改了一遍。' : '它照着这五步做，不多做，也不少做。';
  }
  function approve(): void {
    if (approved || asking !== null) return;
    approved = true; landed = 0; hot = -1; light();
    say.textContent = '批准了，Agent 开工。';
    const n = order().length;
    const land = (): void => {
      landed++;
      if (landed >= n) say.textContent = outcome(); else timer = window.setTimeout(land, BEAT * 1000);
      paint();
    };
    clearTimeout(timer);
    if (still.matches || !n) { landed = n; say.textContent = outcome(); } else timer = window.setTimeout(land, (0.25 + LAND) * 1000);
    paint();
    again.focus({ preventScroll: true });
  }
  function review(): void {
    clearTimeout(timer);
    approved = false; landed = 0; say.textContent = verdict();
    paint();
    go.focus({ preventScroll: true });
  }
  go.addEventListener('click', approve);
  again.addEventListener('click', review);
  rows.forEach((b, i) => {
    b.addEventListener('click', () => toggle(i));
    for (const [enter, leave] of [['pointerenter', 'pointerleave'], ['focus', 'blur']] as const) {
      b.addEventListener(enter, () => { hot = i; light(); });
      b.addEventListener(leave, () => { if (hot === i) { hot = -1; light(); } });
    }
  });
  /** 列表与桥互相点亮 */
  function light(): void {
    rows.forEach((b, i) => { b.classList.toggle('is-hot', i === hot); tags[i]!.classList.toggle('is-hot', i === hot); });
    poke();
  }

  /* ---------- 直接上手：指着一跨、点一跨，或点桥头的机器 ---------- */
  function find(at: At): number | 'ball' | null {
    if (!seenAt || approved || asking !== null) return null;
    const { shot, view } = seenAt, near = (p: Vec3, r: number): boolean => { const c = toScreen(shot.lens, view, p); return !!c && Math.hypot(at.x - c.x, at.y - c.y) < Math.max(22, r * c.scale); };
    if (near([bridge.BALL.wait, bridge.BALL.r, 0], bridge.BALL.r * 1.6)) return 'ball';
    if (on(EXTRA)) for (let d = 30; d <= bridge.FORK_END; d += 15) if (near(bridge.fork(d), 9)) return EXTRA;
    const { from, dir } = rayAt(shot.lens, view, at.x, at.y), t = -from[2] / dir[2], x = from[0] + dir[0] * t, y = from[1] + dir[1] * t;
    return t > 0 && y > -92 && y < 24 && x > 0 && x < SPANS * bridge.SPAN ? Math.floor(x / bridge.SPAN) : null;
  }
  reach('plan', {
    over: at => { const h = at && find(at), next = typeof h === 'number' ? h : -1; if (next !== hot) { hot = next; light(); } return h !== null; },
    grab: at => (held = find(at)) !== null,
    drop: (_, moved) => {
      if (!moved) { if (held === 'ball') approve(); else if (held !== null) toggle(held); }
      held = null;
    },
  });
  begin('plan');

  /* ---------- 画面 ---------- */
  /** 第 i 步落成了多少：起墩慢，合拢快，最后砸实 */
  const built = (i: number): number => { const t = clamp((u - start(i)) / LAND); return t * t * (1.6 - 0.6 * t); };
  return {
    section: 'plan',
    frame: f => {
      const end = total() + FOLLOW + 1;
      if (still.matches) u = approved ? end : 0;
      else if (approved ? u < end : u > 0) { u = clamp(u + (approved ? f.dt : -3.2 * f.dt), 0, end); poke(); }
      STEPS.forEach((_, i) => {
        ghost[i]!.to = on(i) ? 1 : 0;
        touch[i]!.to = hot === i ? 1 : 0;
        ghost[i]!.step(f.dt); clear[i]!.step(f.dt); touch[i]!.step(f.dt);
      });
    },
    shot: (p, aspect) => {
      const s = bridge.shot(p, aspect), g = gap(), whole = total();
      let quake = 0;
      for (let i = 0; i < SPANS; i++) span.set([ghost[i]!.x, built(i), touch[i]!.x, clear[i]!.x], i * 4);
      for (let i = 0; i <= SPANS; i++) {
        // 两头的墩本来就在岸上；中间的归前一跨，前一跨没了就归后一跨
        const shore = i === 0 || i === SPANS, owner = shore ? -1 : on(i - 1) ? i - 1 : i;
        const hit = shore ? -1 : u - start(owner) - LAND * 0.62, puff = hit > 0 ? Math.min(1, hit * 9) * Math.exp(-hit / 1.1) : 0;
        if (hit > 0) quake += Math.exp(-hit * 5);
        pier.set(shore ? [0, 1, 0, 1] : [Math.max(ghost[i - 1]!.x, ghost[i]!.x), built(owner), puff, Math.max(clear[i - 1]!.x, clear[i]!.x)], i * 4);
      }
      const day = ramp(u, 0.4, whole) * (g >= 0 ? 0.3 : 1), far = (g >= 0 ? g * bridge.SPAN - 1 : bridge.BALL.across);
      const walk = Math.min(far, mix(bridge.BALL.wait, bridge.BALL.across, clamp((u - FOLLOW) / (SPANS * BEAT + 0.8))));
      const run = u - whole + 0.4, gleam = g < 0 && run > 0 ? [run * 260, 2.2 * Math.exp(-run * 0.9)] : [0, 0];
      if (!still.matches) { s.lens.shift![0] += 0.0016 * quake * Math.sin(u * 67); s.lens.shift![1] += 0.0026 * quake * Math.sin(u * 79 + 1); }
      s.values = {
        ...s.values, span, pier, day, gleam, awake: 1 + 0.6 * ramp(u, 0, 0.8),
        spur: [ghost[EXTRA]!.x, built(EXTRA), touch[EXTRA]!.x, clear[EXTRA]!.x],
        ball: [walk, bridge.BALL.r, 0, bridge.BALL.r],
      };
      return s;
    },
    post: () => bridge.post(ramp(u, 0.4, total()) * (gap() >= 0 ? 0.3 : 1)),
    place: (shot, view, seen) => {
      seenAt = { shot, view };
      const show = seen * ramp(1 - Math.abs(shot.lens.pitch ?? 0), 0.93, 0.99);
      marks.style.opacity = show.toFixed(3);
      if (show < 0.02) return;
      const top = marks.getBoundingClientRect().top;
      tags.forEach((el, i) => {
        const c = toScreen(shot.lens, view, i === EXTRA ? bridge.fork(bridge.FORK_END) : bridge.crown(i));
        if (c) el.style.transform = `translate(${c.x.toFixed(1)}px,${(c.y - top).toFixed(1)}px) translate(-50%,-100%)`;
      });
    },
  };
}
