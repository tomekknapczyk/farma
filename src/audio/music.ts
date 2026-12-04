/**
 * Calm background chiptune, generated with Web Audio (no files, works offline). Spec v2 section 3.
 * One 16-bar tune in C major written once; each season plays it in its own key, tempo and timbre.
 * A lookahead scheduler queues notes ~100 ms ahead on AudioContext.currentTime.
 * Pure UI/audio: never touches the game save; the on/off choice lives in localStorage['farma.music'].
 */
import type { Season } from '../core/types';

export interface Music {
  setEnabled(on: boolean): void;
  isEnabled(): boolean;
  setSeason(season: Season): void;
  /** Call from a user gesture (Safari): creates the AudioContext on first call and starts if enabled. */
  unlock(): void;
  /** Tab hidden: stop scheduling and suspend the context. */
  pause(): void;
  /** Tab visible again: continue, but only if music is enabled. */
  resume(): void;
}

/**
 * Notes are semitones above `key`, one entry per eighth note, 8 per bar.
 * 0 = rest, HOLD (-1) = keep the previous note sounding.
 */
export interface Theme {
  bpm: number;
  /** MIDI number the semitones count from (the tune is written so that key + 24 is the melody tonic). */
  key: number;
  /** melody timbre */
  wave: OscillatorType;
  melody: number[];
  bass: number[];
  /** light second voice: soft chord tones on the off-beats */
  harmony: number[];
  /** fraction of its written length a melody note sounds (lower = bouncier) */
  legato: number;
  /** peak gain of one melody note before the master gain (square waves get less) */
  level: number;
  /** music-box envelope: fast attack, long ring-out, a quiet upper partial */
  bell?: boolean;
}

export const MASTER_GAIN = 0.15;
export const MUSIC_KEY = 'farma.music';
export const HOLD = -1;
const STEPS_PER_BAR = 8;
const LOOKAHEAD_S = 0.1;
const TICK_MS = 25;
const START_DELAY_S = 0.06;
const FADE_S = 0.12;

