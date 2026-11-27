/** 分组时间线：只由该组执行者编辑；顺序与 docs/design/storyboard.md 一致。 */
import type { TimelineEntry } from '../engine/director';
import { memory } from '../scenes/memory';
import { tRoots } from '../scenes/memory/roots';
import { projects } from '../scenes/projects';
import { tPlunge } from '../scenes/projects/plunge';
import { takeover } from '../scenes/takeover';

export const g3: TimelineEntry[] = [
  takeover,
  { transition: tPlunge(), length: 320, id: 't-plunge' },
  projects,
  memory,
  // B 侧是 G4 的 orb；它接上之前，chapters.ts 会自动略去这条转场
  { transition: tRoots(), length: 180, id: 't-roots' },
];
