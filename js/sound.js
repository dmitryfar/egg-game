/** Tiny self-contained WebAudio synth — no assets. Lazily creates the
    AudioContext on first use (first call always follows a user click). */
export class Sound {
  constructor() {
    this.ctx = null;
  }

  _ensure() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  _tone(freq, startAt, dur, type = 'sine', gain = 0.15) {
    const ctx = this._ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + startAt;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.02);
  }

  _noise(startAt, dur, gain = 0.12) {
    const ctx = this._ensure();
    if (!ctx) return;
    const t0 = ctx.currentTime + startAt;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(g).connect(ctx.destination);
    src.start(t0);
  }

  /** Cheerful two-note blip. */
  catch() {
    this._tone(660, 0, 0.09, 'sine', 0.15);
    this._tone(880, 0.06, 0.1, 'sine', 0.13);
  }

  /** Low thud + short noise burst. */
  crack() {
    this._tone(120, 0, 0.15, 'triangle', 0.18);
    this._noise(0, 0.12, 0.08);
  }

  /** Short descending arpeggio. */
  gameover() {
    this._tone(523, 0, 0.16, 'sine', 0.14);
    this._tone(392, 0.14, 0.16, 'sine', 0.14);
    this._tone(262, 0.28, 0.3, 'sine', 0.14);
  }

  /** Quick ascending sparkle. */
  levelup() {
    this._tone(784, 0, 0.07, 'sine', 0.1);
    this._tone(988, 0.06, 0.07, 'sine', 0.1);
    this._tone(1319, 0.12, 0.12, 'sine', 0.1);
  }
}
