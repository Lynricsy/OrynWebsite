import * as stage from '../world/realms/stage';
import type { Play } from './dom';

export function mountRoom(): Play {
  return { section: 'room', shot: stage.shot, post: stage.post };
}
