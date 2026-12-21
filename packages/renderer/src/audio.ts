export type SoundName =
  | 'explosion'
  | 'bigExplosion'
  | 'launch'
  | 'bounce'
  | 'splash'
  | 'jump'
  | 'ouch'
  | 'shotgun'
  | 'whack'
  | 'teleport'
  | 'dig'
  | 'tick'
  | 'turn'
  | 'death'
  | 'select'
  | 'charge'
  | 'victory'
  | 'walk';

/**
 * Tiny WebAudio synthesiser: every effect is generated at runtime, so the
 * package ships no audio assets. Call {@link Sfx.unlock} from a user gesture.
 */
export class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private lastWalk = 0;
  muted = false;
  volume = 0.6;

  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noise.getChannelData(0);
    for (let i = 0; i < len; i += 1) data[i] = Math.random() * 2 - 1;
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.master) this.master.gain.value = v;
  }

  private tone(
    type: OscillatorType,
    f0: number,
    f1: number,
    dur: number,
    gain: number,
    delay = 0,
  ): void {
    const c = this.ctx;
    const m = this.master;
    if (!c || !m) return;
    const t = c.currentTime + delay;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(m);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  private burst(
    filter: BiquadFilterType,
    f0: number,
    f1: number,
    dur: number,
    gain: number,
    delay = 0,
  ): void {
    const c = this.ctx;
    const m = this.master;
    if (!c || !m || !this.noise) return;
    const t = c.currentTime + delay;
    const src = c.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = c.createBiquadFilter();
    f.type = filter;
    f.frequency.setValueAtTime(f0, t);
    f.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(m);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.02);
  }

  play(name: SoundName): void {
    if (this.muted || !this.ctx) return;
    switch (name) {
      case 'explosion':
        this.burst('lowpass', 1800, 80, 0.7, 0.9);
        this.tone('sine', 120, 35, 0.5, 0.8);
        return;
      case 'bigExplosion':
        this.burst('lowpass', 2400, 60, 1.2, 1);
        this.tone('sine', 90, 25, 0.9, 1);
        this.burst('bandpass', 600, 200, 0.6, 0.4, 0.08);
        return;
      case 'launch':
        this.burst('bandpass', 400, 2200, 0.35, 0.5);
        return;
      case 'bounce':
        this.tone('triangle', 420, 260, 0.08, 0.35);
        return;
      case 'splash':
        this.burst('highpass', 900, 3000, 0.5, 0.5);
        this.burst('lowpass', 600, 200, 0.4, 0.4, 0.05);
        return;
      case 'jump':
        this.tone('sine', 280, 620, 0.15, 0.3);
        return;
      case 'ouch':
        this.tone('square', 260, 140, 0.18, 0.15);
        return;
      case 'shotgun':
        this.burst('lowpass', 5000, 300, 0.3, 0.9);
        this.tone('square', 90, 40, 0.15, 0.3);
        return;
      case 'whack':
        this.tone('sine', 180, 50, 0.2, 0.9);
        this.burst('lowpass', 1200, 200, 0.12, 0.5);
        return;
      case 'teleport':
        this.tone('sine', 300, 1800, 0.35, 0.25);
        this.tone('sine', 450, 2700, 0.35, 0.15, 0.05);
        return;
      case 'dig':
        this.burst('bandpass', 300, 900, 0.6, 0.5);
        this.tone('sawtooth', 60, 90, 0.6, 0.1);
        return;
      case 'tick':
        this.tone('square', 1400, 1400, 0.04, 0.12);
        return;
      case 'turn':
        this.tone('triangle', 660, 660, 0.14, 0.3);
        this.tone('triangle', 990, 990, 0.22, 0.3, 0.12);
        return;
      case 'death':
        this.tone('square', 440, 110, 0.6, 0.18);
        return;
      case 'select':
        this.tone('square', 900, 1200, 0.05, 0.12);
        return;
      case 'charge':
        this.tone('sawtooth', 200, 400, 0.05, 0.05);
        return;
      case 'walk': {
        const now = this.ctx.currentTime;
        if (now - this.lastWalk < 0.11) return;
        this.lastWalk = now;
        this.burst('bandpass', 700, 500, 0.05, 0.12);
        return;
      }
      case 'victory':
        [523, 659, 784, 1046].forEach((f, i) => {
          this.tone('triangle', f, f, 0.25, 0.3, i * 0.14);
        });
        return;
    }
  }
}
