import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createMusic, loadMusicPref, MASTER_GAIN, saveMusicPref, THEMES } from '../../src/audio/music';
import { memoryStore } from '../../src/game/storage';
import { fakeAudio } from './fakeAudio';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('themes', () => {
  it('one tune in four variants: same melody, different key/tempo/timbre, whole bars', () => {
    const seasons = ['spring', 'summer', 'autumn', 'winter'] as const;
    for (const s of seasons) {
      const t = THEMES[s];
      expect(t.melody).toEqual(THEMES.spring.melody);
      expect(t.bass).toHaveLength(t.melody.length);
      expect(t.melody.length % 8).toBe(0);
      const bars = t.melody.length / 8;
      expect(bars).toBeGreaterThanOrEqual(8);
      expect(bars).toBeLessThanOrEqual(16);
      const loopS = (t.melody.length * 30) / t.bpm; // eighth notes
      expect(loopS).toBeGreaterThanOrEqual(30);
      expect(loopS).toBeLessThanOrEqual(60);
    }
    expect(new Set(seasons.map((s) => THEMES[s].key)).size).toBeGreaterThan(1);
    expect(THEMES.summer.bpm).toBeGreaterThan(THEMES.spring.bpm);
    expect(THEMES.autumn.bpm).toBeLessThan(THEMES.spring.bpm);
    expect(THEMES.winter.wave).not.toBe(THEMES.spring.wave);
  });
});

