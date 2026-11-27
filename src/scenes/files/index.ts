import type { ChapterDef } from '../../engine/types';
import html from './files.html?raw';
import './files.css';

/** S7 文件预览（E4 碑廊 · 圆厅）：黑曜石台上可拖转的 3D 模型，PDF / Notebook / 字体样张标本。 */
export const files: ChapterDef = {
  id: 'files',
  title: '文件预览',
  length: 180,
  html,
  nav: 'light',
  poster: '/env/g2-monolith/poster-files.jpg',
  load: () => import('./chapter').then(m => m.default),
};
