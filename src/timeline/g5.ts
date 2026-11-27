/** 分组时间线 G5 夜与轨道（assistant → mainline → inbox → t-ascent → clients → t-syzygy → finale）：只由 G5 执行者编辑。 */
import type { TimelineEntry } from '../engine/director';
import { assistant } from '../scenes/assistant';
import { clients } from '../scenes/clients';
import { tSyzygy } from '../scenes/clients/t-syzygy';
import { finale } from '../scenes/finale';
import { inbox } from '../scenes/inbox';
import { tAscent } from '../scenes/inbox/t-ascent';
import { mainline } from '../scenes/mainline';

export const g5: TimelineEntry[] = [
  assistant,
  mainline,
  inbox,
  { transition: tAscent(), length: 170, id: 't-ascent' },
  clients,
  { transition: tSyzygy(), length: 180, id: 't-syzygy' },
  finale,
];
