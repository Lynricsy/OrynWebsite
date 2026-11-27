import type { ChapterDef } from '../../engine/types';
import html from './finale.html?raw';
import '../assistant/g5.css';
import './finale.css';

/** 终 · finale（E1 黎明）：回到首屏机位，◐|；部署命令、GitHub、文档。 */
export const finale: ChapterDef = {
  id: 'finale',
  title: '黎明 · 开始部署',
  length: 140,
  html,
  nav: 'light',
  poster: '/env/g5-night/poster-finale.jpg',
  load: () => import('./chapter').then(m => m.default),
};
