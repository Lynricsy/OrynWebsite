import * as tower from '../world/realms/tower';
import type { Play } from './dom';

export function mountSchedule(): Play {
  return { section: 'schedule', shot: tower.shot, post: tower.post };
}
