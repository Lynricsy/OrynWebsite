import type { ChapterDef } from '../../engine/types';
import html from './inbox.html?raw';
import '../assistant/g5.css';
import './inbox.css';

/** S18 · 收件箱与 ⌘K（E9）：「需要你」星座、/inbox 分诊台；⌘K 面板浮起，也是全站章节导航。 */
export const inbox: ChapterDef = {
  id: 'inbox',
  title: '收件箱与命令面板',
  length: 190,
  html,
  nav: 'light',
  poster: '/env/g5-night/poster-inbox.jpg',
  load: () => import('./chapter').then(m => m.default),
};
