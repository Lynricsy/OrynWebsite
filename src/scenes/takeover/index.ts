import type { ChapterDef } from '../../engine/types';
import html from './takeover.html?raw';
import './takeover.css';

/** S8 · 远程桌面与接管：天井金室，光柱里降下的桌面屏，访客可以亲手接管。 */
export const takeover: ChapterDef = {
  id: 'takeover',
  title: '远程桌面与接管',
  length: 220,
  html,
  nav: 'light',
  poster: '/env/g3-goldmirror/poster-takeover.jpg',
  load: () => import('./chapter').then(m => m.default),
};
