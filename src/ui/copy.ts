/** 复制按钮。没有剪贴板权限时选中原文，请用户自己按快捷键。 */
import { $ } from './dom';

export function mountCopy(): void {
  document.querySelectorAll<HTMLButtonElement>('button[data-copy]').forEach(btn => {
    const label = btn.querySelector('span')!, idle = label.textContent!;
    let timer = 0;
    btn.addEventListener('click', async () => {
      const src = $(btn.dataset['copy']!);
      let ok = true;
      try { await navigator.clipboard.writeText(src.textContent!); } catch { ok = false; }
      if (!ok) { src.scrollIntoView({ block: 'center' }); getSelection()?.selectAllChildren(src); }
      label.textContent = ok ? '已复制，粘贴给你的 Agent' : '已选中，按 Ctrl/⌘ C';
      document.dispatchEvent(new Event('oryn:copied'));
      clearTimeout(timer);
      timer = window.setTimeout(() => { label.textContent = idle; }, 3200);
    });
  });
}
