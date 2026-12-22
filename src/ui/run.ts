/** 工具卡：滚动就是执行进度。往回滚，执行也倒着走。 */
import { $, clamp, type Frame } from './dom';

interface Step { code: string; out?: string; fail?: boolean; value?: string }
const PSEUDO: Step[] = [
  { code: '<k>cd</k> internal/provider/fc' },
  { code: '<k>for</k> n <k>in</k> [1, 2, 4, 8]:', value: 'n = 8' },
  { code: '  go test <s>-race -run</s> TestConcurrentResume <s>-args -vms=</s>{n}', fail: true, out: 'PASS  vms=1  1.84s\nPASS  vms=2  2.61s\nPASS  vms=4  3.37s\nFAIL  vms=8  第 8 台唤醒时，令牌仍是第 7 代' },
];
const DIFF = [
  ['', 'func (p *Provider) resume(ctx, id) error {'],
  ['-', '    p.spawn(ctx, id)'],
  ['-', '    return p.rotateToken(id)'],
  ['+', '    p.mu.Lock(id); defer p.mu.Unlock(id)'],
  ['+', '    p.rotateToken(id)'],
  ['+', '    return p.spawn(ctx, id)'],
];

export function mountRun(): (f: Frame) => void {
  const host = $('#run');
  host.innerHTML = `
    <article class="card" data-card="0"><header><b>bash</b><span>从 1 台加到 8 台，并发唤醒</span><em></em></header>
      <div class="body"><div class="code">${PSEUDO.map(s => `<div class="ln${s.fail ? ' can-fail' : ''}"><code>${s.code}</code>${s.value ? `<var>${s.value}</var>` : ''}</div>`).join('')}</div><pre class="out"></pre></div></article>
    <article class="card" data-card="1"><header><b>edit</b><span>先换令牌再启动，整段持锁</span><em></em></header>
      <div class="body"><div class="code diff">${DIFF.map(([m, t]) => `<div class="ln" data-m="${m}"><code>${t}</code></div>`).join('')}</div></div></article>
    <article class="card" data-card="2"><header><b>bash</b><span>再跑一遍 8 台</span><em></em></header>
      <div class="body"><pre class="out"></pre></div></article>`;
  const cards = [...host.querySelectorAll<HTMLElement>('.card')];
  const lines = [...cards[0]!.querySelectorAll<HTMLElement>('.ln')];
  const out = cards[0]!.querySelector<HTMLElement>('.out')!;
  const diff = [...cards[1]!.querySelectorAll<HTMLElement>('.ln')];
  const out2 = cards[2]!.querySelector<HTMLElement>('.out')!;
  const results = PSEUDO[2]!.out!.split('\n');
  const set = (c: HTMLElement, state: string, em: string) => { if (c.dataset['s'] !== state) { c.dataset['s'] = state; c.querySelector('em')!.textContent = em; } };
  let key = '';

  return f => {
    const t = clamp((f.p - 0.06) / 0.8) * 16;       // 16 拍
    const beat = Math.floor(t);
    if (String(beat) === key) return;
    key = String(beat);
    const at = beat < 1 ? 0 : beat < 2 ? 1 : 2;
    const n = clamp(beat - 1, 0, 4);
    const failed = n >= 4;
    lines.forEach((l, i) => { l.dataset['s'] = failed ? (i === 2 ? 'fail' : 'done') : i === at ? 'now' : i < at ? 'done' : 'wait'; });
    out.innerHTML = results.slice(0, n).map(r => `<span class="${r.startsWith('FAIL') ? 'bad' : ''}">${r}</span>`).join('\n');
    lines[1]!.querySelector('var')!.textContent = `n = ${[1, 1, 2, 4, 8][Math.min(n + (failed ? 0 : 1), 4)]}`;
    set(cards[0]!, beat < 7 ? 'open' : 'shut', failed ? '失败' : '运行中');
    cards[0]!.classList.toggle('is-bad', failed);
    set(cards[1]!, beat < 7 ? 'none' : beat < 13 ? 'open' : 'shut', beat < 12 ? '写入中' : '+3 -2');
    diff.forEach((l, i) => l.classList.toggle('in', beat - 7 >= i));
    set(cards[2]!, beat < 13 ? 'none' : 'open', beat < 15 ? '运行中' : '通过');
    cards[2]!.classList.toggle('is-good', beat >= 15);
    out2.textContent = beat < 14 ? '' : beat < 15 ? 'PASS  vms=4  3.29s' : 'PASS  vms=4  3.29s\nPASS  vms=8  3.92s';
  };
}
