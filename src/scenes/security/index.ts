import type { ChapterDef } from '../../engine/types';
import html from './security.html?raw';
import '../orb/g4.css';
import './security.css';

/** S15 · 安全边界（E8 盐暴雅丹）：碑 = 控制面；风里飞的是 oryn-ph-… 假钥匙；碑面剖面演示换值与脱敏。 */
export const security: ChapterDef = {
  id: 'security',
  title: '安全边界',
  length: 250,
  html,
  nav: 'light',
  poster: '/env/g4-crystal/poster-security.jpg',
  load: () => import('./chapter').then(m => m.default),
};
