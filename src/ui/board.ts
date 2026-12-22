/** 设计画布：三版真的页面，选定一版，手机稿跟着换。 */
import { $ } from './dom';

const LOOKS = [
  { id: 'calm', name: '冷静', line: '唤醒更稳，<br>推送更快。' },
  { id: 'press', name: '印刷', line: '第二点三版<br>今日付印' },
  { id: 'loud', name: '高对比', line: 'v2.3<br>到了' },
];
const page = (l: (typeof LOOKS)[number]) => `<div class="pg look-${l.id}" aria-hidden="true"><small>Oryn v2.3</small><strong>${l.line}</strong><span>并发唤醒、Android 推送、发布页</span><em>查看更新</em></div>`;

export function mountBoard(): void {
  const host = $('#board');
  host.innerHTML = `<div class="looks" role="radiogroup" aria-label="选一版设计">${LOOKS.map((l, i) => `<button type="button" role="radio" class="look" aria-checked="${i === 0}" tabindex="${i ? -1 : 0}" data-i="${i}"><span class="sheet">${page(l)}</span><span class="look-name">${l.name}<i></i></span></button>`).join('')}</div>
    <div class="follow"><div class="handset"></div><p>手机稿已跟着换成「<b></b>」。可以导出成前端工程、PDF，或直接部署到 box。</p></div>`;
  const looks = [...host.querySelectorAll<HTMLButtonElement>('.look')], hand = $('.handset', host), name = $('.follow b', host);
  const pick = (i: number, focus = false) => {
    looks.forEach((b, k) => { b.setAttribute('aria-checked', String(k === i)); b.tabIndex = k === i ? 0 : -1; b.querySelector('i')!.textContent = k === i ? '已选定' : '选定此方案'; });
    hand.innerHTML = page(LOOKS[i]!);
    name.textContent = LOOKS[i]!.name;
    if (focus) looks[i]!.focus();
  };
  looks.forEach((b, i) => {
    b.addEventListener('click', () => pick(i));
    b.addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d) { e.preventDefault(); pick((i + d + 3) % 3, true); } });
  });
  pick(0);
}
