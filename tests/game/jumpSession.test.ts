// @vitest-environment happy-dom
import { describe, expect, it, vi } from 'vitest';
import { GameController } from '../../src/game/controller';
import { JumpSession, TapArm, type JumpHost } from '../../src/game/jump/session';

const store = () => ({ getItem: () => null, setItem: () => {} });

/** Host like JumpScene's: pauses the controller, tracks the farm scene and the #ui layer. */
function host(c: GameController) {
  const h = { farmAsleep: false, uiHidden: false, log: [] as string[] };
  const api: JumpHost = {
    pauseFarm: (p) => { c.paused = p; h.farmAsleep = p; h.log.push(p ? 'pause' : 'resume'); },
    setFarmUiHidden: (v) => { h.uiHidden = v; h.log.push(v ? 'hide' : 'show'); },
  };
  return { h, api };
}

describe('JumpSession (exit contract)', () => {
  it('open pauses the farm; finish calls onFinish only on shutdown, after the farm is back', () => {
    const c = new GameController(store(), { speed: 1, seed: 1, debug: false });
    const { h, api } = host(c);
    const seen: unknown[] = [];
    const s = new JumpSession(api, {
      onFinish: (n, max) => seen.push({ n, max, paused: c.paused, asleep: h.farmAsleep, hidden: h.uiHidden }),
      onCancel: () => seen.push('cancel'),
    });
    s.open();
    expect(c.paused).toBe(true);
    expect(h.uiHidden).toBe(true);
    expect(s.end('finish', 7, 8)).toBe(true);
    expect(s.closing).toBe(true);
    expect(seen).toEqual([]); // not before the scene has shut down
    s.shutdown();
    expect(seen).toEqual([{ n: 7, max: 8, paused: false, asleep: false, hidden: false }]);
    s.shutdown(); // idempotent
    expect(seen).toHaveLength(1);
  });

  it('first end() wins; cancel and an external stop (no end) both call onCancel once', () => {
    const c = new GameController(store(), { speed: 1, seed: 1, debug: false });
    const a = { onFinish: vi.fn(), onCancel: vi.fn() };
    const s1 = new JumpSession(host(c).api, a);
    s1.open();
    s1.end('cancel');
    expect(s1.end('finish', 8)).toBe(false);
    s1.shutdown();
    expect(a.onCancel).toHaveBeenCalledTimes(1);
    expect(a.onFinish).not.toHaveBeenCalled();

    const b = { onFinish: vi.fn(), onCancel: vi.fn() };
    const s2 = new JumpSession(host(c).api, b);
    s2.open();
    s2.shutdown(); // stopped from outside (or an error in create)
    expect(b.onCancel).toHaveBeenCalledTimes(1);
    expect(c.paused).toBe(false);
  });

  it('a relaunch from inside onFinish works: the new session pauses the farm again', () => {
    const c = new GameController(store(), { speed: 1, seed: 1, debug: false });
    const { h, api } = host(c);
    let second: JumpSession | null = null;
    const s = new JumpSession(api, {
      onFinish: () => { second = new JumpSession(api, { onFinish: () => {}, onCancel: () => {} }); second.open(); },
      onCancel: () => {},
    });
    s.open();
    s.end('finish', 3);
    s.shutdown();
    expect(second).not.toBeNull();
    expect(c.paused).toBe(true);
    expect(h.log).toEqual(['pause', 'hide', 'resume', 'show', 'pause', 'hide']);
    const t0 = c.state.timeMs;
    c.step(1000);
    expect(c.state.timeMs).toBe(t0);
  });
});

describe('TapArm', () => {
  it('fires only when the pointer went down on the button', () => {
    const t = new TapArm();
    expect(t.up(0)).toBe(false); // down elsewhere, up on the button
    t.down(0);
    expect(t.up(10)).toBe(true);
    t.down(20);
    t.disarm(); // left the button
    expect(t.up(30)).toBe(false);
  });

  it('a lock ignores taps until it expires, including a press already down', () => {
    const t = new TapArm();
    t.down(0);
    t.lockFor(100, 700);
    expect(t.up(150)).toBe(false);
    t.down(500);
    expect(t.up(900)).toBe(false); // went down while locked
    expect(t.enabled(799)).toBe(false);
    expect(t.enabled(800)).toBe(true);
    t.down(800);
    expect(t.up(820)).toBe(true);
  });
});
