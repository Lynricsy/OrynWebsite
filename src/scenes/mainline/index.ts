import type { ChapterDef } from '../../engine/types';
import html from './mainline.html?raw';
import '../assistant/g5.css';
import './mainline.css';

/** S17 · 主线与后台研究（E9）：全站最静——长久仰望；每颗星是一个话题，值得说的才亮。 */
export const mainline: ChapterDef = {
  id: 'mainline',
  title: '主线与后台研究',
  length: 210,
  html,
  nav: 'light',
  poster: '/env/g5-night/poster-mainline.jpg',
  load: () => import('./chapter').then(m => m.default),
};
