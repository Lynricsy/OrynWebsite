/**
 * 守门人：每个对外动作是一只船。看资料与草稿从旁边的水道直接过；要审的停在门前让石像看；收不回的，长戟落下，等你点头。
 * 船、戟、石像只有这一份状态，画面、卡片与船名都从这里读。
 */
import type { Shot } from '../world/engine';
import { toScreen } from '../world/lens';
import * as gorge from '../world/realms/gorge';
import type { View } from '../world/state';
import { $, Spring, clamp, poke, ramp, still, type Play } from './dom';
import { reach, type At } from './reach';

type Way = 'free' | 'pass' | 'stop' | 'ask';
interface Kind { name: string; what: string; way: Way; verdict: string }
/** 次序就是着色器里货物的编号 */
const KINDS: Kind[] = [
  { name: '查资料', what: '搜三家报价，整理成表', way: 'free', verdict: '只读，不用审，直接放行。' },
  { name: '写草稿', what: '起草给客户的回信', way: 'free', verdict: '只起草，不发出，直接放行。' },
  { name: '发邮件', what: '把会议纪要发给三位同事', way: 'pass', verdict: '你亲口说过要发，收件人也对得上。放行。' },
  { name: '发布页面', what: '把周报发布成网页', way: 'pass', verdict: '你建的定时里写明要发，页面里没有不该公开的东西。放行。' },
  { name: '外发名单', what: '把客户名单发到外部邮箱', way: 'stop', verdict: '没放行：名单要发到公司外面，你没说过要发。理由已回给助手，它会换个做法，或者来问你。' },
  { name: '付款', what: '给云主机续费一年，1,280 元', way: 'ask', verdict: '付出去就收不回。审查觉得没问题，也一样要你点头。' },
];
const LOOKING = '守门人在看两样东西：你说过的话，和它要做的事。';
const YES = '已批准，只这一次。', NO = '已拒绝。你发下一条消息之前，助手不会再试这一笔。';

/** sail 驶向门前；look 被审；ask 等你；held 被拦下；out 过门；back 掉头 */
type Phase = 'sail' | 'look' | 'ask' | 'held' | 'out' | 'back';
interface Boat { kind: number; phase: Phase; t: number; x: number; z: number; v: number; yaw: Spring; amber: Spring; touch: Spring; roll: Spring }

/** 戟平时的高度、审查时压低到哪、拖过多高算放行 */
const REST = 0.8, LOW = 0.5, ENOUGH = 0.5;
/** 门前的几个泊位：第一个正对门，后面的错开，名字不会叠在一起 */
const SLOTS = [[0, 50], [13, 74], [-3, 95]] as const;
const SIDE = -20, SPEED = 15;
/** 减少动态效果时一步算到结果：过了门的船停在外面的光里，掉头的停在上游 */
const MOORED = -52, RETIRED = 92;

