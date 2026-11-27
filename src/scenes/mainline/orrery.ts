import { Color, Vector3 } from 'three';
import { DEG, clamp } from '../../engine/math';
import { POLE } from '../assistant/night-lake';

/**
 * The mainline orrery: topic stars on a ring about the celestial pole, phased so each reaches the
 * checkpoint (straight above the pole) at its own progress. Shared with inbox, which inherits the
 * final sky (spun by SPIN) and the one star that spoke.
 */
export const RHO = 11 * DEG;
export const DIAL_RHO = 15 * DEG;
export const SPIN = 100 * DEG;
const SPIN_A = 0.22, SPIN_B = 0.82;
export const CROSS = [0.3, 0.42, 0.55, 0.66, 0.77] as const;
export const SAY = 2;
export const PAUSED = 4;

const UP = new Vector3(0, 1, 0);
const E_UP = UP.clone().addScaledVector(POLE, -UP.dot(POLE)).normalize();
const E_SIDE = new Vector3().crossVectors(POLE, E_UP);

/** Celestial direction at `phase` (0 = checkpoint, straight above the pole) on a ring of radius `rho`. */
export function ringDir(phase: number, rho: number, out: Vector3): Vector3 {
  return out.copy(POLE).multiplyScalar(Math.cos(rho))
    .addScaledVector(E_UP, Math.sin(rho) * Math.cos(phase))
    .addScaledVector(E_SIDE, Math.sin(rho) * Math.sin(phase));
}

/** Sky rotation at mainline progress `u`. */
export const spinAt = (u: number): number => SPIN * clamp((u - SPIN_A) / (SPIN_B - SPIN_A));

/** Celestial direction of topic `i`. */
export const topicDir = (i: number, out: Vector3): Vector3 => ringDir(-spinAt(CROSS[i]!), RHO, out);

export const WARM = new Color(1.0, 0.86, 0.66);
export const WHITE = new Color(0.86, 0.9, 1.0);
export const PALE = new Color(0.62, 0.72, 0.95);
/** Brightness the speaking star settles at (end of mainline). */
export const SAY_REST = 0.5 + 2.6 * 0.4;
