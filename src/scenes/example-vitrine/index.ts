import type { ChapterDef } from '../../engine/types';
import html from './room.html?raw';
import './room.css';

/** 示例章节：白色光室里一块 vitrine。只为证明引擎契约，后续由正式章节替换。 */
export const exampleVitrine: ChapterDef = {
  id: 'example-vitrine',
  title: '示例 · 光室 vitrine',
  length: 160,
  html,
  nav: 'dark',
  load: () => import('./chapter').then(m => m.default),
};
