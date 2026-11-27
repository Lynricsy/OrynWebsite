import type { Director } from './director';
import type { Scroll } from './scroll';

/**
 * Dev-only chapter jump bar (bottom-left). Click a segment to glide there, shift-click to jump.
 * Shows the live segment id + local progress and a link that reproduces the frame (?ch=&cp=).
 */
export function mountDebugBar(director: Director, scroll: Scroll): () => void {
  const bar = document.createElement('nav');
  bar.className = 'debug-bar';
  bar.setAttribute('aria-label', '章节调试条');
  const list = document.createElement('div');
  list.className = 'debug-segments';
  for (const s of director.segments) {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset['seg'] = s.id;
    b.className = s.kind === 'transition' ? 'is-transition' : '';
    b.textContent = s.kind === 'transition' ? `↝ ${s.def.kind}` : s.id;
    b.title = `${s.id} · ${s.end - s.start}vh`;
    b.addEventListener('click', e => {
      const p = director.progressOf(s.id, 0);
      if (p !== null) scroll.scrollTo(p, e.shiftKey);
    });
    list.appendChild(b);
  }
  const status = document.createElement('a');
  status.className = 'debug-status';
  status.title = '当前帧的复现链接';
  bar.append(list, status);
  document.body.appendChild(bar);

  let lastId = '';
  let lastText = '';
  return () => {
    const a = director.active;
    if (!a) return;
    if (a.id !== lastId) {
      for (const b of list.children) b.classList.toggle('is-active', (b as HTMLElement).dataset['seg'] === a.id);
      lastId = a.id;
    }
    const text = `${a.id} · ${a.t.toFixed(3)}`;
    if (text !== lastText) {
      status.textContent = text;
      status.href = `?ch=${encodeURIComponent(a.id)}&cp=${a.t.toFixed(3)}`;
      lastText = text;
    }
  };
}
