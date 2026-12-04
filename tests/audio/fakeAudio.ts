/** A tiny stand-in for AudioContext: nodes are plain objects that record what was scheduled on them. */
export interface FakeParam {
  value: number;
  events: { kind: string; value: number; time: number }[];
  setValueAtTime(v: number, t: number): FakeParam;
  linearRampToValueAtTime(v: number, t: number): FakeParam;
  exponentialRampToValueAtTime(v: number, t: number): FakeParam;
  setTargetAtTime(v: number, t: number, tau: number): FakeParam;
  cancelScheduledValues(t: number): FakeParam;
}
export interface FakeNode { connected: boolean; connect(n: unknown): unknown; disconnect(): void }
export interface FakeOsc extends FakeNode {
  type: OscillatorType; frequency: FakeParam; startAt: number; stopAt: number;
  onended: (() => void) | null; start(t: number): void; stop(t: number): void;
}
export interface FakeGain extends FakeNode { gain: FakeParam }

function node<T extends object>(extra: T): T & FakeNode {
  const n = extra as T & FakeNode;
  n.connected = false;
  n.connect = (to: unknown) => { n.connected = true; return to; };
  n.disconnect = () => { n.connected = false; };
  return n;
}

function param(value = 0): FakeParam {
  const p: FakeParam = {
    value,
    events: [],
    setValueAtTime(v, t) { p.events.push({ kind: 'set', value: v, time: t }); p.value = v; return p; },
    linearRampToValueAtTime(v, t) { p.events.push({ kind: 'lin', value: v, time: t }); p.value = v; return p; },
    exponentialRampToValueAtTime(v, t) { p.events.push({ kind: 'exp', value: v, time: t }); p.value = v; return p; },
    setTargetAtTime(v, t) { p.events.push({ kind: 'target', value: v, time: t }); p.value = v; return p; },
    cancelScheduledValues(t) { p.events.push({ kind: 'cancel', value: NaN, time: t }); return p; },
  };
  return p;
}

/** `currentTime` follows Date.now(), so vi.useFakeTimers() drives both the scheduler and the audio clock. */
export function fakeAudio() {
  const t0 = Date.now();
  const oscs: FakeOsc[] = [];
  const gains: FakeGain[] = [];
  const counts = { suspend: 0, resume: 0, created: 0 };
  const ctx = {
    state: 'suspended' as AudioContextState,
    destination: { connect() {} },
    get currentTime() { return (Date.now() - t0) / 1000; },
    createOscillator() {
      const o: FakeOsc = node<Omit<FakeOsc, keyof FakeNode>>({
        type: 'sine' as OscillatorType, frequency: param(440), startAt: -1, stopAt: -1, onended: null as (() => void) | null,
        start(t: number) { o.startAt = t; }, stop(t: number) { o.stopAt = t; },
      });
      oscs.push(o);
      return o;
    },
    createGain() {
      const g: FakeGain = node<Omit<FakeGain, keyof FakeNode>>({ gain: param(1) });
      gains.push(g);
      return g;
    },
    createBiquadFilter() {
      return { type: 'lowpass', frequency: param(350), Q: param(1), connect: (n: unknown) => n };
    },
    suspend() { counts.suspend++; ctx.state = 'suspended'; return Promise.resolve(); },
    resume() { counts.resume++; ctx.state = 'running'; return Promise.resolve(); },
  };
  /** What the real context does when a stopped oscillator finishes: fire onended once. */
  const endFinished = () => {
    for (const o of oscs) {
      if (o.stopAt >= 0 && o.stopAt <= ctx.currentTime && o.onended) { const f = o.onended; o.onended = null; f(); }
    }
  };
  const factory = () => { counts.created++; return ctx as unknown as AudioContext; };
  return { ctx, factory, oscs, gains, counts, endFinished };
}
