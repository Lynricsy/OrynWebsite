import { PX, COLS } from '../workbench/screens';
import type { Vitrine, VitrineLayer } from '../../engine/vitrine';

/**
 * The middle pane's conversation, re-laid out in DOM (Oryn light theme, 1:1 with the capture's bash card)
 * so it can execute, fold and be selected. It is laid out in the middle pane's own CSS px (origin = the
 * pane's top-left) and rendered at ZOOM× so the camera can come close without upscaling.
 *
 * Shared by transcript (executes the bash card) and selection (adds the reply text to select).
 */
export const ZOOM = 1.6;
const M = COLS.M;
/** Card box in the pane (CSS px of the capture). */
export const CARD = { x: 21.5, y: 349.5, w: 656.5 } as const;

/** bash pseudo rows (same call as the capture: readme-shots BASH_ARGS). */
const ROWS = /* html */`
  <div class="tv-pseudo-row" data-r="0" style="padding-inline-start:2ch"><span class="tv-pseudo-lead"></span><span class="hljs-title">cd(</span><span class="hljs-string">"internal/providerrt"</span><span class="hljs-operator">)</span></div>
  <div class="tv-pseudo-row" data-r="1" style="padding-inline-start:2ch"><span class="tv-pseudo-lead"></span><span class="hljs-keyword">for </span><span class="hljs-variable">n</span><span class="hljs-keyword"> in </span><span class="hljs-operator">[</span><span class="hljs-number" data-n="1">1</span><span class="hljs-operator">, </span><span class="hljs-number" data-n="2">2</span><span class="hljs-operator">, </span><span class="hljs-number" data-n="4">4</span><span class="hljs-operator">, </span><span class="hljs-number" data-n="8">8</span><span class="hljs-operator">]:</span><span class="tv-pseudo-meta tr-loop"></span><span class="tv-pseudo-ann tr-ann">‹ <span class="hljs-variable">n</span> = <span class="hljs-string tr-n"></span> ›</span></div>
  <div class="tv-pseudo-row" data-r="2" style="padding-inline-start:4ch"><span class="tv-pseudo-lead"></span><span class="tr-x tv-pseudo-fail">× </span><span class="hljs-title">go test</span><span> -race -run </span><span class="hljs-string">TestConcurrentResume</span><span> -count=1 . -args -vms=</span><span class="hljs-variable">{n}</span><span class="tv-pseudo-meta tr-time"></span></div>
  <div class="tv-pseudo-row" data-r="3" style="padding-inline-start:4ch"><span class="tv-pseudo-lead"></span><span class="hljs-operator">or </span><span class="hljs-title">exit(</span><span class="hljs-number">1</span><span class="hljs-operator">)</span></div>
  <div class="tv-pseudo-row" data-r="4" style="padding-inline-start:2ch"><span class="tv-pseudo-lead"></span><span class="hljs-operator">and </span><span class="hljs-title">go vet</span><span> ./...</span></div>`;

/** Output lines of the run (go test -v style), revealed step by step. */
export const OUT = [
  '=== RUN   TestConcurrentResume',
  '--- PASS: TestConcurrentResume/vms=1 (1.84s)',
  '--- PASS: TestConcurrentResume/vms=2 (2.61s)',
  '=== RUN   TestConcurrentResume/vms=4',
  '    resume_test.go:88: 4 台并发唤醒：thaw-pending 已全部清除，令牌代数 7 → 8',
  '--- PASS: TestConcurrentResume/vms=4 (3.37s)',
  '=== RUN   TestConcurrentResume/vms=8',
  '    resume_test.go:97: 第 8 台唤醒时 vsock 令牌仍是第 7 代',
  '--- FAIL: TestConcurrentResume/vms=8 (4.12s)',
] as const;

const THINK = '第 8 台挂在令牌代数上：spawn 遇到 Paused 直接 resume，既没先 finishThaw，也没轮换 guest 令牌——赶上竞态的那台和快照源共用同一代令牌。轮换得挪进持锁的恢复段里，和解冻放在一起。';

/** The agent's reply after the failed run — selection's selectable body. */
export const REPLY_HTML = /* html */`
  <p>8 台并发时，第 8 台在 <code>finishThaw</code> 之前就被 <code>spawn</code> 直接 resume 了：令牌轮换排在解冻之后，赶上竞态的那台拿到的还是第 7 代令牌。</p>
  <p><span class="tr-sel-target">把令牌轮换挪进 <code>resumeLocked</code>，在持锁的同一段里先解冻、再换代、最后恢复运行</span>，就不会有一台 guest 看到旧令牌。我先补上这个顺序，再从 1 台重新跑到 8 台。</p>`;

