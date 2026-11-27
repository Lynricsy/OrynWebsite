/** 分组时间线 G2 碑内（workbench → transcript → selection → t-fall → views → artifacts → files → t-oculus）：只由 G2 执行者编辑。 */
import type { TimelineEntry } from '../engine/director';
import { workbench } from '../scenes/workbench';
import { transcript } from '../scenes/transcript';
import { selection } from '../scenes/selection';
import { tFall } from '../scenes/views/t-fall';
import { views } from '../scenes/views';
import { artifacts } from '../scenes/artifacts';
import { files } from '../scenes/files';
import { tOculus } from '../scenes/files/t-oculus';

export const g2: TimelineEntry[] = [
  workbench,
  transcript,
  selection,
  { transition: tFall(), length: 180, id: 't-fall' },
  views,
  artifacts,
  files,
  { transition: tOculus(), length: 150, id: 't-oculus' },
];
