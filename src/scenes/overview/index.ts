import type { ChapterDef } from '../../engine/types';
import html from './overview.html?raw';
import { STONES } from './roster';
import './overview.css';

const marks = STONES.map(
  (s, i) => `<li><a class="ov-mark ui-glass ui-btn ui-light" href="#ch-${s.id}" data-goto="${s.id}:0.06" data-k="${i}"><span class="n">${String(i + 1).padStart(2, '0')}</span><b>${s.name}</b><small>${s.tag}</small></a></li>`,
).join('');

/** S1 全景 · 盐原碑林：18 块功能碑围着主碑排成日晷，穿过碑门、升起俯看即成章节罗盘。 */
export const overview: ChapterDef = {
  id: 'overview',
  title: '全景 · 碑林',
  length: 350,
  html: html.replace('<!--marks-->', marks),
  nav: 'light',
  poster: '/env/g1-saltflat/overview-poster.jpg',
  load: () => import('./chapter').then(m => m.default),
};
