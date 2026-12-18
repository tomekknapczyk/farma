import { describe, expect, it } from 'vitest';
import { SIDE_VIEW } from '../../src/art/sideView';
import { slalomLaneAt, slalomSplitY, zoomFor } from '../../src/game/train/view';

const LAY = SIDE_VIEW.slalom;
/** Screen y of a world y on the side-view band (the camera centres the 120 px band vertically). */
const screenY = (worldY: number, h: number, zoom: number) => h / 2 + (worldY - SIDE_VIEW.bg.h / 2) * zoom;

describe('mini-game view helpers', () => {
  it('zoomFor: whole-pixel zoom from 3 up, fractional (min 1) below', () => {
    expect(zoomFor(1180, 820, 170)).toBe(6);
    expect(zoomFor(820, 1180, 170)).toBe(4);
    expect(zoomFor(1024, 768, 170)).toBe(6);
    expect(zoomFor(400, 300, 170)).toBeCloseTo(2.353, 2);
    expect(zoomFor(100, 100, 170)).toBe(1);
  });

  it('slalom tap split lies midway between the two lanes on screen (landscape and portrait)', () => {
    for (const [w, h] of [[1180, 820], [820, 1180], [1024, 768]]) {
      const z = zoomFor(w, h, 170);
      const far = screenY(LAY.farGroundY, h, z);
      const near = screenY(LAY.nearGroundY, h, z);
      expect(slalomSplitY(h, z)).toBeCloseTo((far + near) / 2, 6);
      // a tap on the upper (far) track — at or just below its ground line — goes far; the near track goes near
      expect(slalomLaneAt(far + 2, h, z)).toBe('far');
      expect(slalomLaneAt(far - 40, h, z)).toBe('far');
      expect(slalomLaneAt(near - 2, h, z)).toBe('near');
      expect(slalomLaneAt(near + 60, h, z)).toBe('near');
      // the old rule (screen half) would have sent a tap on the far track down
      expect(far).toBeGreaterThan(h / 2);
    }
  });
});
