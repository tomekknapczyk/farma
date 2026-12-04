import { describe, expect, it } from 'vitest';
import { T } from '../../src/ui/copy';
import { unlocksAt } from '../../src/core/economy';
import { unlockIcon } from '../../src/ui/icons';
import { SPRITES } from '../../src/art/registry';

describe('copy', () => {
  it('maps reasons to Polish messages, locked with the required level', () => {
    expect(T.reason('no-money')).toBe('Za mało monet');
    expect(T.reason('locked', 3)).toBe('Od poziomu 3');
    expect(T.reason('not-ready')).toBe('Jeszcze rośnie');
    expect(T.reason('invalid')).toBe('Nie da się');
  });

  it('names every unlock key', () => {
    for (let l = 1; l <= 15; l++) for (const k of unlocksAt(l)) expect(T.unlockName(k), k).not.toBe('');
  });

  it('has a real icon for every unlock key (levels 1-15)', () => {
    for (let l = 1; l <= 15; l++) for (const k of unlocksAt(l)) expect(SPRITES[unlockIcon(k)], k).toBeDefined();
    expect(T.unlockName('harvester')).toBe('Kombajn');
    expect(T.unlockName('orders')).toBe('Zamówienia');
    expect(unlockIcon('harvester')).toBe('harvester');
    expect(unlockIcon('orders')).toBe('icon-orders');
  });
});
