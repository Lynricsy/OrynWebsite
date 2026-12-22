/** 功能索引与就地搜索；Ctrl/⌘ K 从任何位置跳到搜索框。 */
import { $ } from './dom';
import { GROUPS } from './index-data';

const DOC = 'https://github.com/Lynricsy/Oryn/blob/main/docs/features.md#';
export function mountIndex(): void {
  const host = $('#index'), q = $<HTMLInputElement>('#q'), empty = $('#index-empty');
  host.innerHTML = GROUPS.map(g => `<section><h3>${g.title}</h3><ul>${g.items.map(i => `<li data-k="${`${g.title} ${i.name} ${i.text} ${i.more ?? ''}`.toLowerCase()}"><a href="${DOC}${i.anchor}"><b>${i.name}</b><span>${i.text}</span></a></li>`).join('')}</ul></section>`).join('');
  const rows = [...host.querySelectorAll<HTMLElement>('li')];
  q.addEventListener('input', () => {
    const words = q.value.trim().toLowerCase().split(/\s+/).filter(Boolean);
    let hits = 0;
    rows.forEach(r => { const on = words.every(w => r.dataset['k']!.includes(w)); r.hidden = !on; if (on) hits++; });
    host.querySelectorAll<HTMLElement>('section').forEach(s => { s.hidden = !s.querySelector('li:not([hidden])'); });
    empty.hidden = hits > 0;
  });
  if (/Mac|iPhone|iPad/.test(navigator.platform)) $('#q-key').textContent = '⌘ K';
  addEventListener('keydown', e => {
    if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.shiftKey || e.altKey) return;
    e.preventDefault();
    $('#everything').scrollIntoView();
    q.focus({ preventScroll: true });
    q.select();
  });
}
