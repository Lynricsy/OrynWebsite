import type { ChapterDef } from '../../engine/types';
import html from './assistant.html?raw';
import './g5.css';
import './assistant.css';

/** S16 · 全局助手（E9 夜湖银河）：走向那扇亮窗——助手之碑，碑面是它自己的电脑；文件库；确认卡。 */
export const assistant: ChapterDef = {
  id: 'assistant',
  title: '全局助手',
  length: 260,
  html,
  nav: 'light',
  poster: '/env/g5-night/poster-assistant.jpg',
  load: () => import('./chapter').then(m => m.default),
};
