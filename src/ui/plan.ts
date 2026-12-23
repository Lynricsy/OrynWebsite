import * as bridge from '../world/realms/bridge';
import type { Play } from './dom';

export function mountPlan(): Play {
  return { section: 'plan', shot: bridge.shot, post: bridge.post };
}
