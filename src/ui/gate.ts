/**
 * 凭据代理：左边是机器里看得到的，右边是上游收到的，中间那座碑是控制面。
 * 请求是一粒贴着水面飞的光：带着占位符从沙暴里出来，穿过碑才变成真值；回显走反方向。输入只留在页面里。
 */
import * as storm from '../world/realms/storm';
import { rayAt } from '../world/lens';
import type { View } from '../world/state';
import { $, Spring, clamp, poke, ramp, still, type Play } from './dom';
import { reach } from './reach';

const mask = (s: string): string => (s.length <= 8 ? '•'.repeat(s.length) : `${s.slice(0, 4)}${'•'.repeat(Math.min(s.length - 8, 12))}${s.slice(-4)}`);
function ph(s: string): string {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return `oryn-ph-${(h >>> 0).toString(16).padStart(8, '0')}`;
}
/** 单程秒数；同时在途的请求数（着色器里的 PULSES） */
const TRIP = 1.5, LANES = 4;

export function mountGate(): Play {
  const host = $('#gate');
  host.innerHTML = `
    <div class="side"><h3>Agent 的机器里</h3><pre><i>POST</i> /v1/messages\n<i>authorization:</i> Bearer <mark data-at="ask"></mark></pre><pre class="back"><i>200</i> 回显的密钥\n<mark data-at="echo"></mark></pre></div>
    <div class="pillar"><span>控制面</span></div>
    <div class="side up"><h3>上游收到的</h3><pre><i>POST</i> /v1/messages\n<i>authorization:</i> Bearer <mark class="real" data-at="got"></mark></pre><pre class="back"><i>200</i> 回显的密钥\n<mark class="real" data-at="sent"></mark></pre></div>
    <form class="try"><label for="gate-in">编一个假密钥，看它怎么过去</label><input id="gate-in" value="sk-demo-9f27c1a84b" maxlength="40" autocomplete="off" spellcheck="false" /><button type="submit" class="btn small">发一次请求</button></form>`;
  const input = $<HTMLInputElement>('#gate-in'), marks = Object.fromEntries([...host.querySelectorAll<HTMLElement>('mark')].map(m => [m.dataset['at']!, m]));
  const gap = $('.back', host), first = $('.side pre', host), pillar = $('.pillar', host), parts = [$('#vault .head'), host];
  const put = (at: string, key: string): void => {
    const el = marks[at]!, text = !key ? '（空）' : at === 'ask' || at === 'echo' ? ph(key) : mask(key);
    if (el.textContent !== text) el.textContent = text;
  };
  const all = (key: string): void => { for (const at in marks) put(at, key); };

  /** t：0 出发，1 到碑前，2 上游，3 回到碑前，4 回到机器 */
  const trips: { key: string; t: number }[] = [];
  const blaze = new Spring(0, 0, 3.2), crash = new Spring(0, 0, 2.2);
  function send(): void {
    const key = input.value.trim();
    put('ask', key);
    if (still.matches || document.documentElement.classList.contains('no-gl')) { all(key); return; }
    // 连着敲键时合并：还没走远的那一粒直接换成新的内容
    const young = trips.find(p => p.t < 0.35);
    if (young) young.key = key; else { if (trips.length === LANES) { const old = trips.shift()!; if (old.t < 2) put('got', old.key); } trips.push({ key, t: 0 }); }
    poke();
  }
  input.addEventListener('input', send);
  $('form', host).addEventListener('submit', e => { e.preventDefault(); send(); });
  all(input.value);

  let view: View = { w: 1, h: 1 }, near = 100;
  reach('vault', {
    over: at => !!at && at.x < view.w * 0.45 && parts[0]!.style.opacity === '1',
    grab: at => parts[0]!.style.opacity === '1' && at.x < view.w * 0.45,
    drop: (_at, moved) => { if (!moved) { crash.x = 1; crash.v = 0; crash.to = 0; blaze.x = Math.max(blaze.x, 0.8); poke(); } },
  });
  const lane = new Float32Array(4 * LANES);

  return {
    section: 'vault',
    frame(f) {
      const o = (still.matches ? 1 : ramp(f.lag, 0.4, 0.54)).toFixed(3); parts.forEach(el => { el.style.opacity = +o === 1 ? '1' : o; });
      blaze.step(f.dt); crash.step(f.dt);
      for (const p of trips) {
        const was = p.t; p.t += f.dt / (TRIP / 2);
        const pass = (m: number) => was < m && p.t >= m;
        if (pass(1)) blaze.x = Math.max(blaze.x, 1);
        if (pass(2)) { put('got', p.key); put('sent', p.key); }
        if (pass(3)) blaze.x = Math.max(blaze.x, 0.6);
        if (pass(4)) put('echo', p.key);
      }
      while (trips[0] && trips[0].t >= 4.3) trips.shift();
      if (trips.length) poke();
    },
    shot(p, aspect) {
      const s = storm.shot(p, aspect), wind = s.values['wind'] as number[], front = s.values['front'] as number[];
      wind[1] = wind[1]! + 1.6 * blaze.x + 1.2 * crash.x;
      wind[3] = Math.max(wind[3]!, crash.x);
      front[3] = front[3]! + 120 * crash.x;
      s.values['dim'] = (s.values['dim'] as number) * (1 - 0.5 * crash.x);
      // 光贴着水面飞：两侧的行程按画面宽度取，手机上也走满全程
      const reachX = (near * aspect * 0.62) / s.lens.focal, h = (s.values['pillarH'] as number[])[0]!;
      lane.fill(0);
      trips.forEach((q, i) => {
        const out = q.t < 2, u = out ? q.t - 1 : 3 - q.t, x = Math.sign(u) * (h + (reachX - h) * Math.abs(u) ** 1.25);
        lane.set([x, out ? 1 : -1, clamp(q.t * 5) * clamp((4.3 - q.t) * 3.3), Math.abs(x) < h ? 0 : 1], i * 4);
      });
      s.values['pulse'] = lane;
      return s;
    },
    post: storm.post,
    place(s, v) {
      const c = s.values['pillarC'] as number[], h = s.values['pillarH'] as number[], l = s.lens;
      view = v;
      // 光从两张卡之间的空隙穿过去
      const top = gap.offsetHeight ? gap.getBoundingClientRect().top : first.getBoundingClientRect().bottom + 40, ray = rayAt(l, v, v.w / 2, top - 20), k = (c[2]! + h[2]! + 2 - l.pos[2]) / ray.dir[2];
      s.values['lane'] = Math.max(1.5, l.pos[1] + ray.dir[1] * k);
      near = Math.max(l.pos[2] - c[2]! - h[2]!, 0.1);
      pillar.style.width = `${((2 * h[0]! * l.focal) / near * v.h).toFixed(1)}px`;
    },
  };
}
