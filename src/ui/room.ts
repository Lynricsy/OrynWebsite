/**
 * 群聊房间：六位 Bot 是议事厅里的六尊石像。你 @ 谁，灯就转到谁身上；它在话里 @ 下一位，灯跟着转过去。
 * 对话的先后靠定时器推进，不靠逐帧循环：没有 WebGL 时这一章照样能用。
 */
import type { Shot } from '../world/engine';
import { groundAt, toScreen } from '../world/lens';
import * as hall from '../world/realms/stage';
import type { View } from '../world/state';
import { $, Spring, clamp, poke, still, type Play } from './dom';
import { reach } from './reach';

interface Bot {
  name: string; duty: string;
  /** 没点名时，判官按这些词判断这句话归谁 */
  about: RegExp;
  /** 第一次、第二次开口：说什么，白板上自己那一行写成什么。再往后就没有新东西了 */
  says: readonly [say: string, note: string][];
  /** 说完第一次之后交给谁，按顺序找第一位合适的 */
  pass: readonly [to: number, ask: string][];
}
const BOTS: readonly Bot[] = [
  {
    name: '研究员', duty: '查改动，看影响', about: /兼容|改动|接口|影响|区别|升级/,
    says: [['和 v2.2 比，有 3 处不兼容，都在会话接口。', '3 处不兼容，已列清单'], ['最容易踩的是第 2 处：旧令牌会失效，要重新登录。', '3 处不兼容，旧令牌要重登']],
    pass: [[1, '升级说明要写清这 3 处。'], [2, '这 3 处麻烦重点测。'], [3, '建议先发一小部分人。']],
  },
  {
    name: '写手', duty: '写更新日志和说明', about: /日志|文档|说明|文案|公告|怎么写/,
    says: [['更新日志有初稿了，留了三个图位，升级说明还没写。', '更新日志，周三交稿'], ['升级说明写成了三步，照着做就行。', '日志和升级说明，已定稿']],
    pass: [[0, '哪处改动会让老用户出错？'], [5, '三个图位等你的截图。'], [3, '周三交稿赶得上吗？']],
  },
  {
    name: '测试员', duty: '跑回归，报结果', about: /测|回归|bug|ios|手机|质量|稳/i,
    says: [['桌面端全过，iOS 还有 2 项没过。', 'iOS 差 2 项，周三出结果'], ['iOS 那 2 项也过了，是缓存没清。可以发。', '全平台回归，已通过']],
    pass: [[3, '这 2 项过了再发。'], [0, '会不会和接口改动有关？'], [4, '上线后先看 iOS 的报错。']],
  },
  {
    name: '发布员', duty: '定时间，管上线', about: /发布|上线|什么时候|几点|周[一二三四五]|多久|能发|计划/,
    says: [['定在周四 10:00。先发给 10% 的人，稳了再全量。', '周四 10:00，先发 10%'], ['清单过了一遍，没有红项，周四 10:00 照常。', '周四 10:00，清单已过']],
    pass: [[4, '上线头两小时你盯着。'], [2, '周三下班前要你的结果。'], [1, '更新日志跟着一起出。']],
  },
  {
    name: '值班员', duty: '盯线上，管回滚', about: /回滚|出错|故障|报警|盯|风险|万一|出问题|出事/,
    says: [['上线后我盯两小时，错误率过 1% 就回滚。', '盯两小时，过 1% 就回滚'], ['回滚演练过了，4 分钟能退回 v2.2。', '盯两小时，回滚要 4 分钟']],
    pass: [[2, '哪两处最容易出错？'], [3, '几点发？我排班。'], [0, '出错会先从哪里冒出来？']],
  },
  {
    name: '设计师', duty: '管界面和截图', about: /图|界面|设计|颜色|深色|好看/,
    says: [['设置页换了新版，三张截图今天给。', '三张截图，今天交'], ['截图交了，深色浅色各一套。', '三张截图，已交']],
    pass: [[1, '截图放进更新日志哪几段？'], [2, '深色的设置页再看一眼。']],
  },
];
const ALL = '所有人', MIN = 2;
const ASKS = ['万一出错怎么办？', '老用户升级要注意什么？', '周四能发吗？'];
/** 一句话至多往下传三波：你 → 它 → 下一个 → 再下一个 */
const WAVES = 3;
/** 相邻座位隔开的角度，按在座人数 */
const SPREAD = [0, 0, 50, 40, 34, 29, 25].map(a => (a * Math.PI) / 180);
/** 离席的站在哪几拱里，按在座人数：正好落在座位之间的空当 */
const NOOK: Record<number, readonly number[]> = { 2: [0, 3, -3, 4], 3: [4, -1, 1], 4: [2, -2], 5: [2.55], 6: [] };
/** 白板在桌面上占的地方（米），以及一行的行高、字号（CSS 像素） */
const SLATE = { z: -7.8, deep: 16.4, row: 40, font: 28, rows: 7 };
const each = <T>(f: (bot: Bot, i: number) => T): T[] => BOTS.map(f);
const SVG = '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 8h10"/><path class="v" d="M8 3v10"/></svg>';

