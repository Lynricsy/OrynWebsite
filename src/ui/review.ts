import * as stele from '../world/realms/stele';
import type { Play } from './dom';

export function mountReview(): Play {
  return { section: 'review', shot: stele.shot, post: stele.post };
}
