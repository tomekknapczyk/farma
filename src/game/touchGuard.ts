/**
 * Stuck-touch guard (Phaser-free, unit-tested).
 *
 * Phaser keeps a touch pointer "down" until it sees that finger's touchend on the canvas or window.
 * When a finger presses a DOM button that is removed or re-rendered before the finger lifts (a quick
 * second tap while a panel refreshes), the browser sends that touchend to the detached node, so it
 * never bubbles to window. The pointer then stays active forever: the next touch on the map counts
 * as a second finger (pinch), so panning and drag-harvesting stop working.
 *
 * At every touchstart (window, capture phase, before Phaser) the browser lists every finger really on
 * the screen in `TouchEvent.touches`; any active Phaser touch pointer not in that list is stale.
 */
export interface TouchPointerLike {
  readonly id: number; // Phaser pointer id; 0 = the mouse pointer (always active, never touched here)
  active: boolean;
  wasTouch: boolean;
  identifier: number; // browser Touch.identifier of the finger this pointer tracks
  reset(): void;
}

/** Resets stale touch pointers; returns the Phaser ids it released. */
export function releaseStaleTouches(pointers: readonly TouchPointerLike[], liveIds: ReadonlySet<number>): number[] {
  const released: number[] = [];
  for (const p of pointers) {
    if (p.id === 0 || !p.active || !p.wasTouch || liveIds.has(p.identifier)) continue;
    p.reset();
    released.push(p.id);
  }
  return released;
}