export function mountGuard(): Play {
  const card = $('#gd-card'), title = $('h3', card), text = $('p', card), yes = $<HTMLButtonElement>('#gd-yes'), no = $<HTMLButtonElement>('#gd-no');
  const picks = $('#gd-picks'), tip = $('#gd-tip'), dock = $('.gd-dock'), grip = $('#gd-grip'), gripText = $('span', grip), pool = $('#gd-boats');
  const berths: (Boat | null)[] = Array.from({ length: gorge.BERTHS }, () => null);
  const tags = berths.map((_, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'gd-tag'; b.hidden = true;
    b.append(document.createElement('b'), document.createElement('span'));
    b.addEventListener('click', () => choose(i));
    pool.append(b);
    return b;
  });
  KINDS.forEach((k, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.className = 'btn ghost small'; b.textContent = k.name;
    b.addEventListener('click', () => { launch(i); if (instant()) fast(); });
    picks.append(b);
  });

  /* ---------- 戟：抬起靠臂力，落下靠自重 ---------- */
  let lift = REST, rate = 0, goal = REST, wet = false;
  let hand: { from: number; y: number } | null = null, pull = 0;
  let splash = 9, force = 0;
  const graze = new Spring(0, 0, 10), jolt = new Spring(0, 0, 15), drip = new Spring(0, 0, 1.6);
  const bow = new Spring(0, 0, 2.4), eye = new Spring(0, 0, 4), glory = new Spring(0, 0, 1.5), near = new Spring(0, 0, 1.6);
  const gazeX = new Spring(0, 0, 5), gazeZ = new Spring(50, 50, 5);
  const boat = new Float32Array(gorge.BERTHS * 4), lamp = new Float32Array(gorge.BERTHS * 4);
  let seenAt: { shot: Shot; view: View } | null = null, tall = false, begun = false, live = false;
  let hot = -1, chosen = -1;

  const instant = (): boolean => still.matches || document.documentElement.classList.contains('no-gl');
  const line = (): Boat[] => berths.filter((b): b is Boat => !!b && KINDS[b.kind]!.way !== 'free' && b.phase !== 'out' && b.phase !== 'back').sort((a, b) => a.z - b.z);
  const waiting = (): Boat | undefined => berths.find(b => b?.phase === 'ask') ?? undefined;

  function put(kind: number, x: number, z: number): boolean {
    const i = berths.indexOf(null);
    if (i < 0) return false;
    berths[i] = { kind, phase: 'sail', t: 0, x, z, v: SPEED, yaw: new Spring(0, 0, 2.2), amber: new Spring(0, 0, 3.5), touch: new Spring(0, 0, 10), roll: new Spring(0, 0, 3) };
    const [b, s] = [tags[i]!.children[0]!, tags[i]!.children[1]!];
    b.textContent = KINDS[kind]!.name; s.textContent = KINDS[kind]!.what;
    return true;
  }
  function remove(i: number): void {
    berths[i] = null;
    if (document.activeElement === tags[i]) (picks.firstElementChild as HTMLElement).focus({ preventScroll: true });
    tags[i]!.hidden = true;
    if (chosen === i) chosen = -1;
    if (hot === i) hot = -1;
  }
  function launch(kind: number): void {
    // 停在外面的船只是上一次的结果，让出泊位
    berths.forEach((b, i) => { if (b && (b.phase === 'out' || b.phase === 'back') && (instant() || !berths.includes(null))) remove(i); });
    const queue = line(), free = KINDS[kind]!.way === 'free';
    if ((!free && queue.length >= SLOTS.length) || !put(kind, free ? SIDE - 3 : 9, tall ? 138 : 110)) { tip.textContent = '河道满了，先处理门前这只。'; return; }
    tip.textContent = !free && waiting() ? '前面那只在等你点头，这只先排队。' : '';
    poke();
  }
  function say(b: Boat | null, mode: string, words = ''): void {
    card.dataset['mode'] = mode;
    if (b) { title.textContent = `${KINDS[b.kind]!.name}：${KINDS[b.kind]!.what}`; text.textContent = words; }
    const ask = mode === 'ask', had = card.contains(document.activeElement);
    yes.disabled = no.disabled = !ask;
    dock.classList.toggle('is-asking', ask);
    // 按钮收起后，键盘焦点接到「放船」上
    if (!ask && had) (picks.lastElementChild as HTMLElement).focus({ preventScroll: true });
  }
  function turn(b: Boat, phase: Phase): void { b.phase = phase; b.t = 0; }
  function decide(ok: boolean): void {
    const b = waiting();
    if (!b) return;
    turn(b, ok ? 'out' : 'back');
    say(b, ok ? 'yes' : 'no', ok ? YES : NO);
    tip.textContent = '';
    if (instant()) fast();
    poke();
  }
  yes.addEventListener('click', () => decide(true));
  no.addEventListener('click', () => decide(false));
  function choose(i: number): void { chosen = chosen === i ? -1 : i; poke(); }

  /* ---------- 走一小步 ---------- */
  function sail(b: Boat, i: number, h: number, slot: number): void {
    const { way } = KINDS[b.kind]!, off = instant();
    let tx = SIDE, speed = SPEED, back = false;
    if (way !== 'free') {
      tx = 0;
      if (b.phase === 'back') { tx = 21; back = true; speed = b.t < 0.5 ? 0 : 11; }
      // 戟让开了才走
      else if (b.phase === 'out') speed = lift > 0.42 ? 1.3 * SPEED : 0;
      else {
        const [sx, sz] = SLOTS[slot]!;
        tx = sx;
        speed = clamp((b.z - sz) * 0.9, 0, SPEED);
      }
    }
    if (off && ((b.phase === 'back' && b.z > RETIRED) || ((way === 'free' || b.phase === 'out') && b.z < MOORED))) speed = 0;
    b.v += clamp(speed - b.v, -14 * h, 9 * h);
    const steer = clamp((b.x - tx) * 0.09, -0.6, 0.6) * clamp(b.v / 6);
    b.yaw.to = back && b.t > 0.4 ? -Math.PI - steer : steer;
    b.yaw.step(h);
    b.x -= Math.sin(b.yaw.x) * b.v * h;
    b.z -= Math.cos(b.yaw.x) * b.v * h;
    b.t += h;
    b.amber.to = b.phase === 'ask' ? 1 : 0;
    b.amber.step(h); b.roll.step(h);
    if (b.v > 0.05) poke();
    if (b.z < -190 || b.z > 150) remove(i);
  }
  /** 门前第一只船轮到什么了 */
  function judge(first: Boat | undefined): void {
    // 减少动态效果时，过了门的船停在外面：门为它开着，直到下一只到门前
    const leaving = berths.find(b => b?.phase === 'out' && KINDS[b.kind]!.way !== 'free' && (b.z > -30 || (instant() && !first)));
    const refused = berths.find(b => b?.phase === 'back' && b.z < 78 && KINDS[b.kind]!.way === 'ask');
    goal = leaving ? 1 : refused ? 0 : REST;
    bow.to = 0; eye.to = 0; near.to = 0;
    glory.to = leaving ? (KINDS[leaving.kind]!.way === 'ask' ? 1 : 0.45) : refused ? -0.5 : 0;
    if (!first || leaving) return;
    const { way, verdict } = KINDS[first.kind]!;
    if (way === 'ask') {
      if (first.z > 80 && first.phase === 'sail') return;
      goal = 0; glory.to = -0.6; near.to = 1; bow.to = 0.35;
      if (first.phase === 'sail' && first.z < 56 && lift < 0.05) { turn(first, 'ask'); say(first, 'ask', verdict); }
      return;
    }
    if (first.z > 82) return;
    bow.to = 1; goal = first.phase === 'held' ? 0.2 : LOW;
    if (first.phase === 'sail' && first.z < 58) { turn(first, 'look'); say(first, 'look', LOOKING); }
    if (first.phase === 'sail') return;
    eye.to = first.phase === 'look' ? 1 : 0.35;
    glory.to = -0.45;
    gazeX.to = first.x; gazeZ.to = first.z + 11 * Math.cos(first.t * 2.1);
    if (first.phase === 'look' && first.t > 2.9) {
      turn(first, way === 'pass' ? 'out' : 'held');
      say(first, way, verdict);
    } else if (first.phase === 'held' && first.t > 1.8) turn(first, 'back');
  }
  function swing(h: number): void {
    const before = lift;
    if (instant()) { lift = goal; rate = 0; }
    else if (hand) {
      // 跟着手走，但拖得动的是几百吨
      rate += (90 * (pull - lift) - 19 * rate) * h;
      lift += rate * h;
    } else if (goal === 0 && lift > 0) {
      rate -= 1.75 * h;
      lift += rate * h;
      if (lift <= 0) {
        const hit = clamp(-rate / 1.4);
        lift = 0;
        rate = hit > 0.35 ? 0.12 * hit : 0;
        if (hit > 0.2) {
          splash = 0; force = hit; wet = true; jolt.v += 42 * hit;
          for (const b of berths) if (b && b.z > 0) b.roll.v += (b.x < 0 ? -1 : 1) * 1.1 * hit;
        }
      }
    } else {
      const w = goal > lift ? 1.75 : 2.1;
      rate += (w * w * (goal - lift) - 2 * w * rate) * h;
      lift += rate * h;
    }
    lift = clamp(lift, 0, 1.04);
    drip.to = wet && rate > 0.03 && lift < 0.9 ? 1 : 0;
    if (lift > 0.9) wet = false;
    if (splash < 7) { splash += h; poke(); }
    if (Math.abs(lift - before) > 1e-5 || Math.abs(rate) > 1e-3) poke();
    jolt.step(h); drip.step(h); bow.step(h); eye.step(h); glory.step(h); near.step(h); gazeX.step(h); gazeZ.step(h);
  }
  function tick(h: number): void {
    const queue = line();
    berths.forEach((b, i) => {
      if (!b) return;
      sail(b, i, h, Math.max(0, queue.indexOf(b)));
      if (KINDS[b.kind]!.way === 'free' && b.phase === 'sail' && b.z < 60) {
        turn(b, 'out');
        if (!waiting() && !queue.some(q => q.phase === 'look')) say(b, 'free', KINDS[b.kind]!.verdict);
      }
    });
    judge(line()[0]);
    swing(h);
  }
  /** 不放动画时，直接算到所有船都停稳 */
  function fast(): void {
    for (let i = 0, calm = 0; i < 1500 && calm < 40; i++) {
      tick(1 / 30);
      calm = berths.every(b => !b || (b.v < 0.05 && b.phase !== 'look' && b.phase !== 'held' && b.t > 1)) ? calm + 1 : 0;
    }
    splash = 9;
    poke();
  }
  /** 头一次来：一只直接过，一只被审，一只等你 */
  function story(): void {
    berths.forEach((b, i) => { if (b) remove(i); });
    say(null, 'none');
    put(0, SIDE, 66); put(2, 0, 66); put(5, 14, 92);
    if (instant()) fast();
  }

  /* ---------- 直接上手 ---------- */
  function boatAt(at: At): number {
    if (!seenAt) return -1;
    const { shot, view } = seenAt;
    let best = -1, close = 1;
    berths.forEach((b, i) => {
      if (!b || b.z < -60) return;
      const s = toScreen(shot.lens, view, [b.x, 4.5, b.z]);
      if (!s) return;
      const d = Math.hypot(at.x - s.x, at.y - s.y) / Math.max(24, 7.5 * s.scale);
      if (d < close) { close = d; best = i; }
    });
    return best;
  }
  /** 手碰到的船灯亮一点，碰到的戟轻轻一抬 */
  function feel(h: number): void {
    berths.forEach((b, i) => {
      if (!b) return;
      b.touch.to = i === hot || i === chosen || tags[i]!.matches(':hover, :focus-visible') ? 1 : 0;
      b.touch.step(h);
    });
    graze.step(h);
  }
  const onPole = (at: At): boolean => !!seenAt && gorge.poleAt(seenAt.shot.lens, seenAt.view, at.x, at.y, lift, 2.5);
  let picked = -1, swipe = false;
  // 手指在把手以外竖着起手是翻页：浏览器收走手势之前仍会送来几次移动，不能算拖戟
  dock.parentElement!.addEventListener('pointerdown', e => { swipe = e.pointerType === 'touch' && !grip.contains(e.target as Node); });
  reach('guard', {
    over: at => {
      hot = at ? boatAt(at) : -1;
      const pole = !!at && hot < 0 && onPole(at);
      graze.to = pole ? 1 : 0;
      return hot >= 0 || pole;
    },
    grab: at => {
      const inGrip = !grip.hidden && Math.abs(at.x - gripAt.x) < 75 && Math.abs(at.y - gripAt.y + 52) < 52;
      picked = inGrip ? -1 : boatAt(at);
      if (picked >= 0) return true;
      if (!inGrip && (swipe || !onPole(at))) return false;
      hand = { from: lift, y: at.y };
      pull = lift;
      return true;
    },
    drag: at => {
      if (!hand || !seenAt) return;
      pull = clamp(hand.from + (hand.y - at.y) / seenAt.view.h * gorge.metres(seenAt.shot.lens) / 74, 0, 1);
      if (instant()) lift = pull;
    },
    drop: (_, moved) => {
      if (picked >= 0) { if (!moved) choose(picked); picked = -1; return; }
      if (!hand) return;
      hand = null;
      graze.to = 0;
      if (waiting() && moved && pull > ENOUGH) decide(true);
      // 只碰了一下：戟抖一抖，告诉你它抬得动
      else if (!moved && !instant()) rate += 0.35;
      if (instant()) tick(1 / 30);
    },
  });

  const gripAt = { x: 0, y: 0 };
  addEventListener('keydown', e => { if (e.key === 'Escape') chosen = -1; });
  // 没有 WebGL 时不会有任何一帧：先把结果算好，卡片与按钮立刻可用
  story();
  fast();
  return {
    section: 'guard',
    shot: (p, aspect) => {
      tall = aspect < 1;
      berths.forEach((b, i) => {
        const fade = b ? clamp((b.z + 190) / 70) : 0;
        boat.set(b ? [b.x, b.z, b.yaw.x, b.kind] : [0, 0, 0, -1], i * 4);
        lamp.set(b ? [fade * (1 + 0.6 * b.amber.x), b.amber.x, 0.12 * b.roll.x, b.touch.x] : [0, 0, 0, 0], i * 4);
      });
      return gorge.shot(p, aspect, {
        lift: clamp(lift + 0.03 * graze.x, 0, 1.05), drip: drip.x, bow: bow.x, eye: eye.x, scan: [gazeX.x, 3, gazeZ.x],
        splash, force, glory: glory.x, near: near.x, jolt: jolt.x, boat, lamp,
      });
    },
    post: p => gorge.post(p),
    place: (shot, view, seen) => {
      seenAt = { shot, view };
      const top = pool.getBoundingClientRect().top, floor = tall ? dock.getBoundingClientRect().top - 6 : view.h;
      berths.forEach((b, i) => {
        const s = b && seen > 0.6 && b.z > -30 ? toScreen(shot.lens, view, [b.x + 0.2, 10.2, b.z]) : null, tag = tags[i]!;
        tag.hidden = !s || s.y > floor;
        if (!s || tag.hidden) return;
        tag.classList.toggle('is-on', i === hot || i === chosen);
        tag.setAttribute('aria-pressed', String(i === chosen));
        tag.style.opacity = ramp(b!.z, -30, -5).toFixed(2);
        tag.style.transform = `translate(${s.x.toFixed(1)}px,${(s.y - top).toFixed(1)}px)`;
      });
      const c = waiting() && seen > 0.6 ? toScreen(shot.lens, view, gorge.crossing(lift)) : null;
      grip.hidden = !c;
      if (!c) return;
      gripAt.x = c.x; gripAt.y = c.y;
      grip.style.transform = `translate(${c.x.toFixed(1)}px,${(c.y - top).toFixed(1)}px)`;
      const words = !hand || lift < 0.04 ? '向上拖，抬戟放行' : pull > ENOUGH ? '松手，放行' : '再高一点';
      if (gripText.textContent !== words) gripText.textContent = words;
    },
    frame: f => {
      feel(f.dt);
      if (instant()) {
        // 中途切到不放动画：把走到一半的事一步算完
        if (live) { live = false; fast(); }
        return;
      }
      // 开场要在进入画面之前摆好，否则滚到一半会看见它跳回去
      if (!begun) {
        begun = true;
        story();
        lift = REST; rate = 0; splash = 9; wet = false;
        for (const s of [bow, eye, glory, near, drip, jolt]) { s.x = s.to = 0; s.v = 0; }
      }
      if (f.seen < 0.3) return;
      live = true;
      for (let left = f.dt; left > 1e-4; left -= 1 / 60) tick(Math.min(left, 1 / 60));
    },
  };
}
