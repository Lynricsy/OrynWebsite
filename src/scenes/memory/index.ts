import type { ChapterDef } from '../../engine/types';
import html from './memory.html?raw';
import './memory.css';

/** S10 · 记忆、GitHub 与 SSH：斯涅尔窗下，倒影碎片被召回上浮，SSH 锚链沉向远方。 */
export const memory: ChapterDef = {
  id: 'memory',
  title: '记忆 · GitHub · SSH',
  length: 200,
  html,
  nav: 'light',
  poster: '/env/g3-goldmirror/poster-memory.jpg',
  load: () => import('./chapter').then(m => m.default),
};
