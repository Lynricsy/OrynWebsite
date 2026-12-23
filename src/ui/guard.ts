import * as gorge from '../world/realms/gorge';
import type { Play } from './dom';

export function mountGuard(): Play {
  return { section: 'guard', shot: gorge.shot, post: gorge.post };
}
