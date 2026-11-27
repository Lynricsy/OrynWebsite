import type { ChapterDef } from '../../engine/types';
import html from './boxes.html?raw';
import '../orb/g4.css';
import './boxes.css';

/** S13 · Boxes（E7）：仰拍常驻晶柱，每个应用一盏灯；悬停看预览；回滚时生长层退回一层。 */
export const boxes: ChapterDef = {
  id: 'boxes',
  title: 'Boxes',
  length: 200,
  html,
  nav: 'light',
  poster: '/env/g4-crystal/poster-boxes.jpg',
  load: () => import('./chapter').then(m => m.default),
};
