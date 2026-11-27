import type { ChapterDef } from '../../engine/types';
import html from './views.html?raw';
import './views.css';

/** S5 视图（E4 碑廊）：碑壁里由组件块逐块拼出 KPI → 图表 → 表单；快捷回复可点并锁定。 */
export const views: ChapterDef = {
  id: 'views',
  title: '视图',
  length: 180,
  html,
  nav: 'light',
  poster: '/env/g2-monolith/poster-views.jpg',
  load: () => import('./chapter').then(m => m.default),
};