describe('music scheduler', () => {
  it('does nothing before unlock (no AudioContext is created without a gesture)', () => {
    const a = fakeAudio();
    const m = createMusic(a.factory);
    vi.advanceTimersByTime(1000);
    expect(a.counts.created).toBe(0);
    expect(m.isEnabled()).toBe(true);
  });

  it('after unlock schedules notes within 1 s, ahead of the clock, through a 0.15 master gain with soft envelopes', () => {
    const a = fakeAudio();
    const m = createMusic(a.factory);
    m.unlock();
    expect(a.counts.created).toBe(1);
    expect(a.counts.resume).toBeGreaterThan(0);
    vi.advanceTimersByTime(1000);
    expect(a.oscs.length).toBeGreaterThan(0);
    for (const o of a.oscs) {
      expect(o.startAt).toBeGreaterThanOrEqual(0);
      expect(o.startAt).toBeLessThanOrEqual(1.2); // lookahead stays short
      expect(o.stopAt).toBeGreaterThan(o.startAt);
    }
    expect(a.gains[0].gain.value).toBeCloseTo(MASTER_GAIN);
    expect(MASTER_GAIN).toBe(0.15);
    // every note envelope starts from silence and ends at silence (no clicks)
    for (const g of a.gains.slice(1)) {
      expect(g.gain.events[0]).toMatchObject({ kind: 'set', value: 0 });
      expect(g.gain.events[g.gain.events.length - 1].value).toBe(0);
    }
    m.unlock(); // idempotent
    expect(a.counts.created).toBe(1);
  });

  it('setEnabled(false) stops scheduling and mutes the master gain; true starts again', () => {
    const a = fakeAudio();
    const m = createMusic(a.factory);
    m.unlock();
    vi.advanceTimersByTime(500);
    m.setEnabled(false);
    expect(m.isEnabled()).toBe(false);
    expect(a.gains[0].gain.value).toBe(0);
    const n = a.oscs.length;
    vi.advanceTimersByTime(3000);
    expect(a.oscs.length).toBe(n);
    expect(a.counts.suspend).toBeGreaterThan(0);
    m.setEnabled(true);
    expect(a.gains[0].gain.value).toBeCloseTo(MASTER_GAIN);
    vi.advanceTimersByTime(1000);
    expect(a.oscs.length).toBeGreaterThan(n);
  });

  it('when disabled before unlock, unlock creates the context but plays nothing', () => {
    const a = fakeAudio();
    const m = createMusic(a.factory);
    m.setEnabled(false);
    m.unlock();
    vi.advanceTimersByTime(2000);
    expect(a.oscs).toHaveLength(0);
  });

  it('setSeason switches the theme at the next bar boundary', () => {
    const a = fakeAudio();
    const m = createMusic(a.factory);
    m.setSeason('spring');
    m.unlock();
    vi.advanceTimersByTime(700);
    m.setSeason('winter');
    vi.advanceTimersByTime(6000);
    const bar = (8 * 30) / THEMES.spring.bpm; // spring bar length in seconds
    const melodyWaves = new Set([THEMES.spring.wave, THEMES.winter.wave]);
    const melody = a.oscs.filter((o) => melodyWaves.has(o.type));
    const before = melody.filter((o) => o.startAt < bar - 1e-6);
    const after = melody.filter((o) => o.startAt >= bar - 1e-6);
    expect(before.length).toBeGreaterThan(0);
    expect(after.length).toBeGreaterThan(0);
    expect(before.every((o) => o.type === THEMES.spring.wave)).toBe(true);
    expect(after.some((o) => o.type === THEMES.winter.wave)).toBe(true);
    expect(after.some((o) => o.type === THEMES.spring.wave)).toBe(false);
  });

  it('pause suspends and stops scheduling; resume continues only when enabled', () => {
    const a = fakeAudio();
    const m = createMusic(a.factory);
    m.resume(); // before unlock: nothing to resume, no context made
    expect(a.counts.created).toBe(0);
    m.unlock();
    vi.advanceTimersByTime(500);
    m.pause();
    expect(a.counts.suspend).toBe(1);
    const n = a.oscs.length;
    vi.advanceTimersByTime(2000);
    expect(a.oscs.length).toBe(n);
    const r = a.counts.resume;
    m.resume();
    expect(a.counts.resume).toBe(r + 1);
    vi.advanceTimersByTime(1000);
    expect(a.oscs.length).toBeGreaterThan(n);
    m.setEnabled(false);
    m.pause();
    const r2 = a.counts.resume;
    m.resume();
    expect(a.counts.resume).toBe(r2);
  });

  it('disconnects each note (oscillator and its gain) when it ends, so live nodes stay bounded', () => {
    const a = fakeAudio();
    const m = createMusic(a.factory);
    m.unlock();
    const live = () => a.oscs.filter((o) => o.connected).length + a.gains.slice(1).filter((g) => g.connected).length;
    let peak = 0;
    for (let i = 0; i < 120; i++) { // 60 s: more than one full loop (16 bars)
      vi.advanceTimersByTime(500);
      a.endFinished();
      peak = Math.max(peak, live());
    }
    expect(a.oscs.length).toBeGreaterThan(150);
    const now = a.ctx.currentTime;
    for (const o of a.oscs.filter((x) => x.stopAt <= now)) expect(o.connected).toBe(false);
    for (const g of a.gains.slice(1)) {
      const o = a.oscs[a.gains.indexOf(g) - 1];
      if (o && o.stopAt <= now) expect(g.connected).toBe(false);
    }
    expect(peak).toBeLessThan(40); // only the notes still sounding (bells ring up to 2 s)
    expect(a.gains[0].connected).toBe(true); // the master stays
  });

  it('after a long gap without ticks it skips ahead instead of playing a burst of past notes', () => {
    const a = fakeAudio();
    const m = createMusic(a.factory);
    m.unlock();
    vi.advanceTimersByTime(500);
    const n = a.oscs.length;
    vi.setSystemTime(Date.now() + 5000); // the clock runs on, the throttled timer does not fire
    const now = a.ctx.currentTime;
    vi.advanceTimersByTime(25); // one tick
    const fresh = a.oscs.slice(n);
    expect(fresh.length).toBeGreaterThan(0);
    for (const o of fresh) {
      expect(o.startAt).toBeGreaterThanOrEqual(now);
      expect(o.startAt).toBeLessThan(now + 0.2 + 0.03);
    }
    // one lookahead window holds at most one eighth-note step: melody (+bell partial), bass, harmony
    const starts = new Set(fresh.map((o) => o.startAt.toFixed(4)));
    expect(starts.size).toBe(1);
    expect(fresh.length).toBeLessThanOrEqual(4);
  });

  it('survives a browser without Web Audio', () => {
    const m = createMusic(() => { throw new Error('no audio'); });
    expect(() => { m.unlock(); m.setEnabled(false); m.setEnabled(true); m.pause(); m.resume(); m.setSeason('autumn'); }).not.toThrow();
  });
});

describe('music preference', () => {
  it('defaults to on, reads off, ignores storage errors', () => {
    const s = memoryStore();
    expect(loadMusicPref(s)).toBe(true);
    saveMusicPref(s, false);
    expect(s.getItem('farma.music')).toBe('off');
    expect(loadMusicPref(s)).toBe(false);
    saveMusicPref(s, true);
    expect(s.getItem('farma.music')).toBe('on');
    expect(loadMusicPref(s)).toBe(true);
    const broken = { getItem: () => { throw new Error('x'); }, setItem: () => { throw new Error('x'); } };
    expect(loadMusicPref(broken)).toBe(true);
    expect(() => saveMusicPref(broken, false)).not.toThrow();
  });
});
