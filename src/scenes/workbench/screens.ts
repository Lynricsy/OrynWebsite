import { Group, Vector3, type Camera } from 'three';
import { lerp } from '../../engine/math';
import type { Vitrine, VitrineLayer } from '../../engine/vitrine';
import { LightScreen } from './light-screen';

/**
 * The real Oryn workbench (mock mode, 1440×900 @2x) split into its three floating panes — thread tree,
 * conversation, this machine's info panel — each a crisp DOM crop of the same screenshot standing on its
 * own light sheet. Assembled, the three crops are pixel-identical to the full window.
 *
 * Shared by workbench (assemble → explode → arc) and transcript (starts from the arc).
 */
export const SHOT = { url: '/product/workbench-light.webp', w: 1440, h: 900 } as const;
/** Pane rectangles in CSS px of the screenshot (measured from the 2x capture). */
export const COLS = {
  L: { x: 7, y: 7, w: 290, h: 885 },
  M: { x: 304.5, y: 8.5, w: 698.5, h: 882.5 },
  R: { x: 1012.5, y: 8.5, w: 418.5, h: 882.5 },
} as const;
export type ColName = keyof typeof COLS;
export const COL_NAMES: readonly ColName[] = ['L', 'M', 'R'];
/** Metres per CSS px. */
export const PX = 0.0034;
/** Floor clearance of the assembled window's bottom edge. */
export const WINDOW_Y0 = 0.32;

/** Bottom-centre of a pane + yaw (radians, + turns its face toward +x). */
export interface PanePose { x: number; y: number; z: number; yaw: number }
export type Layout = Record<ColName, PanePose>;

/** The window as captured: the three panes side by side in one plane. */
export const ASSEMBLED: Layout = (() => {
  const o = {} as Layout;
  for (const n of COL_NAMES) {
    const c = COLS[n];
    o[n] = { x: (c.x + c.w / 2 - SHOT.w / 2) * PX, y: WINDOW_Y0 + (SHOT.h - c.y - c.h) * PX, z: 0, yaw: 0 };
  }
  return o;
})();

/** Three light screens in an arc around the viewer (E3 key image); transcript starts here. */
export const ARC: Layout = {
  L: { x: -3.15, y: WINDOW_Y0, z: -0.45, yaw: 0.52 },
  M: { x: 0, y: WINDOW_Y0, z: -1.25, yaw: 0 },
  R: { x: 3.1, y: WINDOW_Y0, z: -0.45, yaw: -0.52 },
};
export const ARC_CAMERA = { pos: [0, 1.78, 7.7] as const, look: [0, 1.74, -1.25] as const, fov: 34 };

export function mixLayout(a: Layout, b: Layout, k: number, out: Layout): Layout {
  for (const n of COL_NAMES) {
    const p = (out[n] ??= { x: 0, y: 0, z: 0, yaw: 0 }), A = a[n], B = b[n];
    p.x = lerp(A.x, B.x, k); p.y = lerp(A.y, B.y, k); p.z = lerp(A.z, B.z, k); p.yaw = lerp(A.yaw, B.yaw, k);
  }
  return out;
}

export interface Pane {
  readonly name: ColName;
  readonly vitrine: Vitrine;
  readonly sheet: LightScreen;
  /** Size in metres. */
  readonly w: number;
  readonly h: number;
}

const SHEET_MARGIN = 0.028;
/** CSS px trimmed off the bottom of a pane lifted out as a reading slice (see pose). */
const SLICE_CUT = 190;
const _v = new Vector3();

export class WorkbenchScreens {
  readonly group = new Group();
  readonly panes: Record<ColName, Pane>;

  constructor(layer: VitrineLayer) {
    const panes = {} as Record<ColName, Pane>;
    for (const n of COL_NAMES) {
      const c = COLS[n];
      const el = document.createElement('div');
      el.className = `wb-pane wb-pane-${n}`;
      const img = document.createElement('img');
      img.src = SHOT.url;
      img.alt = n === 'L' ? 'Oryn 左栏：按项目组织的线程树' : n === 'M' ? 'Oryn 中栏：对话转录与工具卡' : 'Oryn 右栏：这台环境的信息面板';
      img.decoding = 'async';
      img.draggable = false;
      img.style.cssText = `position:absolute;left:${-c.x}px;top:${-c.y}px;width:${SHOT.w}px;height:${SHOT.h}px;max-width:none;object-fit:fill`;
      el.appendChild(img);
      const vitrine = layer.panel(el, { width: c.w * PX, pxWidth: c.w, pxHeight: c.h, radius: 16, className: 'wb-pane-frame' });
      const sheet = new LightScreen({ w: c.w * PX + SHEET_MARGIN * 2, h: c.h * PX + SHEET_MARGIN * 2, face: 0.97, rim: 1.0, halo: 0.07, radius: 0.07 });
      this.group.add(sheet.group);
      panes[n] = { name: n, vitrine, sheet, w: c.w * PX, h: c.h * PX };
    }
    this.panes = panes;
  }

  /**
   * Place one pane (DOM crop + its sheet); `lift` raises it toward the viewer along its normal. `slice`
   * (0..1) lifts it out as a reading slice: its light sheet fades away and its bottom SLICE_CUT px are cut,
   * so a pane brought close still fits between the page's title and caption.
   */
  pose(n: ColName, p: PanePose, opacity = 1, lift = 0, slice = 0): void {
    const pane = this.panes[n];
    const sx = Math.sin(p.yaw), cz = Math.cos(p.yaw);
    pane.sheet.pose(p.x + sx * lift, p.y - SHEET_MARGIN, p.z + cz * lift, p.yaw, 0, 0, opacity * (1 - slice));
    const o = pane.vitrine.object;
    o.position.set(p.x + sx * (lift + 0.012), p.y + pane.h / 2, p.z + cz * (lift + 0.012));
    o.rotation.set(0, p.yaw, 0);
    pane.vitrine.setOpacity(opacity);
    const clip = slice > 0 ? `inset(-60px -60px ${(SLICE_CUT * slice).toFixed(1)}px -60px round 16px)` : '';
    if (pane.vitrine.el.style.clipPath !== clip) pane.vitrine.el.style.clipPath = clip;
  }

  /** Screen position (CSS px) of a point given in a pane's own CSS px (from its top-left). */
  project(n: ColName, x: number, y: number, camera: Camera, vw: number, vh: number, out: { x: number; y: number }): { x: number; y: number } {
    const c = COLS[n], o = this.panes[n].vitrine.object;
    o.updateMatrixWorld();
    _v.set(x - c.w / 2, c.h / 2 - y, 0).applyMatrix4(o.matrixWorld).project(camera);
    out.x = (_v.x * 0.5 + 0.5) * vw;
    out.y = (-_v.y * 0.5 + 0.5) * vh;
    return out;
  }

  dispose(): void {
    for (const n of COL_NAMES) this.panes[n].sheet.dispose();
  }
}
