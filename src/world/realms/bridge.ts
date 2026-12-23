import type { Post, Shot } from '../engine';

export function shot(p: number, aspect: number): Shot {
  return { realm: 'bridge', lens: { pos: [0, 2, 10 - 4 * p], focal: aspect < 1 ? 1 : 1.4 }, values: {} };
}
export const post = (_p: number): Partial<Post> => ({});
