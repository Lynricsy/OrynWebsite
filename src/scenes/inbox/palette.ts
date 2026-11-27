import { timeline } from '../../chapters';
import type { TimelineEntry } from '../../engine/director';
import type { ChapterDef } from '../../engine/types';
import { STONES } from '../overview/roster';

/*
 * ⌘K 章节面板：列表与键盘筛选是纯 DOM，WebGL 章节工厂与静态降级（不跑章节工厂）共用。
 * 列表项是指向 #ch-<id> 的真实锚点，并带 data-goto：WebGL 模式由 boot 的 data-goto 平滑滑动，静态模式走普通锚点。
 */

const GROUP: Record<string, string> = {
  hero: '盐原', overview: '盐原',
  workbench: '碑内', transcript: '碑内', selection: '碑内', views: '碑内', artifacts: '碑内', files: '碑内',
  takeover: '金与镜', projects: '金与镜', memory: '金与镜',
  orb: '晶与暴', sandbox: '晶与暴', boxes: '晶与暴', config: '晶与暴', security: '晶与暴',
  assistant: '夜与轨道', mainline: '夜与轨道', inbox: '夜与轨道', clients: '夜与轨道', finale: '夜与轨道',
};
// 章节编号 = 碑林罗盘上的顺序（也是滚动顺序），与各章 kicker 一致
const NUM: Record<string, number> = Object.fromEntries(STONES.map((s, i) => [s.id, i + 1]));
const isChapter = (e: TimelineEntry): e is ChapterDef => !('transition' in e);

function buildList(list: HTMLElement): HTMLAnchorElement[] {
  // 章节离场会被卸载、回来时重建：先清空，避免列表越叠越多
  list.replaceChildren();
  const items: HTMLAnchorElement[] = [];
  let group = '';
  for (const def of timeline.filter(isChapter)) {
    const g = GROUP[def.id] ?? '其它';
    if (g !== group) {
      group = g;
      const h = document.createElement('h4');
      h.textContent = g;
      list.appendChild(h);
    }
    const a = document.createElement('a');
    a.href = `#ch-${def.id}`;
    a.dataset['goto'] = `${def.id}:${def.id === 'hero' ? 0 : 0.5}`;
    a.dataset['q'] = `${def.title} ${def.id}`.toLowerCase();
    const n = NUM[def.id];
    a.innerHTML = `<i>${n === undefined ? '◐' : String(n).padStart(2, '0')}</i><span></span><small>${def.id}</small>`;
    a.querySelector('span')!.textContent = def.title;
    list.appendChild(a);
    items.push(a);
  }
  return items;
}

/** 在 root（收件箱章节 section）里挂上面板：生成列表、接好筛选与方向键。返回卸载函数。 */
export function mountPalette(root: ParentNode): () => void {
  const input = root.querySelector<HTMLInputElement>('.ib-pal-in input');
  const list = root.querySelector<HTMLElement>('.ib-pal-list');
  if (!input || !list) return () => {};
  const items = buildList(list);

  /* 选中项始终是一个元素（或空），方向键只在当前可见项里移动；筛空时清选择，Enter 不跳 */
  const visible = () => items.filter(a => !a.hidden);
  let cur: HTMLAnchorElement | null = null;
  const select = (a: HTMLAnchorElement | null) => {
    cur = a;
    for (const it of items) it.setAttribute('aria-selected', String(it === a));
    a?.scrollIntoView({ block: 'nearest' });
  };
  input.value = '';
  select(items.find(a => a.dataset['goto']?.startsWith('inbox:')) ?? items[0] ?? null);
  const onInput = () => {
    const s = input.value.trim().toLowerCase();
    for (const a of items) a.hidden = !!s && !a.dataset['q']!.includes(s);
    select(visible()[0] ?? null);
  };
  const step = (d: 1 | -1) => {
    const vis = visible();
    if (!vis.length) return;
    const at = cur ? vis.indexOf(cur) : -1;
    select(at < 0 ? vis[d > 0 ? 0 : vis.length - 1]! : vis[(at + d + vis.length) % vis.length]!);
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
    else if (e.key === 'Enter') { e.preventDefault(); if (cur && !cur.hidden) cur.click(); }
    else if (e.key === 'Escape') { input.blur(); }
  };
  input.addEventListener('input', onInput);
  input.addEventListener('keydown', onKey);
  return () => {
    input.removeEventListener('input', onInput);
    input.removeEventListener('keydown', onKey);
  };
}
