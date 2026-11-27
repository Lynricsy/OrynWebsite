import type { ChapterDef } from '../../engine/types';
import html from './orb.html?raw';
import './g4.css';
import './orb.css';

/** S11 · 执行环境 orb（E7 盐晶层）：每条线程一块盐晶，冻结蒙霜、唤醒透光；四种后端；快照与预热池。 */
export const orb: ChapterDef = {
  id: 'orb',
  title: '执行环境 · orb',
  length: 200,
  html,
  nav: 'light',
  poster: '/env/g4-crystal/poster-orb.jpg',
  load: () => import('./chapter').then(m => m.default),
};