const ICON_TERMINAL = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><rect x="1.5" y="2.5" width="13" height="11" rx="2" fill="none" stroke="currentColor" stroke-width="1.3"/><path d="M4.5 6l2 2-2 2M8 10.5h3.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/></svg>';
const ICON_BRAIN = '<svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M6 2.5a2 2 0 0 0-2 2 2 2 0 0 0-1.5 3.3A2.2 2.2 0 0 0 4 11.5a2 2 0 0 0 2 2V2.5zm4 0a2 2 0 0 1 2 2 2 2 0 0 1 1.5 3.3 2.2 2.2 0 0 1-1.5 3.7 2 2 0 0 1-2 2V2.5z" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></svg>';
const ICON_CHEVRON = '<svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true"><path d="M4.5 2.5 8 6l-3.5 3.5" fill="none" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>';
const svg16 = (d: string) => `<svg viewBox="0 0 16 16" width="15" height="15" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
const ICON_CLIP = svg16('M10.5 4.5 5.4 9.6a1.6 1.6 0 0 0 2.3 2.3l5-5a3 3 0 0 0-4.3-4.3L3.3 7.7a4.4 4.4 0 0 0 6.2 6.2l3.8-3.8');
const ICON_LIST = svg16('M2.5 4l1 1 1.8-2M2.5 9l1 1 1.8-2M7.5 4.5h6M7.5 9.5h6M7.5 13h6');
const ICON_TARGET = svg16('M14 8a6 6 0 1 1-6-6M11 8a3 3 0 1 1-3-3M8 8l5.5-5.5M11 2.5h2.5V5');
const ICON_BOLT = svg16('M9 1.8 3.8 9h4l-1 5.2L12.2 7h-4z');
const ICON_PLAY = svg16('M4.5 2.8v10.4L13 8z');
const ICON_CLOCK = svg16('M8 2a6 6 0 1 0 0 12A6 6 0 0 0 8 2zM8 4.8V8l2.2 1.4');
const ICON_PAUSE = svg16('M4.5 3h2v10h-2zM9.5 3h2v10h-2z');
const ICON_UP = svg16('M8 13V3.5M4 7.5l4-4 4 4');
/** The thread's opening message (readme-shots fcTranscript), returned to the input box by Esc Esc. */
const USER_MSG = 'Firecracker provider 拍完项目快照后，源 microVM 恢复运行前要轮换 orb 令牌并原子解冻文件系统；如果中途崩溃，下次唤醒不能留下一台卡在冻结态的 guest。帮我补齐这层保护，并跑通并发唤醒的竞态单测。';

export const COLUMN_HTML = /* html */`
<div class="tr-col">
  <p class="tr-lead">跑一遍并发唤醒的竞态单测，从 1 台逐步加到 8 台：</p>
  <div class="tv-card tr-card" data-state="running">
    <div class="tv-head">
      <span class="tv-cat">${ICON_TERMINAL}</span>
      <span class="tv-name">bash</span>
      <span class="tv-intent">1 → 8 台 microVM 并发唤醒竞态</span>
      <span class="tv-dur"></span>
      <span class="tv-status" aria-hidden="true"></span>
      <span class="tv-chev">${ICON_CHEVRON}</span>
    </div>
    <div class="tr-body">
      <div class="tv-in">
        <div class="tv-pseudo" data-testid="bash-pseudo">${ROWS}</div>
        <div class="tv-shellview-foot"><span class="tv-badge">timeout=600s</span><span class="tv-viewswitch"><span class="on">伪代码</span><span>原始</span></span></div>
      </div>
      <pre class="tv-well">${OUT.map((l, i) => `<span class="tr-o" data-o="${i}">${l.replace(/</g, '&lt;')}\n</span>`).join('')}</pre>
    </div>
  </div>
  <div class="tr-think" data-open="0">
    <div class="tr-think-head">${ICON_BRAIN}<span class="tr-think-label"><span class="live">思考中…</span><span class="done">思考</span></span><span class="tr-think-preview">${THINK}</span><span class="tr-think-chev">${ICON_CHEVRON}</span></div>
    <div class="tr-think-body"><span class="tr-think-text"></span></div>
  </div>
  <div class="tr-reply">${REPLY_HTML}</div>
  <div class="tr-composer ui-glass ui-light">
    <div class="tr-input"><span class="tr-ph">引导正在进行的回合…</span><span class="tr-msg">${USER_MSG}</span></div>
    <div class="tr-tools">
      <span class="tr-ic">${ICON_CLIP}</span><i class="tr-sep"></i><span class="tr-ic">${ICON_LIST}</span><span class="tr-ic">${ICON_TARGET}</span><span class="tr-ic">${ICON_BOLT}</span><span class="tr-ic">${ICON_PLAY}</span><span class="tr-ic">${ICON_CLOCK}</span><span class="tr-ic">${ICON_PAUSE}</span>
      <span class="tr-model"><b class="tr-spark">✳</b>Opus 5.5</span><span class="tr-think-lv"></span><span class="tr-stop"></span><span class="tr-send">${ICON_UP}</span>
    </div>
    <div class="tr-status">
      <span class="tr-cache"><svg viewBox="0 0 14 14" width="13" height="13" aria-hidden="true"><circle cx="7" cy="7" r="5.4" class="trk"/><circle cx="7" cy="7" r="5.4" class="arc" pathLength="100"/></svg><span class="tr-ttl">4:30</span> · 命中 76%</span>
      <span class="tr-ctx"><svg viewBox="0 0 14 14" width="13" height="13" aria-hidden="true"><circle cx="7" cy="7" r="5.4" class="trk"/><circle cx="7" cy="7" r="5.4" class="arc" pathLength="100" style="stroke-dasharray:18 100"/></svg>18%</span>
      <span>$0.39</span><span>78 tok/s</span>
    </div>
  </div>
  <div class="tr-toast ui-glass" role="status"><span>已回退，原文已放回输入框</span><b>撤销</b></div>
