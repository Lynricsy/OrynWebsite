import type { ChapterDef } from '../../engine/types';
import html from './clients.html?raw';
import '../assistant/g5.css';
import './clients.css';

/** S19 · 全端客户端（E10 轨道）：浏览器、桌面、手机、CLI 四个真实壳体环绕地球，同一线程同步滚动；夜面光点 = 设备。 */
export const clients: ChapterDef = {
  id: 'clients',
  title: '全端客户端',
  length: 230,
  html,
  nav: 'light',
  poster: '/env/g5-night/poster-clients.jpg',
  load: () => import('./chapter').then(m => m.default),
};
