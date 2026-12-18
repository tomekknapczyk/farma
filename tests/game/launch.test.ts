import { describe, expect, it, vi } from 'vitest';
import { CROSS_SCENE, JUMP_SCENE, SLALOM_SCENE, TREATS_SCENE, launchTraining, type TrainingData } from '../../src/game/launch';
import type Phaser from 'phaser';

function fake(active: string[] = []) {
  const launch = vi.fn();
  const from = { scene: { isActive: (k: string) => active.includes(k), launch } } as unknown as Phaser.Scene;
  return { from, launch };
}
const data = (kind: TrainingData['kind']): TrainingData => ({ kind, horseId: 'h1', onFinish: () => {}, onCancel: () => {} });

describe('launchTraining', () => {
  it('jumps open the jump scene in training mode (without the kind field)', () => {
    const t = fake();
    launchTraining(t.from, data('jumps'));
    expect(t.launch).toHaveBeenCalledTimes(1);
    const [key, payload] = t.launch.mock.calls[0];
    expect(key).toBe(JUMP_SCENE);
    expect(payload).toMatchObject({ mode: 'training', horseId: 'h1' });
    expect(payload).not.toHaveProperty('kind');
  });

  it.each([['slalom', SLALOM_SCENE], ['cross', CROSS_SCENE], ['treats', TREATS_SCENE]] as const)('%s opens its own scene', (kind, scene) => {
    const t = fake();
    const d = data(kind);
    launchTraining(t.from, d);
    expect(t.launch).toHaveBeenCalledWith(scene, d);
  });

  it.each(['jumps', 'slalom', 'cross', 'treats'] as const)('%s is refused while a mini-game is active', (kind) => {
    const t = fake([CROSS_SCENE]);
    launchTraining(t.from, data(kind));
    expect(t.launch).not.toHaveBeenCalled();
  });
});
