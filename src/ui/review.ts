/**
 * 审改动：一个文件一块碑，碑面上就是它的 diff。指针是那盏灯，选中看不懂的行就能问，看完的暂存，三块都亮了才推送。
 * 所有推进都用定时器，没有画布时照常走完；画面只从这里的状态取值。
 */
import type { Shot } from '../world/engine';
import { rayAt, toScreen } from '../world/lens';
import * as stele from '../world/realms/stele';
import type { View } from '../world/state';
import { $, Spring, clamp, poke, ramp, still, type Play } from './dom';
import { reach, type At } from './reach';

/** 一行：标记、缩进层数、代码 */
type Line = readonly [' ' | '+' | '-', number, string];
/** 选区落在 rows 这几行上时怎么解释，以及接着能问什么 */
interface Note { rows: readonly [number, number]; say: string; ask?: readonly (readonly [string, string])[]; fix?: true }
interface File { name: string; dir: string; first: number; lines: readonly Line[]; notes: readonly Note[] }

const FILES: readonly File[] = [
  {
    name: 'resume.go', dir: 'internal/provider/fc', first: 4,
    lines: [
      [' ', 0, 'func (p *Provider) resume(ctx, id) error {'],
      ['-', 1, 'p.spawn(ctx, id)'],
      ['-', 1, 'return p.rotateToken(id)'],
      ['+', 1, 'p.mu.Lock(id); defer p.mu.Unlock(id)'],
      ['+', 1, 'p.rotateToken(id)'],
      ['+', 1, 'return p.spawn(ctx, id)'],
      [' ', 0, '}'],
    ],
    notes: [
      { rows: [0, 0], say: '唤醒一台机器走的就是这个函数。八台一起醒，就有八个它同时在跑。' },
      { rows: [1, 1], say: '原来第一步就把机器启动了。这时令牌还没换，机器是拿着第 7 代醒来的。' },
      { rows: [2, 2], say: '原来启动之后才换令牌。中间有一小段空档，第 8 台就是在这时用了旧令牌。' },
      { rows: [1, 2], say: '原来先启动、后换令牌。机器一多，换得慢的那台就带着旧令牌跑起来了，第 8 台就是这么挂的。' },
      {
        rows: [3, 3], say: '先给这台机器上锁，换令牌和启动都做完才放开。同一台机器的另一次唤醒，得排在后面。',
        ask: [['八台会不会因此排成一队？', '不会。锁是按机器分的，一台一把，八台照样一起醒。']],
      },
      {
        rows: [4, 4], say: '先换令牌，再启动机器。机器醒来之前旧令牌就作废了，第 8 台没有机会再拿到第 7 代。',
        ask: [['反过来，先启动再换不行吗？', '原来就是那样写的。启动和换令牌之间有空档，机器会先拿旧令牌跑起来。'], ['旧令牌还能用吗？', '不能。换出第 8 代，第 7 代当场失效。']],
      },
      { rows: [5, 5], say: '最后才启动。机器一醒来，手里就是第 8 代令牌。' },
      { rows: [3, 5], say: '锁住这台机器，先换令牌，再启动。三步连着做，中间没有别人插得进来的空档。' },
      { rows: [1, 5], say: '就改了一件事：顺序。原来先启动再换令牌，现在锁住机器，先换令牌再启动。' },
      { rows: [6, 6], say: '函数到这里结束，上面那把锁也在这时自动放开。' },
    ],
  },
  {
    name: 'resume_test.go', dir: 'internal/provider/fc', first: 2,
    lines: [
      [' ', 0, 'func TestConcurrentResume(t *testing.T) {'],
      [' ', 1, 'gens := wakeAll(t, *vms)'],
      ['+', 1, 'fmt.Println("DEBUG", gens)'],
      [' ', 1, 'for i, gen := range gens {'],
      ['+', 2, 'if gen != want {'],
      ['+', 3, 't.Errorf("第 %d 台是旧令牌", i+1)'],
      ['+', 2, '}'],
    ],
    notes: [
      { rows: [0, 0], say: '这条测试让几台机器同时醒来，再看每台拿到的是不是新令牌。' },
      { rows: [1, 1], say: '一起唤醒指定的台数，收回每台手里的令牌代数。加到 8 台时挂掉的就是它。' },
      { rows: [2, 2], say: '这是查问题时留下的打印，测试用不到它，合进去只会让日志变吵。', fix: true, ask: [['删了会影响测试吗？', '不会。它只往日志里写一行，判断对错的是下面那几行。']] },
      { rows: [3, 3], say: '一台一台看过去。' },
      { rows: [4, 6], say: '只要有一台拿的不是最新的令牌，测试就失败，并说出是第几台。以后谁把顺序改回去，这里会先拦住。' },
    ],
  },
  {
    name: 'token.go', dir: 'internal/provider/fc', first: 3,
    lines: [
      [' ', 0, '// rotateToken 给 id 换下一代令牌'],
      ['+', 0, '// 调用前先锁住 id'],
      [' ', 0, 'func (p *Provider) rotateToken(id) error {'],
      ['-', 1, 'p.mu.Lock(id); defer p.mu.Unlock(id)'],
      [' ', 1, 'p.gen[id]++'],
      [' ', 1, 'return p.push(id)'],
      [' ', 0, '}'],
    ],
    notes: [
      { rows: [0, 0], say: '说明这个函数做什么：给一台机器换一代新令牌。' },
      { rows: [1, 1], say: '提醒以后写代码的人：锁由调用它的地方来拿，这里不再管。' },
      { rows: [2, 2], say: '换令牌的函数，resume.go 里先调用的就是它。' },
      {
        rows: [3, 3], say: '锁挪到 resume.go 里去了。这里要是再锁一次，它就会等自己放手，永远等不到。',
        ask: [['别处也在用这个函数吗？', '只有 resume 在用，它已经先锁好了。']],
      },
      { rows: [1, 3], say: '拿锁的地方换到了 resume.go，这里去掉一把，再补一句说明。' },
      { rows: [4, 4], say: '代数加一，第 7 代就变成第 8 代。' },
      { rows: [5, 5], say: '把新令牌交给这台机器，交到了才算换完。' },
      { rows: [6, 6], say: '函数到这里结束。' },
    ],
  },
];
/** 该删的那一行在哪块碑的第几行 */
const STRAY = { file: 1, row: 2 };
const SPAN = 4;                                    // 每行按几个字一段算刻痕的明暗
const LAMP = { out: 1.45, idle: [-3.4, 10.6] as const };   // 灯离碑面多远，没人碰时挂在哪里
const JOBS = [['完整测试', 312], ['竞态检查', 96]] as const;

