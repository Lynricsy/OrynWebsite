import type { ChapterDef } from '../../engine/types';
import html from './projects.html?raw';
import './projects.css';

/** S9 · 项目：坠入镜中，倒立的碑林，每座碑是一个仓库。 */
export const projects: ChapterDef = {
  id: 'projects',
  title: '项目',
  length: 200,
  html,
  nav: 'light',
  poster: '/env/g3-goldmirror/poster-projects.jpg',
  load: () => import('./chapter').then(m => m.default),
};
