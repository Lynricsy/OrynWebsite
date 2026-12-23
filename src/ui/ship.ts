import * as pad from '../world/realms/pad';
import type { Play } from './dom';

export function mountShip(): Play {
  return { section: 'ship', shot: pad.shot, post: pad.post };
}
