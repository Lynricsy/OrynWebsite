import type { ChapterDef } from '../../engine/types';
import html from './transcript.html?raw';
import './column.css';
import './transcript.css';

/** S3 转录与工具卡（E3 光室）：中幕放大到整屏，DOM 重排的 bash Pseudo 卡随滚动逐行执行。 */
export const transcript: ChapterDef = {
  id: 'transcript',
  title: '转录与工具卡',
  length: 200,
  html,
  nav: 'dark',
  poster: '/env/g2-monolith/poster-transcript.jpg',
  load: () => import('./chapter').then(m => m.default),
};
