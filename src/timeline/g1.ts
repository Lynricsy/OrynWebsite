/** 分组时间线 G1 盐原（hero → t-diamond → overview → t-seam）：只由 G1 执行者编辑。 */
import type { TimelineEntry } from '../engine/director';
import { mask } from '../engine/transitions';
import { hero } from '../scenes/hero';

export const g1: TimelineEntry[] = [
  hero,
  { transition: mask({ shape: 'slit', flash: 0.3 }), length: 120, id: 'seam' },
];
