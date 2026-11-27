import '@fontsource-variable/fraunces/full.css';
import '@fontsource-variable/mona-sans/wdth.css';
import '@fontsource-variable/noto-sans-sc/wght.css';
import '@fontsource-variable/jetbrains-mono/wght.css';
import './styles/base.css';
import { timeline } from './chapters';
import { boot } from './engine/boot';
import { mountPalette } from './scenes/inbox/palette';

void boot(timeline).then(() => {
  // 静态降级不跑章节工厂：⌘K 面板的列表与筛选在这里挂上
  const inbox = document.querySelector<HTMLElement>('.static [data-chapter="inbox"]');
  if (inbox) mountPalette(inbox);
});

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

/*
 * 复制按钮：<button data-copy="选择器"> 复制所在区块内匹配元素的文字（多个用换行连接）。
 * 放在站点层是因为静态降级不跑章节工厂；普通 HTTP 下没有 navigator.clipboard，退回 execCommand，
 * 两者都失败就选中原文，提示手动复制。
 */
document.addEventListener('click', e => {
  const btn = (e.target as Element | null)?.closest<HTMLButtonElement>('button[data-copy]');
  if (!btn) return;
  const scope = btn.closest('section') ?? document.body;
  const nodes = [...scope.querySelectorAll(btn.dataset['copy']!)];
  if (!nodes.length) return;
  void copyText(nodes.map(n => n.textContent ?? '').join('\n')).then(ok => {
    if (!ok) selectNodes(nodes);
    btn.textContent = ok ? '已复制' : '已选中，按 Ctrl/⌘ C';
    btn.dataset['done'] = ok ? '1' : 'manual';
  });
});

async function copyText(text: string): Promise<boolean> {
  if (window.isSecureContext && navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch { /* 权限被拒：继续走 execCommand */ }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.setAttribute('readonly', '');
  ta.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
  document.body.appendChild(ta);
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch { /* 不支持 */ }
  ta.remove();
  return ok;
}

function selectNodes(nodes: Element[]): void {
  const range = document.createRange();
  range.setStartBefore(nodes[0]!);
  range.setEndAfter(nodes[nodes.length - 1]!);
  const sel = getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
}
