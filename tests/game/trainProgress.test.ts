import { describe, expect, it } from 'vitest';
import { TRAIN } from '../../src/core/config';
import { trainingParams, TRAINING_KINDS } from '../../src/game/train/progress';

describe('training progression with stars', () => {
  it('speed x (1 + 0.08 x stars), count = base + stars', () => {
    expect(TRAIN.speedPerStar).toBe(0.08);
    expect(trainingParams('jumps', 0)).toEqual({ speedMul: 1, count: 8 });
    const j5 = trainingParams('jumps', 5);
    expect(j5.speedMul).toBeCloseTo(1.4, 10);
    expect(j5.count).toBe(13);
    expect(trainingParams('slalom', 0).count).toBe(10);
    expect(trainingParams('slalom', 3).count).toBe(13);
    expect(trainingParams('cross', 0).count).toBe(8);
    expect(trainingParams('cross', 2).speedMul).toBeCloseTo(1.16, 10);
    expect(trainingParams('treats', 0).count).toBe(TRAIN.base.treats);
    expect(trainingParams('treats', 4).count).toBe(TRAIN.base.treats + 4);
    expect(TRAIN.treatsMs).toBe(30_000);
  });

  it('stars are clamped to 0..5', () => {
    expect(trainingParams('jumps', -2)).toEqual(trainingParams('jumps', 0));
    expect(trainingParams('jumps', 9)).toEqual(trainingParams('jumps', 5));
  });

  it('lists the four kinds in panel order', () => {
    expect(TRAINING_KINDS).toEqual(['jumps', 'slalom', 'cross', 'treats']);
  });
});
