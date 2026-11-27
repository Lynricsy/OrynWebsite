import type { TimelineEntry } from './director';

/**
 * Static fallback (no WebGL2, prefers-reduced-motion, or ?static): every chapter section is laid out
 * in reading order over its poster frame. No canvas, no scroll choreography, all text visible.
 */
export function mountStatic(entries: readonly TimelineEntry[], textRoot: HTMLElement): void {
  document.documentElement.classList.add('static');
  for (const def of entries) {
    if ('transition' in def) continue;
    const section = document.createElement('section');
    section.className = 'chapter';
    // 页头导航在静态模式下走普通锚点（动态模式由 boot.ts 的 data-goto 接管）
    section.id = `ch-${def.id}`;
    section.dataset['chapter'] = def.id;
    section.dataset['state'] = 'ready';
    section.setAttribute('aria-label', def.title);
    section.innerHTML = def.html;
    if (def.poster) section.style.backgroundImage = `url("${def.poster}")`;
    textRoot.appendChild(section);
  }
}
