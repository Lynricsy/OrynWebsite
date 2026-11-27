/**
 * 分组时间线 G1 盐原：只由 G1 执行者编辑。
 * hero（首屏 + 起飞滑入碑林，原分镜 t-diamond 段并入 hero 尾段）→ overview（碑林 / 章节罗盘）→ t-seam（穿过碑缝，B 侧是 G2 的 workbench）。
 */
import type { TimelineEntry } from '../engine/director';
import { hero } from '../scenes/hero';
import { overview } from '../scenes/overview';
import { seam } from '../scenes/overview/seam';

export const g1: TimelineEntry[] = [
  hero,
  overview,
  { transition: seam, length: 240, id: 't-seam' },
];
