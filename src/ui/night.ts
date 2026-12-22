/** 一夜：滚动推着时间走，星空绕天极转，事件在它发生的那一刻出现。 */
import { $, clamp, type Frame } from './dom';

const EVENTS: { at: string; who: string; text: string; kind?: string }[] = [
  { at: '23:40', who: '你', text: '把 v2.3 发了，明早给我结果。', kind: 'me' },
  { at: '23:41', who: '发布 Bot', text: '记成事项 #12，写好完成标准，派出三条线程。' },
  { at: '01:12', who: '发布 Bot', text: 'CI 挂了一项，是迁移脚本。已让原来的线程去修。' },
  { at: '02:05', who: '测试 Bot', text: '在群聊里接手了多端回归，结论写进白板。' },
  { at: '03:30', who: '', text: '没有新动静，所以没打扰你。', kind: 'quiet' },
  { at: '06:48', who: '发布 Bot', text: 'CI 全绿，发布说明写好了。对外发布要你点头。', kind: 'ask' },
];
const mins = (s: string): number => { const [h, m] = s.split(':').map(Number); return ((h! + 24 - 23) % 24) * 60 + m!; };
const START = mins('23:40'), END = mins('07:10');

export function mountNight(): (f: Frame) => void {
  const log = $('#log'), clock = $('#clock');
  log.innerHTML = EVENTS.map(e => `<li data-kind="${e.kind ?? ''}"><time>${e.at}</time><div>${e.who ? `<b>${e.who}</b>` : ''}<p>${e.text}</p>${e.kind === 'ask' ? '<div class="ask"><button type="button" class="btn small" data-a="y">发布</button><button type="button" class="btn small ghost" data-a="n">先不发</button></div>' : ''}</div></li>`).join('');
  const items = [...log.children] as HTMLElement[];
  const ask = $('.ask', log);
  ask.addEventListener('click', e => {
    const a = (e.target as HTMLElement).closest<HTMLElement>('[data-a]')?.dataset['a'];
    if (!a) return;
    ask.outerHTML = `<p class="answered" role="status" tabindex="-1">${a === 'y' ? '已同意。v2.3 发布，事项 #12 完成。' : '已告诉发布 Bot 先等等，事项 #12 保持打开。'}</p>`;
    $('.answered', log).focus({ preventScroll: true });
  });
  let shown = -1;
  return f => {
    const now = Math.round(START + (END - START) * clamp((f.p - 0.04) / 0.82));
    if (now === shown) return;
    shown = now;
    clock.textContent = `${String((Math.floor(now / 60) + 23) % 24).padStart(2, '0')}:${String(now % 60).padStart(2, '0')}`;
    items.forEach((li, i) => { const on = mins(EVENTS[i]!.at) <= now; li.classList.toggle('in', on); li.inert = !on; });
  };
}
