import type { ChapterDef } from '../../engine/types';
import html from './sandbox.html?raw';
import '../orb/g4.css';
import './sandbox.css';

/** S12 · Agent 沙箱（E7）：晶内气泡即沙箱；断网细丝断开仍在跑，空闲倒计时归零气泡碎裂。 */
export const sandbox: ChapterDef = {
  id: 'sandbox',
  title: 'Agent 沙箱',
  length: 160,
  html,
  nav: 'light',
  poster: '/env/g4-crystal/poster-sandbox.jpg',
  load: () => import('./chapter').then(m => m.default),
};
