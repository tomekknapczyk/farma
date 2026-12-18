/**
 * Phaser-free lifecycle pieces of the mini-games (JumpScene and the v3c trainings, via ../sceneKit), kept here so
 * they can be unit-tested.
 */

export type JumpOutcome = 'finish' | 'cancel';

/** What the scene does to the farm around the mini-game. */
export interface JumpHost {
  /** true: farm time and the farm scene stand still; false: back to normal. */
  pauseFarm(paused: boolean): void;
  setFarmUiHidden(hidden: boolean): void;
}

/**
 * Exit contract: the outcome is recorded by end(); the caller then stops the scene, and only on the
 * scene's SHUTDOWN does shutdown() restore the farm and call exactly one callback (finish → onFinish,
 * anything else, including an external stop or an error → onCancel). So a callback always sees a
 * running farm and may launch a new run straight away.
 */
export class JumpSession {
  private outcome: JumpOutcome | null = null;
  private score = 0;
  private max = 0;
  private settled = false;

  constructor(
    private host: JumpHost,
    private cb: { onFinish(score: number, max: number): void; onCancel(): void },
  ) {}

  open(): void {
    this.host.pauseFarm(true);
    this.host.setFarmUiHidden(true);
  }

  get closing(): boolean {
    return this.outcome !== null || this.settled;
  }

  /** Records how the run ended and its result, score out of max (first call wins). False if it was already ending. */
  end(how: JumpOutcome, score = 0, max = 0): boolean {
    if (this.closing) return false;
    this.outcome = how;
    this.score = score;
    this.max = max;
    return true;
  }

  /** Scene SHUTDOWN: farm back first, then one callback. Idempotent. */
  shutdown(): void {
    if (this.settled) return;
    this.settled = true;
    this.host.pauseFarm(false);
    this.host.setFarmUiHidden(false);
    if (this.outcome === 'finish') this.cb.onFinish(this.score, this.max);
    else this.cb.onCancel();
  }
}

/**
 * Tap arming for a button: it fires on pointer-up only if the pointer went down on it (so a tap that
 * started elsewhere, e.g. a jump tap, never triggers it) and not before `enableAt` (ms).
 */
export class TapArm {
  private armed = false;
  private enableAt = 0;

  /** Ignore the button until nowMs + ms (the press that is already down is dropped too). */
  lockFor(nowMs: number, ms: number): void {
    this.enableAt = nowMs + ms;
    this.armed = false;
  }

  enabled(nowMs: number): boolean {
    return nowMs >= this.enableAt;
  }

  down(nowMs: number): void {
    this.armed = this.enabled(nowMs);
  }

  /** The pointer left the button or went up elsewhere. */
  disarm(): void {
    this.armed = false;
  }

  /** Pointer-up on the button: true = fire. */
  up(nowMs: number): boolean {
    const fire = this.armed && this.enabled(nowMs);
    this.armed = false;
    return fire;
  }
}
