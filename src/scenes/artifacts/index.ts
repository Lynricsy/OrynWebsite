import type { ChapterDef } from '../../engine/types';
import html from './artifacts.html?raw';
import './artifacts.css';

/** S6 Artifacts（E4 碑廊）：三版方案嵌板、「选定此方案」、版本薄片、Office 原生文件。 */
export const artifacts: ChapterDef = {
  id: 'artifacts',
  title: 'Artifacts',
  length: 250,
  html,
  nav: 'light',
  poster: '/env/g2-monolith/poster-artifacts.jpg',
  load: () => import('./chapter').then(m => m.default),
};