</div>`;

export const CACHE_TTL = 300;

/** Run state of the card at a given step (pure; chapters derive it from scroll). */
export interface RunState {
  /** Active pseudo row, -1 = none (finished). */
  active: number;
  /** Current loop value shown in the annotation (or ''). */
  n: string;
  /** Loop iteration count for the ↻ meta. */
  loops: number;
  /** Number of output lines shown. */
  out: number;
  /** go test row failed (× + red meta). */
  failed: boolean;
  /** Run finished. */
  done: boolean;
  /** Card elapsed time (header). */
  time: string;
  /** go test row's own duration meta ('' = none yet). */
  meta: string;
}

/** The scripted run, starting exactly where the capture left it (n = 4 running) … finished. */
export const STEPS: readonly RunState[] = [
  { active: 2, n: '4', loops: 3, out: 5, failed: false, done: false, time: '2s', meta: '7.9s' },
  { active: 1, n: '8', loops: 4, out: 6, failed: false, done: false, time: '4s', meta: '' },
  { active: 2, n: '8', loops: 4, out: 7, failed: false, done: false, time: '5s', meta: '' },
  { active: 2, n: '8', loops: 4, out: 9, failed: true, done: false, time: '9s', meta: '4.1s' },
  { active: 3, n: '8', loops: 4, out: 9, failed: true, done: false, time: '9s', meta: '4.1s' },
  { active: -1, n: '8', loops: 4, out: 9, failed: true, done: true, time: '9s', meta: '4.1s' },
];

export interface ColumnState {
  /** Fade of the capture's lead line. */
  lead: number;
  /** Thinking: 0 hidden, (0,1) streaming (fraction of text), 1 done (folded to one line). */
  think: number;
  /** Card run step index into STEPS. */
  step: number;
  /** Card fold 0 = open, 1 = folded to its header line. */
  fold: number;
  /** Reply paragraph reveal 0..1. */
  reply: number;
  /** Esc Esc rewind 0..1: the turn rolls back, the original message returns to the input box. */
  rewind: number;
  /** Prompt-cache seconds left (the composer's ring). */
  cache: number;
}

export class ConversationColumn {
  readonly vitrine: Vitrine;
  readonly el: HTMLElement;
  private readonly rows: HTMLElement[];
  private readonly outs: HTMLElement[];
  private readonly q: <T extends Element = HTMLElement>(s: string) => T;
  private last = { step: -2, thinkChars: -1, thinkOpen: '', foldPx: -1, reply: -1, lead: -1, rewind: -1, cache: -1 };
  private bodyH = 0;

  constructor(layer: VitrineLayer) {
    const el = document.createElement('div');
    el.className = 'tr-colframe';
    el.innerHTML = COLUMN_HTML;
    this.el = el;
    this.vitrine = layer.panel(el, { width: M.w * PX, pxWidth: Math.round(M.w * ZOOM), pxHeight: Math.round(M.h * ZOOM), radius: 0, className: 'tr-colvit' });
    this.q = <T extends Element = HTMLElement>(s: string) => el.querySelector(s) as T;
    this.rows = [...el.querySelectorAll<HTMLElement>('.tv-pseudo-row')];
    this.outs = [...el.querySelectorAll<HTMLElement>('.tr-o')];
  }

  /** Place the column exactly over the middle pane (bottom-centre pose of the pane). */
  place(x: number, y: number, z: number, yaw: number, lift = 0.006): void {
    const o = this.vitrine.object;
    o.position.set(x + Math.sin(yaw) * lift, y + (M.h * PX) / 2, z + Math.cos(yaw) * lift);
    o.rotation.set(0, yaw, 0);
  }

  set(s: ColumnState): void {
    const L = this.last;
    if (s.lead !== L.lead) { this.q('.tr-lead').style.opacity = s.lead.toFixed(3); L.lead = s.lead; }

    /* thinking */
    const think = this.q('.tr-think');
    const open = s.think > 0 && s.think < 1 ? 'open' : s.think >= 1 ? 'done' : 'off';
    if (open !== L.thinkOpen) { think.dataset['open'] = open; L.thinkOpen = open; }
    const chars = Math.round(Math.min(1, Math.max(0, s.think)) * THINK.length);
    if (chars !== L.thinkChars) { this.q('.tr-think-text').textContent = THINK.slice(0, chars); L.thinkChars = chars; }

    /* card run */
    if (s.step !== L.step) {
      const st = STEPS[Math.max(0, Math.min(STEPS.length - 1, s.step))]!;
      const card = this.q('.tr-card');
      card.dataset['state'] = st.done ? 'error' : 'running';
      this.rows.forEach((r, i) => {
        r.classList.toggle('tv-pseudo-row--active', i === st.active);
        r.classList.toggle('tv-pseudo-row--idle', !st.done && i !== st.active);
        r.classList.toggle('tv-pseudo-row--skipped', st.done && i === 4);
        r.classList.toggle('tr-failed', i === 2 && st.failed);
        const lead = r.firstElementChild as HTMLElement;
        lead.textContent = i === 2 && st.failed ? '' : i === st.active ? '›' : '';
      });
      this.q('.tr-loop').textContent = st.loops ? `↻ ${st.loops}` : '';
      const ann = this.q('.tr-ann');
      ann.classList.toggle('on', st.n !== '');
      ann.classList.toggle('final', st.done);
      this.q('.tr-n').textContent = st.n ? `"${st.n}"` : '';
      for (const el of this.el.querySelectorAll<HTMLElement>('[data-n]')) el.classList.toggle('tr-cur', el.dataset['n'] === st.n && !st.done);
      const tm = this.q('.tr-time');
      tm.textContent = st.meta;
      tm.classList.toggle('tv-pseudo-meta--fail', st.failed);
      this.outs.forEach((o, i) => o.classList.toggle('on', i < st.out));
      this.q('.tv-dur').textContent = st.time;
      L.step = s.step;
    }

    /* fold the card to its header line */
    const body = this.q('.tr-body');
    if (s.fold <= 0) this.bodyH = 0;
    else if (!this.bodyH) this.bodyH = body.scrollHeight;
    const px = Math.round((1 - s.fold) * this.bodyH);
    if (px !== L.foldPx) {
      body.style.height = s.fold <= 0 ? '' : `${px}px`;
      this.q('.tr-card').classList.toggle('folded', s.fold >= 1);
      L.foldPx = px;
    }

    const rp = Math.round(s.reply * 1000) / 1000;
    if (rp !== L.reply) { this.q('.tr-reply').style.setProperty('--reveal', `${rp}`); L.reply = rp; }

    const rw = Math.round(s.rewind * 1000) / 1000;
    if (rw !== L.rewind) {
      this.el.style.setProperty('--rw', `${rw}`);
      this.el.classList.toggle('rewound', rw >= 0.6);
      L.rewind = rw;
    }
    const cs = Math.max(0, Math.round(s.cache));
    if (cs !== L.cache) {
      this.q('.tr-ttl').textContent = `${Math.floor(cs / 60)}:${String(cs % 60).padStart(2, '0')}`;
      this.q<SVGCircleElement>('.tr-cache .arc').style.strokeDasharray = `${((cs / CACHE_TTL) * 100).toFixed(1)} 100`;
      L.cache = cs;
    }
  }

  /** Remeasure after fonts/layout change. */
  invalidate(): void {
    this.bodyH = 0;
    this.last.foldPx = -1;
  }
}
