/**
 * 章节注册表 · the single source of truth for the story order.
 * One line per chapter, one line per transition between two chapters. Nothing else goes here.
 * Chapter code lives in src/scenes/<id>/ (see ENGINE.md).
 */
import type { TimelineEntry } from './engine/director';
import { mask } from './engine/transitions';
import { hero } from './scenes/hero';
import { exampleVitrine } from './scenes/example-vitrine';

export const timeline: TimelineEntry[] = [
  hero,
  { transition: mask({ shape: 'slit', flash: 0.3 }), length: 120, id: 'seam' },
  exampleVitrine,
];
