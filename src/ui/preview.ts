import * as cinema from '../world/realms/cinema';
import type { Play } from './dom';

export function mountPreview(): Play {
  return { section: 'preview', shot: cinema.shot, post: cinema.post };
}
