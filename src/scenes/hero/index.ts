import type { ChapterDef } from '../../engine/types';
import html from './hero.html?raw';
import './hero.css';

/** 首屏 · 盐原：全食开场 → 钻石环 → 白昼；随后走向黑曜石碑，止于碑缝。 */
export const hero: ChapterDef = {
  id: 'hero',
  title: '蚀原 · 首屏',
  length: 180,
  html,
  nav: 'light',
  poster: '/env/salt-flat/poster.jpg',
  load: () => import('./chapter').then(m => m.default),
};
