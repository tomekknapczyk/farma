/**
 * Pure view maths shared by the mini-game scenes (no Phaser): the camera zoom on the 120-px side-view band and the
 * slalom's tap split. The scenes centre the band vertically, so world y maps to screen y = h/2 + (y − bandH/2) × zoom.
 */
import { SIDE_VIEW } from '../../art/sideView';
import type { Lane } from './slalom';

const BAND_H = SIDE_VIEW.bg.h;
const LAY = SIDE_VIEW.slalom;

/** Zoom that fits the band's height and `viewW` world px across: whole pixels from 3 up (crisp), else ≥ 1. */
export function zoomFor(screenW: number, screenH: number, viewW: number): number {
  const raw = Math.min(screenH / BAND_H, screenW / viewW);
  return raw >= 3 ? Math.floor(raw) : Math.max(1, raw);
}

/** Screen y (CSS px) midway between the far and the near lane: taps above it ask for the far lane. */
export function slalomSplitY(screenH: number, zoom: number): number {
  return screenH / 2 + ((LAY.farGroundY + LAY.nearGroundY) / 2 - BAND_H / 2) * zoom;
}

/** The lane a tap at screen y asks for. */
export function slalomLaneAt(screenY: number, screenH: number, zoom: number): Lane {
  return screenY < slalomSplitY(screenH, zoom) ? 'far' : 'near';
}
