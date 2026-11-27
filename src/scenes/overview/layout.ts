/**
 * 碑林布局：18 块功能碑围着主碑排成日晷式圆环（主碑是晷针）。首屏推进终点、overview 的
 * 行走 / 罗盘与 StoneField（几何、阴影）共用同一套坐标。名册见 roster.ts。
 */
import { SLAB } from '../hero/salt-flat';

export const RING_R = 60;

/** Ring angle of stone k (radians from +z toward +x); the south gate (±14°) opens between the first and last. */
export const stoneAngle = (k: number): number => ((14 + (332 / 17) * k) * Math.PI) / 180;

/** Ground position of stone k: [x, z]. */
export function stoneXZ(k: number): [number, number] {
  const a = stoneAngle(k);
  return [SLAB.x + RING_R * Math.sin(a), SLAB.z + RING_R * Math.cos(a)];
}

/** Small yaw per stone so the circle reads hand-set, not machined (radians). */
export const stoneYaw = (k: number): number => [0.12, -0.2, 0.3, -0.08, 0.18, -0.26, 0.05, -0.14, 0.22, 0, -0.3, 0.1, -0.06, 0.24, -0.18, 0.08, -0.1, 0.16][k] ?? 0;

/** The far stone with a lit window on the horizon (伏笔: the assistant's computer, recalled at night). */
export const LAMP_STONE = { x: -520, z: -1380, w: 4, h: 10, d: 2.4 } as const;

/**
 * Where the hero's glide lands and the overview opens: ground level ~105 m south of the ring, a little
 * west, looking left of the slab so it stands on the right edge and the sky on the left is free for the
 * T4 title.
 */
export const GATE_POSE = { x: -26, y: 1.6, z: SLAB.z + RING_R + 105, lookX: -70, lookY: 16, lookZ: SLAB.z } as const;
