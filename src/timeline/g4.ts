/** 分组时间线 G4 晶与暴（orb → sandbox → boxes → config → t-breach → security → t-dust）：只由 G4 执行者编辑。 */
import type { TimelineEntry } from '../engine/director';
import { boxes } from '../scenes/boxes';
import { config } from '../scenes/config';
import { breach } from '../scenes/config/breach';
import { orb } from '../scenes/orb';
import { sandbox } from '../scenes/sandbox';
import { security } from '../scenes/security';
import { dust } from '../scenes/security/dust';

export const g4: TimelineEntry[] = [
  orb,
  sandbox,
  boxes,
  config,
  { transition: breach(), length: 180, id: 't-breach' },
  security,
  // B side is G5's assistant; chapters.ts drops this until it exists
  { transition: dust(), length: 180, id: 't-dust' },
];
