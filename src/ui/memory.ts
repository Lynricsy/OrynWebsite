import * as abyss from '../world/realms/abyss';
import type { Play } from './dom';

export function mountMemory(): Play {
  return { section: 'memory', shot: abyss.shot, post: abyss.post };
}
