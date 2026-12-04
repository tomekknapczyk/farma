// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
vi.mock('phaser', () => ({ default: { Scene: class {} } }));
import type { GameController } from '../../src/game/controller';
import { closeModal, setUiRoot } from '../../src/ui/dom';
import { HOLD_MS, mountParentMenu } from '../../src/ui/parentMenu';

describe('parent menu in read-only mode', () => {
  afterEach(() => { vi.useRealTimers(); closeModal(); document.body.replaceChildren(); });

  it('"Wczytaj kopię" does not import and asks to update the game', () => {
    vi.useFakeTimers();
    setUiRoot(document.body);
    const importSave = vi.fn(async () => true);
    const c = { readOnly: true, importSave } as unknown as GameController;
    const target = document.createElement('div');
    document.body.append(target);
    mountParentMenu(c, target, false);
    target.dispatchEvent(new Event('pointerdown'));
    vi.advanceTimersByTime(HOLD_MS);
    const load = [...document.querySelectorAll('.modal .btn')].find((b) => b.textContent === 'Wczytaj kopię') as HTMLButtonElement;
    const picker = document.querySelector('.modal input[type=file]') as HTMLInputElement;
    const pick = vi.spyOn(picker, 'click');
    load.click();
    expect(pick).not.toHaveBeenCalled();
    expect(importSave).not.toHaveBeenCalled();
    expect(document.querySelector('.toast')?.textContent).toBe('Zaktualizuj grę');
    expect(document.querySelector('.toast.good')).toBeNull();
  });
});
