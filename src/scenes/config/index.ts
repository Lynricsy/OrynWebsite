import type { ChapterDef } from '../../engine/types';
import html from './config.html?raw';
import '../orb/g4.css';
import './config.css';

/** S14 · Agent 配置（E7 远景）：设置表单；保存时一道脉冲沿晶格传到所有晶体（数秒下发）。 */
export const config: ChapterDef = {
  id: 'config',
  title: 'Agent 配置',
  length: 150,
  html,
  nav: 'light',
  poster: '/env/g4-crystal/poster-config.jpg',
  load: () => import('./chapter').then(m => m.default),
};