/** "C4 - E4 . | ..." -> semitones above C2 ('-' hold, '.' rest); every bar must have 8 entries. */
function seq(src: string): number[] {
  const out: number[] = [];
  for (const bar of src.split('|')) {
    const tokens = bar.trim().split(/\s+/);
    if (tokens.length !== STEPS_PER_BAR) throw new Error(`bar needs ${STEPS_PER_BAR} steps: "${bar.trim()}"`);
    for (const t of tokens) {
      if (t === '-') { out.push(HOLD); continue; }
      if (t === '.') { out.push(0); continue; }
      const m = /^([A-G])([#b]?)(\d)$/.exec(t);
      if (!m) throw new Error(`bad note ${t}`);
      const pc = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }[m[1] as 'C'] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
      out.push((Number(m[3]) - 2) * 12 + pc); // C2 = 0, so every written note is > 0
    }
  }
  return out;
}

// The tune ("Na farmie"): A A' B A'', a lullaby-like line moving mostly by step, ending each half on the tonic.
// Chords: C F/C C G | C F G C | Am Dm C G | F C G7 C
const MELODY = seq(`
  C4 - E4 - G4 - E4 - | F4 - A4 - G4 - - - | E4 - G4 - C5 - B4 A4 | G4 - - - - - . . |
  C4 - E4 - G4 - E4 - | F4 - A4 - C5 - A4 - | G4 - F4 - E4 - D4 - | C4 - - - - - . . |
  A4 - A4 - G4 - E4 - | F4 - F4 - E4 - D4 - | E4 - G4 - A4 - G4 - | D4 - - - - - . . |
  C5 - A4 - F4 - A4 - | G4 - E4 - C4 - E4 - | D4 - G4 - F4 - D4 - | C4 - - - - - . .`);
// root on beat 1, fifth on beat 3; the last G leads back into bar 1 so the loop has no seam
const BASS = seq(`
  C3 - - - G2 - - - | F2 - - - C3 - - - | C3 - - - G2 - - - | G2 - - - D3 - - - |
  C3 - - - G2 - - - | F2 - - - C3 - - - | G2 - - - B2 - - - | C3 - - - G2 - - - |
  A2 - - - E3 - - - | D3 - - - A2 - - - | C3 - - - G2 - - - | G2 - - - D3 - - - |
  F2 - - - C3 - - - | C3 - - - G2 - - - | G2 - - - B2 - - - | C3 - - - G2 - - -`);
// third on beat 2, fifth on beat 4
const HARMONY = seq(`
  . . E3 . . . G3 . | . . A3 . . . G3 . | . . E3 . . . G3 . | . . B3 . . . D4 . |
  . . E3 . . . G3 . | . . A3 . . . C4 . | . . B3 . . . D4 . | . . E3 . . . G3 . |
  . . C4 . . . E4 . | . . F3 . . . A3 . | . . E3 . . . G3 . | . . B3 . . . D4 . |
  . . A3 . . . C4 . | . . E3 . . . G3 . | . . B3 . . . D4 . | . . E3 . . . G3 .`);

const tune = { melody: MELODY, bass: BASS, harmony: HARMONY };
export const THEMES: Record<Season, Theme> = {
  // bright: C major, soft square lead (low level, through the low-pass)
  spring: { ...tune, bpm: 92, key: 36, wave: 'square', legato: 0.85, level: 0.2 },
  // livelier: D major, a little faster and bouncier
  summer: { ...tune, bpm: 104, key: 38, wave: 'square', legato: 0.6, level: 0.2 },
  // mellow: B-flat major, lower, slower, round triangle lead held long
  autumn: { ...tune, bpm: 80, key: 34, wave: 'triangle', legato: 0.95, level: 0.42 },
  // delicate: F major, higher, slow music-box bells
  winter: { ...tune, bpm: 76, key: 41, wave: 'sine', legato: 1, level: 0.36, bell: true },
};

const midiHz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** Steps a note at `i` lasts: itself plus the HOLDs after it. */
function noteSteps(notes: number[], i: number): number {
  let n = 1;
  while (i + n < notes.length && notes[i + n] === HOLD) n++;
  return n;
}

type Ctor = new () => AudioContext;
function defaultContext(): AudioContext {
  const w = window as unknown as { AudioContext?: Ctor; webkitAudioContext?: Ctor };
  const C = w.AudioContext ?? w.webkitAudioContext;
  if (!C) throw new Error('no Web Audio');
  return new C();
}

export function createMusic(ctxFactory: () => AudioContext = defaultContext): Music {
  let ctx: AudioContext | null = null;
  let failed = false;
  let master: GainNode | null = null;
  let enabled = true;
  let paused = false;
  let timer: ReturnType<typeof setInterval> | null = null;
  let theme = THEMES.spring;
  let pending: Theme | null = null;
  let step = 0;
  let nextTime = 0;

  const stepS = () => 30 / theme.bpm; // an eighth note

  /** One enveloped oscillator: always starts and ends at gain 0, so nothing clicks. */
  function tone(hz: number, wave: OscillatorType, t: number, dur: number, peak: number, bell = false): void {
    if (!ctx || !master) return;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = wave;
    osc.frequency.value = hz;
    osc.connect(g);
    g.connect(master);
    const p = g.gain;
    p.setValueAtTime(0, t);
    let end: number;
    if (bell) {
      const ring = Math.min(2, Math.max(0.9, dur * 1.5));
      p.linearRampToValueAtTime(peak, t + 0.005);
      p.exponentialRampToValueAtTime(peak * 0.002, t + ring);
      end = t + ring + 0.03;
      p.linearRampToValueAtTime(0, end);
    } else {
      const d = Math.max(0.1, dur);
      p.linearRampToValueAtTime(peak, t + 0.015);
      p.linearRampToValueAtTime(peak * 0.7, t + Math.max(0.05, d * 0.5));
      end = t + d;
      p.linearRampToValueAtTime(0, end);
    }
    // free the per-note nodes explicitly: Safari's GC of finished Web Audio nodes is unreliable in long sessions
    osc.onended = () => { osc.disconnect(); g.disconnect(); };
    osc.start(t);
    osc.stop(end + 0.02);
  }

  function scheduleStep(i: number, t: number): void {
    const th = theme;
    const s = stepS();
    const m = th.melody[i];
    if (m > 0) {
      const dur = noteSteps(th.melody, i) * s * th.legato;
      const hz = midiHz(th.key + m);
      tone(hz, th.wave, t, dur, th.level, th.bell);
      if (th.bell) tone(hz * 3, 'sine', t, dur * 0.4, th.level * 0.18, true);
    }
    const b = th.bass[i];
    if (b > 0) tone(midiHz(th.key + b), 'triangle', t, noteSteps(th.bass, i) * s * 0.92, 0.5);
    const h = th.harmony[i];
    if (h > 0) tone(midiHz(th.key + h), 'triangle', t, s * 0.8, th.bell ? 0.1 : 0.14);
  }

  function tick(): void {
    if (!ctx) return;
    const now = ctx.currentTime;
    if (nextTime < now - 0.2) nextTime = now + START_DELAY_S; // timer was throttled: skip ahead, no burst
    while (nextTime < now + LOOKAHEAD_S) {
      if (step % STEPS_PER_BAR === 0 && pending) { theme = pending; pending = null; } // bar boundary
      scheduleStep(step, nextTime);
      nextTime += stepS();
      step = (step + 1) % theme.melody.length;
    }
  }

  function startTimer(): void {
    if (timer !== null) return;
    timer = setInterval(tick, TICK_MS);
    tick();
  }
  function stopTimer(): void {
    if (timer !== null) clearInterval(timer);
    timer = null;
  }

  function fadeTo(v: number): void {
    if (!ctx || !master) return;
    const now = ctx.currentTime;
    const p = master.gain;
    p.cancelScheduledValues(now);
    p.setValueAtTime(p.value, now);
    p.linearRampToValueAtTime(v, now + FADE_S);
  }

  /** Begin the tune from bar 1 with a short fade-in. */
  function play(): void {
    if (!ctx) return;
    void ctx.resume().catch(() => {});
    fadeTo(MASTER_GAIN);
    step = 0;
    nextTime = ctx.currentTime + START_DELAY_S;
    startTimer();
  }

  return {
    isEnabled: () => enabled,

    setEnabled(on) {
      if (on === enabled) return;
      enabled = on;
      if (!ctx || paused) return;
      if (on) {
        play();
      } else {
        stopTimer();
        fadeTo(0);
        // suspend after the fade so it does not cut a sounding note
        setTimeout(() => { if (!enabled && ctx) void ctx.suspend().catch(() => {}); }, FADE_S * 1000 + 80);
      }
    },

    setSeason(season) {
      const t = THEMES[season];
      if (timer === null) { theme = t; pending = null; } else pending = t === theme ? null : t;
    },

    unlock() {
      if (failed) return;
      if (!ctx) {
        try {
          ctx = ctxFactory();
          const lowpass = ctx.createBiquadFilter(); // takes the edge off the square lead
          lowpass.type = 'lowpass';
          lowpass.frequency.value = 2600;
          master = ctx.createGain();
          master.gain.value = 0;
          master.connect(lowpass);
          lowpass.connect(ctx.destination);
        } catch {
          failed = true;
          ctx = null;
          master = null;
          return;
        }
        if (enabled && !paused) play();
        return;
      }
      // iOS may leave the context 'suspended'/'interrupted' (e.g. after a call); a gesture can revive it
      if (enabled && !paused && ctx.state !== 'running') void ctx.resume().catch(() => {});
    },

    pause() {
      paused = true;
      stopTimer();
      if (ctx) void ctx.suspend().catch(() => {});
    },

    resume() {
      paused = false;
      if (!ctx || !enabled) return;
      void ctx.resume().catch(() => {});
      fadeTo(MASTER_GAIN); // music may have been switched on while hidden (gain still faded out)
      if (nextTime < ctx.currentTime) nextTime = ctx.currentTime + START_DELAY_S;
      startTimer();
    },
  };
}

type Getter = Pick<Storage, 'getItem'>;
type Setter = Pick<Storage, 'setItem'>;

/** Default on; anything but 'off' (or a storage error) means on. */
export function loadMusicPref(store: Getter): boolean {
  try {
    return store.getItem(MUSIC_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveMusicPref(store: Setter, on: boolean): void {
  try {
    store.setItem(MUSIC_KEY, on ? 'on' : 'off');
  } catch { /* private mode etc.: the choice just is not remembered */ }
}