const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
/** 等宽字里一个汉字占多宽 */
const cells = (s: string): number => [...s].reduce((n, c) => n + (c > '\u2e7f' ? 1 / 0.6 : 1), 0);
const split = (s: string): string[] => s.match(new RegExp(`.{1,${SPAN}}`, 'g'))!;
const chunks = (s: string): string => split(s).map(c => `<i>${esc(c)}</i>`).join('');
const SIGN = { ' ': '没改', '+': '新增', '-': '删除' } as const;

export function mountReview(): Play {
  const section = $('#review'), stage = $('.stage', section), slabs = $('#slabs'), tool = $('#review-tool'), aside = $('#review-aside'), panel = $('#changes');
  slabs.innerHTML = FILES.map((f, k) => `
    <div class="leaf" data-k="${k}">
      <p class="cap"><b>${chunks(f.name)}</b><span>${f.dir}</span></p>
      <ul role="listbox" aria-multiselectable="true" tabindex="0" id="slab-${k}" aria-label="${f.name} 的改动。上下键选行，按住 Shift 多选，回车解释">
        ${f.lines.map(([m, tab, code], i) => `<li role="option" id="ln-${k}-${i}" data-i="${i}" data-m="${m}" style="--tab:${tab}" aria-selected="false" aria-label="${SIGN[m]}：${esc(code).replace(/"/g, '&quot;')}"><s aria-hidden="true">${m === '-' ? '−' : m}</s><code aria-hidden="true">${chunks(code)}</code></li>`).join('')}
      </ul>
    </div>`).join('');
  tool.innerHTML = `<button type="button" data-do="explain">解释</button><button type="button" data-do="ask">就此提问</button><button type="button" data-do="fix">改掉这行</button>`;
  panel.innerHTML = `
    <header><h3>改动</h3><code>oryn/fc-resume-token</code><span></span></header>
    <ul class="files">${FILES.map((f, k) => `<li><button type="button" class="tick" role="checkbox" aria-checked="false" aria-label="暂存 ${f.name}" data-k="${k}"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3.6 8.4l2.9 2.9 5.9-6.4"/></svg></button><button type="button" class="file" data-k="${k}"><b>${f.name}</b><span></span></button></li>`).join('')}</ul>
    <p class="say" role="status"></p>
    <div class="acts"><button class="btn" type="button" data-do="stage"></button><button class="btn" type="button" data-do="push">推送并开 PR</button><a class="btn" href="#ship">看检查</a><button class="btn ghost" type="button" data-do="again">再审一遍</button></div>
    <p class="main-run"><i aria-hidden="true"></i><span></span></p>`;

  const boards = [...slabs.querySelectorAll<HTMLElement>('.leaf')], lists = boards.map(b => $('ul', b));
  const lines = boards.map(b => [...b.querySelectorAll<HTMLElement>('li')]);
  const bits = boards.map(b => [...b.querySelectorAll<HTMLElement>('i')]);
  const ticks = [...panel.querySelectorAll<HTMLButtonElement>('.tick')], names = [...panel.querySelectorAll<HTMLButtonElement>('.file')];
  const act = (root: HTMLElement, name: string): HTMLButtonElement => $<HTMLButtonElement>(`[data-do="${name}"]`, root);
  const total = $('header span', panel), title = $('h3', panel), branch = $('header code', panel), say = $('.say', panel), stageBtn = act(panel, 'stage'), pushBtn = act(panel, 'push'), againBtn = act(panel, 'again'), shipLink = $('a', panel), fixBtn = act(tool, 'fix');

  /* ---------- 状态 ---------- */
  let file = 0, wide = false, pushed = false, timer = 0;
  let pick: { a: number; b: number } | null = null;            // a 是起点，b 是现在停着的一端
  let mode: 'explain' | 'ask' | null = null, asked: number[] = [];
  let stray: 'there' | 'going' | 'gone' = 'there';
  const staged = FILES.map(() => false);
  const at = new Spring(0, 0, 3.1), back = new Spring(0, 0, 2.6), blaze = new Spring(0, 0, 2.2);
  const lit = FILES.map(() => new Spring(0, 0, 2.4)), hot = FILES.map(f => f.lines.map(() => new Spring(0, 0, 14)));
  const lamp = [new Spring(LAMP.idle[0], LAMP.idle[0], 9), new Spring(LAMP.idle[1], LAMP.idle[1], 9), new Spring(LAMP.out, LAMP.out, 5)] as const, cord = new Spring(LAMP.idle[0], LAMP.idle[0], 2.6);
  const grind = new Spring(0, 0, 2.6), spark = new Spring(0, 0, 9);

  const after = (ms: number, then: () => void): void => { clearTimeout(timer); timer = window.setTimeout(then, ms); };
  const span = (): [number, number] | null => pick && [Math.min(pick.a, pick.b), Math.max(pick.a, pick.b)];
  const live = (k: number, i: number): boolean => !(k === STRAY.file && i === STRAY.row && stray === 'gone');
  const count = (k: number, m: string): number => FILES[k]!.lines.filter((l, i) => l[0] === m && live(k, i)).length;
  const sum = (m: string): number => FILES.reduce((n, _, k) => n + count(k, m), 0);
  const tally = (plus: number, minus: number): string => `<ins>+${plus}</ins><del>−${minus}</del>`;

  /** 选区对应的解释：重合得最多的那一条 */
  function noteFor(): Note {
    const [a, b] = span()!, fit = (n: Note) => Math.max(0, Math.min(b, n.rows[1]) - Math.max(a, n.rows[0]) + 1) / (Math.max(b, n.rows[1]) - Math.min(a, n.rows[0]) + 1);
    return FILES[file]!.notes.reduce((best, n) => (fit(n) > fit(best) ? n : best));
  }
  function paint(): void {
    const sel = span(), all = staged.every(Boolean), left = staged.filter(s => !s).length;
    boards.forEach((b, k) => {
      const on = k === file && !wide;
      b.inert = !on;
      b.classList.toggle('is-on', on);
      b.classList.toggle('is-near', k === file);
      b.classList.toggle('is-lit', staged[k]);
      lines[k]!.forEach((l, i) => {
        const picked = on && !!sel && i >= sel[0] && i <= sel[1];
        l.setAttribute('aria-selected', String(picked));
        l.classList.toggle('is-gone', !live(k, i));
        hot[k]![i]!.to = picked ? 1 : 0;
      });
      if (pick && on) lists[k]!.setAttribute('aria-activedescendant', `ln-${k}-${pick.b}`); else lists[k]!.removeAttribute('aria-activedescendant');
      ticks[k]!.setAttribute('aria-checked', String(staged[k]));
      ticks[k]!.disabled = pushed;
      names[k]!.setAttribute('aria-current', String(on));
      $('span', names[k]!).innerHTML = tally(count(k, '+'), count(k, '-'));
      lit[k]!.to = staged[k] ? 1 : 0;
    });
    total.innerHTML = tally(sum('+'), sum('-'));
    at.to = file; back.to = wide ? 1 : 0;
    title.textContent = pushed ? '#318 修并发唤醒时的旧令牌' : '改动';
    branch.hidden = pushed;
    stageBtn.hidden = pushed || all; pushBtn.hidden = pushed; shipLink.hidden = againBtn.hidden = !pushed;
    stageBtn.textContent = staged[file] ? '取消暂存' : '看过了，暂存';
    stageBtn.classList.toggle('ghost', staged[file]!);
    pushBtn.disabled = !all;
    pushBtn.classList.toggle('call', all);
    pushBtn.classList.toggle('ghost', !all);
    pushBtn.title = all ? '' : `还有 ${left} 个文件没暂存`;
    section.classList.toggle('is-pushed', pushed);
    const open = !!sel && !!mode;
    tool.hidden = !sel || wide;
    fixBtn.hidden = !(sel && file === STRAY.file && sel[0] <= STRAY.row && sel[1] >= STRAY.row && stray === 'there');
    for (const m of ['explain', 'ask'] as const) act(tool, m).setAttribute('aria-pressed', String(open && mode === m));
    aside.hidden = !open;
    section.classList.toggle('is-asking', open);
    poke();
  }
  /** 解释卡：旁路提问的回答写在这里，主线程的进度在卡脚照常走 */
  function card(): void {
    const n = noteFor(), [a, b] = span()!, f = FILES[file]!, quote = f.lines.slice(a, b + 1).map(l => l[2]);
    const said = mode === 'explain' ? [`<p>${n.say}</p>`] : [], rest = (n.ask ?? []).map((_, i) => i).filter(i => !asked.includes(i));
    for (const i of asked) said.push(`<p class="q">${n.ask![i]![0]}</p><p>${n.ask![i]![1]}</p>`);
    aside.innerHTML = `<header><h3>${mode === 'explain' ? '解释' : '就此提问'}</h3><code>${esc(quote[0]!)}${quote.length > 1 ? ` 等 ${quote.length} 行` : ''}</code><button type="button" class="shut" aria-label="关掉"><svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></button></header>
      <div class="said" aria-live="polite">${said.join('')}</div>
      ${rest.length || (mode === 'ask' && !asked.length) ? `<div class="asks">${rest.map(i => `<button type="button" data-q="${i}">${n.ask![i]![0]}</button>`).join('')}${mode === 'ask' && !n.ask ? '<button type="button" data-q="-1">为什么要这样改？</button>' : ''}</div>` : ''}
      ${n.fix && stray === 'there' ? '<button type="button" class="btn small call" data-do="fix">改掉这行</button>' : ''}
      <p class="main-run"><i aria-hidden="true"></i><span></span></p>`;
    tell();
  }
  function select(a: number, b = a): void {
    if (!live(file, b)) return;
    const was = span();
    pick = { a, b };
    const now = span()!;
    if (!was || was[0] !== now[0] || was[1] !== now[1]) { asked = []; if (mode) card(); }
    paint();
  }
  function clear(): void { pick = null; mode = null; paint(); }
  function open(m: 'explain' | 'ask'): void {
    if (!pick) return;
    if (mode === m) mode = null;
    else { mode = m; asked = []; card(); }
    paint();
  }
  /** 走到某块碑前。每块碑先替你选好一行最值得问的，工具条因此一眼可见 */
  function go(k: number): void {
    clearTimeout(timer);
    file = clamp(k, 0, FILES.length - 1); wide = false; mode = null;
    const first = FILES[file]!.first;
    pick = pushed || !live(file, first) ? null : { a: first, b: first };
    paint();
  }
  function toggle(k: number): void {
    const f = FILES[k]!, on = !staged[k];
    if (pushed) return;
    if (k !== file || wide) go(k);
    clearTimeout(timer);
    staged[k] = on; mode = null;
    const left = staged.filter(s => !s).length, loose = staged[STRAY.file] && stray === 'there';
    say.textContent = !on ? `${f.name} 取消暂存了。` : left ? `${f.name} 暂存了，还有 ${left} 个文件没看。` : loose ? 'resume_test.go 里还留着一行调试打印，真要带上吗？' : '三个文件都看过了，可以推送。';
    // 先看着这块碑亮起来，再走向下一块没看的；都看完了就退后，三块同框
    if (on) after(1500, () => {
      if (left) { const next = staged.findIndex((s, i) => !s && i > k); go(next < 0 ? staged.indexOf(false) : next); return; }
      wide = true; pick = null; paint();
    });
    const here = document.activeElement === stageBtn;
    paint();
    if (here && stageBtn.hidden) pushBtn.focus({ preventScroll: true });
  }
  function fix(): void {
    if (stray !== 'there') return;
    stray = 'going'; mode = null; pick = null;
    say.textContent = '交给 Agent 了：删掉这行调试打印。';
    grind.x = 0; grind.to = 0;
    paint();
    lists[file]!.focus({ preventScroll: true });
    after(900, () => {
      grind.to = 1; spark.to = 1; poke();
      after(still.matches ? 0 : 1900, () => {
        stray = 'gone'; spark.to = 0;
        const again = staged[STRAY.file];
        staged[STRAY.file] = false;
        say.textContent = again ? '删好了，+4 变成 +3。文件又变了，再暂存一次。' : '删好了，这个文件从 +4 变成 +3。';
        paint();
      });
    });
  }
  function push(): void {
    if (pushed || !staged.every(Boolean)) return;
    clearTimeout(timer);
    pushed = true; wide = true; mode = null; pick = null;
    say.textContent = `推上去了，PR 已经开好，${stray === 'gone' ? '' : '那行调试打印也在里面，'}检查开始跑了。`;
    blaze.to = 1;
    window.setTimeout(() => { blaze.to = 0.22; poke(); }, 1100);
    paint();
    shipLink.focus({ preventScroll: true });
  }
  function again(): void {
    pushed = false; stray = 'there'; staged.fill(false); blaze.to = 0;
    say.textContent = HELLO;
    go(0);
    names[0]!.focus({ preventScroll: true });
  }
  const HELLO = '看不懂哪行，在碑上选中它就能问。';

  /* ---------- 主线程照常在跑 ---------- */
  let job = 0, done = 118;
  function tell(): void {
    const [name, all] = JOBS[job]!;
    for (const el of section.querySelectorAll<HTMLElement>('.main-run')) {
      el.style.setProperty('--run', (done / all).toFixed(3));
      $('span', el).textContent = `${el.closest('#review-aside') ? '主线程没停，' : '主线程在跑'}${name} ${done} / ${all}`;
    }
  }
  let ticking = 0;
  new IntersectionObserver(e => {
    clearInterval(ticking);
    if (e.some(x => x.isIntersecting)) ticking = window.setInterval(() => { if (++done > JOBS[job]![1]) { job = 1 - job; done = 0; } tell(); }, 420);
  }).observe(panel);

  /* ---------- 按钮与键盘 ---------- */
  names.forEach((b, k) => b.addEventListener('click', () => go(k)));
  ticks.forEach((b, k) => b.addEventListener('click', () => toggle(k)));
  stageBtn.addEventListener('click', () => toggle(file));
  pushBtn.addEventListener('click', push);
  againBtn.addEventListener('click', again);
  act(tool, 'explain').addEventListener('click', () => open('explain'));
  act(tool, 'ask').addEventListener('click', () => open('ask'));
  fixBtn.addEventListener('click', fix);
  const shut = (): void => { mode = null; paint(); lists[file]!.focus({ preventScroll: true }); };
  aside.addEventListener('click', e => {
    const b = e.target instanceof Element ? e.target.closest('button') : null;
    if (!b) return;
    if (b.classList.contains('shut')) shut();
    else if (b.dataset['do'] === 'fix') fix();
    else if (b.dataset['q'] === '-1') { mode = 'explain'; card(); paint(); }
    else { asked.push(Number(b.dataset['q'])); card(); paint(); $<HTMLButtonElement>('.shut', aside).focus({ preventScroll: true }); }
  });
  aside.addEventListener('keydown', e => { if (e.key === 'Escape') shut(); });
  lists.forEach((l, k) => l.addEventListener('keydown', e => {
    if (k !== file || wide) return;
    const last = FILES[k]!.lines.length - 1, from = pick?.b ?? -1;
    const step = e.key === 'ArrowDown' ? 1 : e.key === 'ArrowUp' ? -1 : 0;
    if (step) {
      let to = clamp(pick ? from + step : step > 0 ? 0 : last, 0, last);
      if (!live(k, to)) to = clamp(to + step, 0, last);
      select(e.shiftKey && pick ? pick.a : to, to);
    } else if (e.key === 'Home' || e.key === 'End') select(e.key === 'Home' ? 0 : last);
    else if (e.key === 'Enter' || e.key === ' ') open('explain');
    else if (e.key === 'Escape') { if (mode) shut(); else clear(); }
    else if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') { go(file + (e.key === 'ArrowRight' ? 1 : -1)); lists[file]!.focus({ preventScroll: true }); }
    else return;
    e.preventDefault();
  }));

  /* ---------- 灯与手 ---------- */
  let seen: { shot: Shot; view: View } | null = null, mouse = true, from: { at: At; row: number | null } | null = null, slide = 0;
  stage.addEventListener('pointerdown', e => { mouse = e.pointerType === 'mouse'; }, true);
  const rowAt = (p: At): number | null => {
    const el = document.elementFromPoint(p.x, p.y)?.closest<HTMLElement>('#slabs [role="option"]');
    return el && Number(el.closest<HTMLElement>('.leaf')!.dataset['k']) === file && !wide ? Number(el.dataset['i']) : null;
  };
  /** 把灯挪到指针那里：指针在碑外时，灯停在碑所在的平面上 */
  function light(p: At | null): void {
    if (!p) { lamp[0].to = stele.foot(file)[0] + LAMP.idle[0]; lamp[1].to = LAMP.idle[1]; return; }
    if (!seen) return;
    const { from: o, dir } = rayAt(seen.shot.lens, seen.view, p.x, p.y), [x, z] = stele.foot(file), t = (z + LAMP.out - o[2]) / dir[2];
    if (t <= 0) return;
    lamp[0].to = clamp(o[0] + dir[0] * t, x - 7.5, x + 8);
    lamp[1].to = clamp(o[1] + dir[1] * t + 0.7, 1, 15);
  }
  const pointed = (p: At): number | null => {
    if (!seen) return null;
    const { from: o, dir } = rayAt(seen.shot.lens, seen.view, p.x, p.y);
    return stele.touch(o, dir)?.k ?? null;
  };
  let lead: At | null = null;                       // 灯跟着的指针；离开本章就回到老地方
  reach('review', {
    over: p => { lead = p; light(p); if (!p) return; const k = pointed(p); return k !== null && (wide || k !== file); },
    grab: p => {
      const row = rowAt(p);
      if (row === null && mouse && pointed(p) === null) return false;
      from = { at: p, row }; lead = p; light(p);
      if (row !== null && mouse) select(row);
      return true;
    },
    drag: p => {
      lead = p; light(p);
      if (mouse) { const row = rowAt(p); if (row !== null && from?.row != null) select(from.row, row); } else slide = p.x - from!.at.x;
    },
    drop: (p, moved) => {
      if (!moved && from) {
        const k = pointed(p);
        if (from.row !== null) { if (!mouse) select(from.row); } else if (k !== null && (wide || k !== file)) go(k);
      } else if (!mouse && Math.abs(slide) > 48 && !wide) go(file + (slide < 0 ? 1 : -1));
      from = null; slide = 0;
      if (!mouse) lead = null;
    },
  });

  say.textContent = HELLO;
  go(0); tell();

  /* ---------- 画面 ---------- */
  const rows = new Float32Array(stele.COUNT * stele.ROWS * 4);
  let laid = 0, lamped = '';
  /** 排版换算成 CSS：碑面 1 米 = m 个 CSS 像素，再由单应变换贴到场景里 */
  function lay(aspect: number): stele.Sheet {
    const s = stele.sheet(aspect), m = aspect < 1 ? 37.2 : 56;
    if (laid !== m) {
      laid = m;
      const set = { '--m': `${m}px`, '--row': s.row, '--sign': s.sign + stele.WIDTH / 2, '--left': s.left + stele.WIDTH / 2, '--char': s.char, '--step': s.tab, '--cap': stele.HEIGHT(s) - stele.ROWS * s.row };
      for (const k in set) slabs.style.setProperty(k, String(set[k as keyof typeof set]));
    }
    return s;
  }
  function pin(q: { x: number; y: number }[], w: number, h: number): string {
    const [a, b, c, d] = q as [At, At, At, At];
    const dx1 = b.x - c.x, dx2 = d.x - c.x, dx3 = a.x - b.x + c.x - d.x, dy1 = b.y - c.y, dy2 = d.y - c.y, dy3 = a.y - b.y + c.y - d.y;
    const den = dx1 * dy2 - dx2 * dy1, g = (dx3 * dy2 - dx2 * dy3) / den, k = (dx1 * dy3 - dx3 * dy1) / den;
    const m = [(b.x - a.x + g * b.x) / w, (b.y - a.y + g * b.y) / w, 0, g / w, (d.x - a.x + k * d.x) / h, (d.y - a.y + k * d.y) / h, 0, k / h, 0, 0, 1, 0, a.x, a.y, 0, 1];
    return `matrix3d(${m.map(v => v.toFixed(7)).join(',')})`;
  }
  const extent = (s: stele.Sheet, k: number, i: number): [number, number] => {
    const [, tab, code] = FILES[k]!.lines[i]!, u = s.left + tab * s.tab * s.char;
    return [u, u + cells(code) * s.char];
  };
  /** 灯在哪边，刻痕的亮边就在背光的那一侧；离灯越远越平 */
  function rake(s: stele.Sheet): void {
    const [x] = stele.foot(file), lx = lamp[0].x - x, ly = lamp[1].x, key = `${file}|${lx.toFixed(2)}|${ly.toFixed(2)}|${laid}`;
    if (key === lamped) return;
    lamped = key;
    let n = 0;
    const { name, lines: code } = FILES[file]!;
    const carved = [[name, s.sign, 12.55, 0.313] as const, ...code.map((l, i) => [l[2], extent(s, file, i)[0], s.top - (i + 0.5) * s.row, s.char] as const)];
    for (const [text, left, y, char] of carved) {
      let u = left;
      for (const c of split(text)) {
        const w = cells(c) * char, dx = u + w / 2 - lx, dy = ly - y, r = Math.hypot(dx, dy), k = 1 / (1 + (r * r) / 9), bit = bits[file]![n++]!;
        bit.style.setProperty('--x', ((dx / (r + 0.5)) * 1.15).toFixed(2));
        bit.style.setProperty('--y', ((dy / (r + 0.5)) * 1.15).toFixed(2));
        bit.style.setProperty('--k', k.toFixed(2));
        u += w;
      }
    }
  }

  return {
    section: 'review',
    frame: f => {
      if (lead) light(lead); else light(null);
      lamp[2].to = stele.foot(file)[1] + LAMP.out;
      cord.to = lamp[0].to;
      for (const s of [at, back, blaze, grind, spark, cord, ...lamp, ...lit, ...hot.flat()]) s.step(f.dt);
    },
    shot: (p, aspect) => {
      const s = stele.sheet(aspect), [a, b] = extent(s, STRAY.file, STRAY.row), id = STRAY.file * stele.ROWS + STRAY.row;
      FILES.forEach((f, k) => f.lines.forEach(([m], i) => rows.set([m === '+' ? 1 : m === '-' ? -1 : 0, hot[k]![i]!.x, ...extent(s, k, i)], (k * stele.ROWS + i) * 4)));
      const g = stray === 'there' ? -1 : id;
      return stele.shot(p, aspect, {
        at: at.x, wide: back.x, lit: lit.map(s => s.x), blaze: blaze.x, rows,
        lamp: [lamp[0].x, lamp[1].x, lamp[2].x], cord: [cord.x, lamp[2].x],
        grind: [g, a - 0.4 + (b - a + 0.8) * grind.x, spark.x, STRAY.file],
      });
    },
    post: p => { const base = stele.post(p); return { ...base, bloom: base.bloom! + 0.1 * blaze.x }; },
    place: (shot, view, weight) => {
      seen = { shot, view };
      const o = stage.getBoundingClientRect(), aspect = view.w / view.h, s = lay(aspect), show = ramp(weight, 0.25, 0.85);
      slabs.style.opacity = show.toFixed(3);
      section.classList.toggle('is-off', show < 0.5);
      if (show < 0.02) return;
      const w = stele.WIDTH * laid, h = stele.HEIGHT(s) * laid;
      boards.forEach((b, k) => {
        const q = stele.corners(k, s).map(c => toScreen(shot.lens, view, c)), ok = q.every(c => c) && q[1]!.x > 0 && q[0]!.x < view.w;
        // 只调透明度：visibility 会让键盘焦点落不到正要走近的那块碑上
        if (!ok) { b.style.opacity = '0'; return; }
        b.style.transform = pin(q.map(c => ({ x: c!.x - o.left, y: c!.y - o.top })), w, h);
        b.style.opacity = (0.45 + 0.55 * clamp(1 - Math.abs(k - at.x)) * (1 - back.x) + 0.35 * back.x * lit[k]!.x).toFixed(3);
      });
      const cut = lines[STRAY.file]![STRAY.row]!;
      cut.style.setProperty('--cut', stray === 'there' ? '0%' : `${(grind.x * 104).toFixed(1)}%`);
      rake(s);
      const sel = span();
      if (!sel || aspect < 1) return;
      // 工具条跟在选区最后一行的代码后面；解释卡从碑脚伸出来
      const [x, z] = stele.foot(file), spot = (u: number, y: number) => toScreen(shot.lens, view, [x + u, y, z]);
      const end = spot(extent(s, file, sel[1])[1] + 0.4, s.top - (sel[1] + 0.5) * s.row);
      if (!end) return;
      tool.style.transform = `translate(${Math.min(end.x - o.left, view.w - tool.offsetWidth - 10).toFixed(1)}px,${(end.y - o.top - tool.offsetHeight / 2).toFixed(1)}px)`;
      if (aside.hidden) return;
      const low = spot(-5, s.top - stele.ROWS * s.row)!, ah = aside.offsetHeight;
      aside.style.transform = `translate(${(low.x - o.left - 36).toFixed(1)}px,${Math.min(low.y - o.top + 8, view.h - ah - 20).toFixed(1)}px)`;
    },
  };
}
