import type { ChapterDef } from '../../engine/types';
import html from './hero.html?raw';
import './hero.css';

/** 首屏 · 盐原：全食开场 → 钻石环 → 残日午后；随后起飞，滑行近 500 m 落进主碑外的碑林门口。 */
export const hero: ChapterDef = {
  id: 'hero',
  title: '蚀原 · 首屏',
  length: 200,
  html,
  nav: 'light',
  poster: '/env/salt-flat/poster.jpg',
  load: () => import('./chapter').then(m => m.default),
};