export function mountRoom(): Play {
  const board = $('#room-board'), rows = $('ol', board), edition = $('h3 span', board), posts = $('#room-posts'), tag = $('#room-tag'), panel = $('#room-say');
  const stage = panel.parentElement!;
  panel.innerHTML = `
    <p role="status"></p>
    <ul class="seats">${each(b => `<li><button type="button" class="call-on">${b.name}</button><button type="button" class="seat">${SVG}</button></li>`).join('')}</ul>
    <form autocomplete="off"><div class="mention" role="listbox" id="room-mention" aria-label="点名" hidden></div>
      <input type="text" maxlength="60" enterkeyhint="send" placeholder="@ 一位，或直接说一句" aria-label="对房间说一句" role="combobox" aria-expanded="false" aria-controls="room-mention" aria-autocomplete="list" /><button class="btn small" type="submit">发送</button></form>
    <div class="quick"><button type="button" class="link">@${ALL}</button><button type="button" class="link"></button><button type="button" class="link">擦掉白板</button></div>`;
  const status = $('[role=status]', panel), form = $<HTMLFormElement>('form', panel), input = $<HTMLInputElement>('input', panel), menu = $('.mention', panel);
  const items = [...panel.querySelectorAll<HTMLElement>('.seats li')], [everyone, sample, wipe] = [...panel.querySelectorAll<HTMLButtonElement>('.quick button')] as [HTMLButtonElement, HTMLButtonElement, HTMLButtonElement];
  const plates = each(b => { const el = document.createElement('span'); el.className = 'plate'; el.textContent = b.name; el.ariaHidden = 'true'; stage.insertBefore(el, posts); return el; });

  /* ---------- 房间 ---------- */
  const seated = each((_, i) => i < 4), rounds = each(() => 0);
  const notes = new Map<number, HTMLElement>();
  let version = 0, speaker: number | null = null, passing: number | null = null, queue: { bot: number; wave: number }[] = [], heard = new Set<number>();
  let hunting = false, full = false, asked = 0, touched = false, timer = 0, now: HTMLElement | null = null;
  const members = (): number[] => seated.flatMap((s, i) => (s ? [i] : []));
  const names = (list: number[]): string => list.map(i => BOTS[i]!.name).join('和');
  const after = (ms: number, f: () => void): void => { timer = window.setTimeout(() => { f(); poke(); }, ms); };

  function post(bot: number | null, text: string): void {
    const li = document.createElement('li'), who = document.createElement('b');
    who.textContent = bot === null ? '你' : BOTS[bot]!.name;
    li.append(who);
    for (const part of text.split(/(@\S+)/)) {
      const el = part.startsWith('@') ? document.createElement('mark') : null;
      if (el) el.textContent = part;
      li.append(el ?? part);
    }
    now?.classList.remove('is-now');
    li.classList.add('is-now');
    if (bot === null) li.classList.add('is-you');
    li.dataset['bot'] = String(bot ?? '');
    posts.append(li);
    while (posts.childElementCount > 10) posts.firstElementChild!.remove();
    now = li;
  }
  /* 白板：每位只有自己的一行，写过的就改那一行 */
  let pen = 0, stroke = 1;
  function write(bot: number, text: string): void {
    let li = notes.get(bot);
    if (!li) {
      li = document.createElement('li');
      li.append(document.createElement('b'), document.createElement('span'));
      li.firstElementChild!.textContent = BOTS[bot]!.name;
      notes.set(bot, li);
      rows.append(li);
    }
    li.lastElementChild!.textContent = text;
    li.classList.remove('is-new');
    void li.offsetWidth;             // 改写同一行时让书写动画重新走一遍
    li.classList.add('is-new');
    edition.textContent = `v${++version}`;
    pen = [...notes.keys()].indexOf(bot); stroke = 0;
    wipe.disabled = false;
  }

  /* ---------- 一轮发言 ---------- */
  function halt(): void { clearTimeout(timer); queue = []; heard = new Set(); hunting = full = false; speaker = passing = null; }
  function next(): void {
    const turn = queue.shift();
    passing = null;
    if (!turn) {
      if (!full) return;
      status.textContent = '都说完了，分工在白板上。';
      full = false; speaker = null;
      return;
    }
    const { bot, wave } = turn, me = BOTS[bot]!, line = me.says[rounds[bot]!];
    speaker = bot;
    heard.add(bot);
    // 话往下传：只传给在座、这一轮没开过口、还有新东西的那位；已经有人排着队就不再传
    const to = line && rounds[bot] === 0 && !queue.length && wave < WAVES
      ? me.pass.filter(([t]) => seated[t] && !heard.has(t) && rounds[t]! < 2).sort(([a], [b]) => rounds[a]! - rounds[b]!)[0] : undefined;
    const text = (line?.[0] ?? '没有新的，照白板上的来。') + (to ? ` @${BOTS[to[0]]!.name} ${to[1]}` : '');
    post(bot, text);
    if (!full) status.textContent = to ? `${me.name}开口了，它把话传给${BOTS[to[0]]!.name}。` : wave === WAVES ? '传了三波，停在这里，等你下一句。' : `${me.name}说完了，等你下一句。`;
    rounds[bot]!++;
    if (to) queue.push({ bot: to[0], wave: wave + 1 });
    const read = 1500 + text.length * 62;
    after(line ? 700 : 0, () => {
      if (line) write(bot, line[1]);
      after(read - 700, () => {
        if (!to) { next(); return; }
        passing = to[0];
        runs.x = 0; runs.v = 0; runs.to = 1; spark.x = 1;
        path = [bot, to[0]];
        after(still.matches ? 0 : 620, next);
      });
    });
    show();
  }
  /** 你说了一句：点了名的开口；没点名，判官挑人 */
  function say(text: string): void {
    halt();
    touched = true;
    post(null, text);
    const called = text.includes(`@${ALL}`) ? members() : BOTS.flatMap((b, i) => (text.includes(`@${b.name}`) ? [i] : []));
    const absent = called.filter(i => !seated[i]), here = called.filter(i => seated[i]);
    if (called.length) {
      full = text.includes(`@${ALL}`);
      status.textContent = full ? '全场都被叫醒了，一位一位说。' : absent.length ? `${names(absent)}不在房间里，先请它进来。` : '';
      queue = here.map(bot => ({ bot, wave: 1 }));
      if (here.length) after(still.matches ? 0 : 450, next);
    } else {
      hunting = !still.matches;
      status.textContent = '没点名，判官在挑该谁回应。';
      after(still.matches ? 0 : 1700, () => {
        hunting = false;
        const picked = judge(text);
        status.textContent = picked.length ? `判官叫醒了${names(picked)}，其余的没出声。` : '判官看过了，这句不用谁回。';
        queue = picked.map(bot => ({ bot, wave: WAVES }));
        if (picked.length) after(still.matches ? 0 : 700, () => { const said = status.textContent; next(); status.textContent = said; });
        show();
      });
    }
    show();
  }
  /** 按话题打分，至多挑两位；客套话一个都不挑 */
  function judge(text: string): number[] {
    if (/^(好的?|谢谢|辛苦了?|收到|嗯+|ok|不错)[。！!~ ]*$/i.test(text.trim())) return [];
    const fits = members().filter(i => BOTS[i]!.about.test(text));
    if (fits.length) return fits.sort((a, b) => rounds[a]! - rounds[b]!).slice(0, 2);
    return members().sort((a, b) => rounds[a]! - rounds[b]!).slice(0, 1);
  }

  /* ---------- 入座与离席 ---------- */
  function seat(i: number, on: boolean): void {
    touched = true;
    if (seated[i] === on) return;
    if (!on && members().length <= MIN) { status.textContent = '房间里至少留 2 位。'; return; }
    seated[i] = on;
    queue = queue.filter(q => q.bot !== i);
    if (!on && (speaker === i || passing === i)) { clearTimeout(timer); speaker = null; now?.classList.remove('is-now'); next(); }
    status.textContent = on ? `${BOTS[i]!.name}入座了，它${BOTS[i]!.duty}。` : `${BOTS[i]!.name}离席了，房间里还有 ${members().length} 位。`;
    show();
  }
  function touch(i: number): void { if (seated[i]) say(`@${BOTS[i]!.name}`); else seat(i, true); }

  /** 状态 → DOM；画面那边每帧自己读 */
  function show(): void {
    const few = members().length <= MIN;
    items.forEach((li, i) => {
      const [call, move] = li.children as unknown as [HTMLButtonElement, HTMLButtonElement], { name, duty } = BOTS[i]!;
      li.classList.toggle('is-away', !seated[i]);
      li.classList.toggle('is-on', speaker === i);
      call.title = duty;
      call.ariaLabel = seated[i] ? `点名${name}，${duty}` : `请${name}进来，${duty}`;
      move.ariaLabel = seated[i] ? `请${name}离席` : `请${name}进来`;
      move.disabled = few && seated[i]!;
      plates[i]!.classList.toggle('is-on', speaker === i || full);
    });
    sample.textContent = ASKS[asked % ASKS.length]!;
    wipe.disabled = !version;
    poke();
  }
  items.forEach((li, i) => {
    const [call, move] = li.children as unknown as [HTMLButtonElement, HTMLButtonElement];
    call.addEventListener('click', () => touch(i));
    move.addEventListener('click', () => seat(i, !seated[i]));
    // 手指点完不会离开，只认鼠标；键盘焦点走 :focus-visible
    li.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') { hot = i; poke(); } });
    li.addEventListener('focusin', e => { if ((e.target as Element).matches(':focus-visible')) { hot = i; poke(); } });
    for (const e of ['pointerleave', 'focusout']) li.addEventListener(e, () => { hot = null; poke(); });
  });
  everyone.addEventListener('click', () => say(`@${ALL} v2.3 怎么发？`));
  sample.addEventListener('click', () => { const text = ASKS[asked++ % ASKS.length]!; say(text); });
  wipe.addEventListener('click', () => {
    halt();
    notes.clear(); rows.replaceChildren(); posts.replaceChildren(); now = null;
    rounds.fill(0); version = 0; edition.textContent = '';
    status.textContent = '白板擦干净了，重新商量。';
    show();
    everyone.focus({ preventScroll: true });
  });

  /* ---------- 输入框与 @ 补全 ---------- */
  let options: string[] = [], pick = 0;
  function suggest(): void {
    const typed = /@([^@\s]*)$/.exec(input.value.slice(0, input.selectionStart ?? undefined));
    options = typed ? [...members().map(i => BOTS[i]!.name), ALL].filter(n => n.startsWith(typed[1]!) && n !== typed[1]) : [];
    pick = 0;
    menu.replaceChildren(...options.map((n, i) => {
      const b = document.createElement('button');
      b.type = 'button'; b.id = `room-at-${i}`; b.tabIndex = -1; b.role = 'option'; b.textContent = n;
      b.addEventListener('pointerdown', e => e.preventDefault());         // 焦点留在输入框
      b.addEventListener('click', () => complete(n));
      return b;
    }));
    mark();
  }
  function mark(): void {
    menu.hidden = !options.length;
    input.ariaExpanded = String(!menu.hidden);
    [...menu.children].forEach((b, i) => { b.ariaSelected = String(i === pick); });
    if (options.length) input.setAttribute('aria-activedescendant', `room-at-${pick}`); else input.removeAttribute('aria-activedescendant');
  }
  function complete(name: string): void {
    const at = input.selectionStart ?? input.value.length, head = input.value.slice(0, at).replace(/@[^@\s]*$/, `@${name} `);
    input.value = head + input.value.slice(at);
    input.focus({ preventScroll: true });
    input.setSelectionRange(head.length, head.length);
    options = [];
    mark();
  }
  input.addEventListener('input', suggest);
  input.addEventListener('blur', () => { options = []; mark(); });
  input.addEventListener('keydown', e => {
    if (!options.length || e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') pick = (pick + (e.key === 'ArrowDown' ? 1 : -1) + options.length) % options.length;
    else if (e.key === 'Enter' || e.key === 'Tab') complete(options[pick]!);
    else if (e.key === 'Escape') options = [];
    else return;
    e.preventDefault();
    mark();
  });
  form.addEventListener('submit', e => {
    e.preventDefault();
    const text = input.value.trim();
    if (!text) { status.textContent = '先写一句，或点一位。'; return; }
    input.value = '';
    say(text);
  });

  /* ---------- 画面 ---------- */
  const spot = (i: number): [number, number] => {
    const list = members(), n = list.length, k = list.indexOf(i);
    const a = k >= 0 ? (k - (n - 1) / 2) * SPREAD[n]! : (NOOK[n]![each((_, j) => j).filter(j => !seated[j]).indexOf(i)] ?? 0) * hall.BAY, r = k >= 0 ? hall.SEAT : hall.AWAY;
    return [Math.sin(a) * r, -Math.cos(a) * r];
  };
  const px = each((_, i) => new Spring(spot(i)[0], spot(i)[0], 3.4)), pz = each((_, i) => new Spring(spot(i)[1], spot(i)[1], 3.4));
  const rise = each(() => new Spring(0, 0, 3.5)), turn = each(() => new Spring(0, 0, 4)), caret = each(() => new Spring(0.1, 0.1, 6)), near = each(() => new Spring(0, 0, 10)), own = each(() => new Spring(0, 0, 4));
  // 主灯：平时照着桌面，点到谁就转到谁身上
  const lampX = new Spring(0, 0, 5), lampY = new Spring(hall.TOP, hall.TOP, 5), lampZ = new Spring(0, 0, 5), lampW = new Spring(0.32, 0.32, 5);
  const house = new Spring(0, 0, 3), focus = new Spring(0, 0, 2), runs = new Spring(1, 1, 5.5), spark = new Spring(0, 0, 3), ink = new Spring(0, 0, 3), nib = new Spring(0, 0, 8), quill = new Spring(1, 1, 4.5);
  let path: [number, number] = [0, 0];
  const bot = new Float32Array(24), mind = new Float32Array(24), beam = new Float32Array(28);
  let seenAt: { shot: Shot; view: View } | null = null, hot: number | null = null, clock = 0;
  const rim: number[] = [];
  let held: { bot: number; dx: number; dz: number; live: boolean; x: number; y: number } | null = null, swipe = false;
  const at = (i: number): [number, number] => [px[i]!.x, pz[i]!.x];

  /** 视线朝向：第 i 位要看向 (x, z)，头相对身体该偏多少 */
  function gaze(i: number, x: number, z: number): number {
    const [bx, bz] = at(i), r = Math.hypot(bx, bz) || 1, fx = -bx / r, fz = -bz / r, dx = x - bx, dz = z - bz;
    return clamp(Math.atan2(dx * fz - dz * fx, dx * fx + dz * fz), -0.75, 0.75);
  }
  const find = (x: number, y: number): number | null => (seenAt ? hall.botAt(seenAt.shot.lens, seenAt.view, x, y, each((_, i) => at(i))) : null);
  stage.addEventListener('pointerdown', e => { swipe = e.pointerType === 'touch'; });
  reach('room', {
    over: p => { hot = p && find(p.x, p.y); return hot !== null; },
    grab: p => {
      const i = find(p.x, p.y), g = seenAt && groundAt(seenAt.shot.lens, seenAt.view, p.x, p.y, 12);
      if (i === null || !g) return false;
      held = { bot: i, dx: px[i]!.x - g[0], dz: pz[i]!.x - g[1], live: !swipe, ...p };
      hot = i;
      return true;
    },
    drag: p => {
      if (!held || !seenAt) return;
      // 竖着起手是翻页：浏览器收走手势之前仍会送来几次移动
      if (!held.live && Math.abs(p.y - held.y) >= Math.abs(p.x - held.x)) { held = null; return; }
      held.live = true;
      const g = groundAt(seenAt.shot.lens, seenAt.view, p.x, p.y, 12);
      if (!g) return;
      const x = g[0] + held.dx, z = g[1] + held.dz, r = clamp(Math.hypot(x, z), hall.SEAT - 1.5, hall.AWAY), k = r / (Math.hypot(x, z) || 1);
      px[held.bot]!.to = x * k; pz[held.bot]!.to = z * k;
    },
    drop: (_, moved) => {
      if (!held) return;
      const i = held.bot, far = Math.hypot(px[i]!.to, pz[i]!.to) > (hall.SEAT + hall.AWAY) / 2;
      held = null; hot = null;
      if (moved) seat(i, !far); else touch(i);
    },
  });

  // 第一次看到这一章时先演一遍：叫一位，看它把话传下去
  new IntersectionObserver((seen, self) => {
    if (!seen.some(e => e.isIntersecting)) return;
    self.disconnect();
    if (!touched && !still.matches) say('@发布员 v2.3 周四能发吗？');
  }, { threshold: 0.9 }).observe(panel);
  status.textContent = '点一位，它就开口。';
  show();

  return {
    section: 'room',
    shot: (p, aspect) => {
      const s = hall.shot(p, aspect, focus.x);
      each((_, i) => {
        const [x, z] = at(i), lit = own[i]!.x + lampW.x * Math.exp(-(((lampX.x - x) ** 2 + (lampZ.x - z) ** 2) / 40));
        bot.set([x, z, rise[i]!.x, turn[i]!.x], i * 4);
        mind.set([caret[i]!.x, near[i]!.x, lit, 0], i * 4);
        beam.set([x, 18, z, own[i]!.x], i * 4);
      });
      beam.set([lampX.x, lampY.x, lampZ.x, lampW.x], 24);
      const m = measure(s), a = at(path[0]), b = at(path[1]), edge = (q: [number, number]) => { const k = (hall.TABLE - 1.2) / Math.hypot(...q); return [q[0] * k, q[1] * k] as const; };
      s.values = {
        bot, mind, beam, pulse: [...edge(a), ...edge(b)], run: [runs.x * 1.08, spark.x], house: house.x,
        pen: [-m.wide / 2 + m.wide * 0.85 * quill.x, SLATE.z + (pen + 1.6) * SLATE.row * m.b, nib.x, ink.x],
      };
      return s;
    },
    post: hall.post,
    frame: f => {
      clock += f.dt;
      const lead = hunting ? null : passing ?? speaker, eyes = lead !== null ? at(lead) : null;
      each((_, i) => {
        const [x, z] = spot(i), waiting = queue.some(q => q.bot === i);
        if (held?.bot !== i || !held.live) { px[i]!.to = x; pz[i]!.to = z; }
        rise[i]!.to = speaker === i ? 1.7 : 0;
        // 别人说话时都看着他；说话的那位交接时看向下一位
        turn[i]!.to = !seated[i] ? 0 : speaker === i ? (passing !== null ? gaze(i, ...at(passing)) : 0) : eyes ? gaze(i, ...eyes) * 0.8 : 0;
        caret[i]!.to = !seated[i] ? 0.03 : speaker === i ? 1.25 : full || (waiting && passing === null) ? 0.7 : heard.has(i) ? 0.4 : 0.15;
        own[i]!.to = !seated[i] ? 0 : full ? 0.6 : waiting && passing === null && speaker !== null ? 0.28 : 0;
        near[i]!.to = (held?.bot ?? hot) === i ? 1 : 0;
      });
      const watch = hunting ? null : lead;
      if (hunting) {
        const list = members(), sweep = (Math.sin(clock * 3.6) * 0.5 + 0.5) * (list.length - 1), k = Math.min(Math.floor(sweep), list.length - 2), u = sweep - k;
        const [ax, az] = at(list[k]!), [bx, bz] = at(list[k + 1]!);
        lampX.to = ax + (bx - ax) * u; lampZ.to = az + (bz - az) * u; lampY.to = 18; lampW.to = 0.6;
        poke();
      } else if (watch !== null) { [lampX.to, lampZ.to] = at(watch); lampY.to = 18; lampW.to = 1; }
      else { lampX.to = lampZ.to = 0; lampY.to = hall.TOP; lampW.to = 0.32; }
      house.to = full ? 1 : 0;
      focus.to = watch !== null ? px[watch]!.x / hall.SEAT : 0;
      ink.to = notes.size / BOTS.length;
      if (stroke < 1) { stroke = 1; quill.x = 0; quill.v = 0; quill.to = 1; nib.x = 1; }
      nib.to = quill.x < 0.93 ? 1 : 0;
      if (runs.x > 0.95) spark.to = 0;
      for (const s of [...px, ...pz, ...rise, ...turn, ...caret, ...near, ...own, lampX, lampY, lampZ, lampW, house, focus, runs, spark, ink, nib, quill]) s.step(f.dt);
    },
    place: (shot, view, seen) => {
      seenAt = { shot, view };
      const top = stage.getBoundingClientRect().top, on = seen > 0.6 && top < view.h * 0.3 && top > -view.h * 0.3, l = shot.lens, m = measure(shot);
      for (const el of [board, posts, tag, ...plates]) el.style.visibility = on ? '' : 'hidden';
      if (!on) return;
      board.style.width = `${(m.wide / m.a).toFixed(1)}px`;
      board.style.transform = `translateY(${-top}px) ${hall.onTable(l, view, -m.wide / 2, SLATE.z, m.a, m.b)}`;
      const pin = (el: HTMLElement, x: number, y: number): void => { el.style.transform = `translate(${x.toFixed(1)}px,${(y - top).toFixed(1)}px)`; };
      each((_, i) => {
        const [x, z] = at(i), k = hall.TABLE / Math.hypot(x, z), c = toScreen(l, view, [x * k, hall.TOP, z * k]);
        plates[i]!.style.opacity = c && seated[i] ? '' : '0';
        if (c) pin(plates[i]!, c.x, c.y);
        rim[i] = c?.y ?? 0;
      });
      if (now) {
        const who = now.dataset['bot'], c = who ? toScreen(l, view, [px[+who]!.x, 12, pz[+who]!.x]) : toScreen(l, view, [hall.YOU[0], hall.TOP + 2.6, hall.YOU[1]]);
        const w = now.offsetWidth, right = view.w - w - 12, left = view.w > 820 ? Math.min(panel.offsetLeft + panel.offsetWidth + 20, right) : 12;
        if (c) pin(now, clamp(c.x - w / 2, left, right), (who ? rim[+who]! - 16 : c.y) - now.offsetHeight);
      }
      notes.forEach((li, i) => li.classList.toggle('is-hot', i === (held?.bot ?? hot)));
      const h = held?.bot ?? hot, c = h === null ? null : toScreen(l, view, [px[h]!.x, 26.5 + rise[h]!.x, pz[h]!.x]);
      tag.classList.toggle('is-on', !!c);
      if (c && h !== null) {
        const text = `${BOTS[h]!.name}，${BOTS[h]!.duty}${seated[h] ? '' : '。点一下请它入座'}`;
        if (tag.textContent !== text) tag.textContent = text;
        pin(tag, clamp(c.x - tag.offsetWidth / 2, 12, view.w - tag.offsetWidth - 12), Math.max(c.y - tag.offsetHeight, 84));
      }
    },
  };
}
/** 白板的比例：远处那一行在屏幕上不小于 14 像素，行距占满桌面的纵深 */
function measure(s: Shot): { wide: number; a: number; b: number } {
  const far = s.lens.pos[2] - SLATE.z, h = innerHeight, font = clamp(18 / ((s.lens.focal * h) / far), 1.1, 1.45);
  return { wide: font * 16.5, a: font / SLATE.font, b: SLATE.deep / (SLATE.rows * SLATE.row) };
}
