import * as train from '../world/realms/train';
import type { Play } from './dom';

export function mountAway(): Play {
  return { section: 'away', shot: train.shot, post: train.post };
}
