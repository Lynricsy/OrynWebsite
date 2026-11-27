import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/mona-sans/wdth.css';
import '@fontsource-variable/noto-sans-sc/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './styles/base.css';
import { timeline } from './chapters';
import { boot } from './engine/boot';

void boot(timeline);

/*
 * ⌘K / Ctrl K：在任何章节都能唤起收件箱章的章节面板（碑林罗盘上也标着 ⌘K）。
 * 监听挂在站点入口而不是 inbox 章节里——章节离场会被 Director 卸载，章节内的监听随之消失。
 */
const PALETTE_AT = 0.8;
const PALETTE_INPUT = '[data-chapter="inbox"] .ib-pal-in input';

addEventListener('keydown', e => {
  if (e.key.toLowerCase() !== 'k' || !(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
  e.preventDefault();
  const oryn = window.__oryn;
  if (oryn) {
    const p = oryn.director.progressOf('inbox', PALETTE_AT);
    if (p !== null && Math.abs(oryn.scroll.progress - p) > 1e-3) oryn.scroll.scrollTo(p);
  } else {
    document.getElementById('ch-inbox')?.scrollIntoView({ behavior: 'smooth' });
  }
  focusWhenShown(PALETTE_INPUT);
});

/** 滑到面板期间章节可能还是 inert / 隐藏，等它真正可见再聚焦（最多等 10 秒）。 */
function focusWhenShown(selector: string): void {
  const deadline = performance.now() + 10_000;
  const tick = () => {
    const el = document.querySelector<HTMLInputElement>(selector);
    const section = el?.closest('section');
    if (el && section && !section.inert && getComputedStyle(el).visibility === 'visible') {
      el.focus({ preventScroll: true });
      return;
    }
    if (performance.now() < deadline) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
