import type { ChapterDef } from '../../engine/types';
import html from './workbench.html?raw';
import './workbench.css';

/** S2 工作台（E3 光室）：三块光幕弧形排开，工作台三栏沿 z 轴拉开成爆炸视图；「亲手试试」接入实时界面。 */
export const workbench: ChapterDef = {
  id: 'workbench',
  title: '工作台 · 一屏看全',
  length: 260,
  html,
  nav: 'dark',
  poster: '/env/g2-monolith/poster-workbench.jpg',
  load: () => import('./chapter').then(m => m.default),
};
