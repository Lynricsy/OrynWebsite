import type { ChapterDef } from '../../engine/types';
import html from './selection.html?raw';
import '../transcript/column.css';
import './selection.css';

/** S4 输入与选区（E3 光室）：可划选的真实正文、解释卡、Esc Esc 倒带、缓存读数小环。 */
export const selection: ChapterDef = {
  id: 'selection',
  title: '输入与选区',
  length: 160,
  html,
  nav: 'dark',
  poster: '/env/g2-monolith/poster-selection.jpg',
  load: () => import('./chapter').then(m => m.default),
};
