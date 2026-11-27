/**
 * 章节注册表 · the single source of truth for the story order.
 * 故事按 docs/design/storyboard.md 分成五组，每组的条目写在 src/timeline/g<N>.ts，由该组执行者独占编辑；
 * 这里只按顺序拼接。章节代码在 src/scenes/<id>/（见 ENGINE.md）。
 */
import type { TimelineEntry } from './engine/director';
import { g1 } from './timeline/g1';
import { g2 } from './timeline/g2';
import { g3 } from './timeline/g3';
import { g4 } from './timeline/g4';
import { g5 } from './timeline/g5';

const isTransition = (e: TimelineEntry): boolean => 'transition' in e;

/**
 * 转场必须夹在两个章节之间。分组并行开发时，组边界上的转场可能暂时缺少另一侧的章节，
 * 这里把这类转场去掉，保证任何拼接状态下时间线都合法。
 */
function wellFormed(entries: TimelineEntry[]): TimelineEntry[] {
  return entries.filter((e, i) => {
    if (!isTransition(e)) return true;
    const prev = entries[i - 1];
    const next = entries[i + 1];
    return prev !== undefined && next !== undefined && !isTransition(prev) && !isTransition(next);
  });
}

export const timeline: TimelineEntry[] = wellFormed([...g1, ...g2, ...g3, ...g4, ...g5]);
