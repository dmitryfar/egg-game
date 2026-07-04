/**
 * 8-bit background music — «Во поле берёза стояла» chiptune loop.
 *
 * Pure WebAudio synthesis, no assets:
 *   - square-wave lead (the folk melody, A minor, around A4–E5)
 *   - triangle bass (I–V root notes on the beats)
 *   - very quiet noise hi-hat on the offbeat eighths
 *
 * Arrangement: two 8-bar sections (2/4 time). A = the verse, B = the verse
 * an octave up with a light slap-back echo. Played A A B A, looped.
 *
 * Timing uses a lookahead scheduler (setInterval ~100 ms scheduling notes
 * up to ~300 ms ahead on ctx.currentTime), so the music keeps playing even
 * when requestAnimationFrame is throttled in background tabs.
 *
 * The AudioContext is created lazily on the first start() call, which in
 * the game always follows a user click.
 */

const BASE_BPM = 132;
const TEMPO_CAP = 1.25;         // max tempo multiplier vs base
const MASTER_GAIN = 0.07;       // quiet — SFX must dominate
const LOOKAHEAD_MS = 100;       // scheduler tick
const SCHEDULE_AHEAD = 0.3;     // seconds of audio scheduled in advance
const STEP_BEATS = 0.5;         // scheduler grid = eighth notes
const STEPS_PER_SECTION = 32;   // 8 bars of 2/4 in eighths

// MIDI note numbers (A4 = 69).
const A2 = 45, E2 = 40;
const A4 = 69, B4 = 71, C5 = 72, D5 = 74, E5 = 76;

/**
 * Melody note table for the 8-bar verse: [midi, durationInBeats].
 * «Во поле берёза стояла», A natural minor, 2/4 (2 beats per bar):
 *   bars 1–2: Во поле берёза стояла      E E E D | E D C–
 *   bars 3–4: Во поле кудрявая стояла    E E E D | E D C–
 *   bars 5–6: Люли, люли, стояла         C C D D | C B A–
 *   bars 7–8: Люли, люли, стояла         C C D D | C B A–
 */
const VERSE = [
  [E5, 0.5], [E5, 0.5], [E5, 0.5], [D5, 0.5],
  [E5, 0.5], [D5, 0.5], [C5, 1.0],
  [E5, 0.5], [E5, 0.5], [E5, 0.5], [D5, 0.5],
  [E5, 0.5], [D5, 0.5], [C5, 1.0],
  [C5, 0.5], [C5, 0.5], [D5, 0.5], [D5, 0.5],
  [C5, 0.5], [B4, 0.5], [A4, 1.0],
  [C5, 0.5], [C5, 0.5], [D5, 0.5], [D5, 0.5],
  [C5, 0.5], [B4, 0.5], [A4, 1.0],
];

/**
 * Bass root per beat (16 beats = 8 bars × 2). Simple I–V in A minor:
 * tonic A2 most of the way, dominant E2 under the phrase endings.
 */
const BASS = [
  A2, A2, A2, A2, A2, A2, A2, A2,
  A2, A2, E2, E2, A2, A2, E2, A2,
];

/** midi → frequency in Hz. */
function midiToFreq(m) {
  return 440 * Math.pow(2, (m - 69) / 12);
}

/**
 * Expand a [midi, beats] note table into a per-eighth-step lookup:
 * index = step (eighth note), value = { midi, beats } or undefined.
 */
function stepify(table, transpose) {
  const steps = new Array(STEPS_PER_SECTION);
  let beat = 0;
  for (const [midi, beats] of table) {
    steps[Math.round(beat / STEP_BEATS)] = { midi: midi + transpose, beats };
    beat += beats;
  }
  return steps;
}

export class Music {
  constructor() {
    this.ctx = null;
    this.master = null;       // master gain bus (≈0.07, or 0 while muted)
    this.noiseBuf = null;     // shared white-noise buffer for the hats
    this.playing = false;
    this.muted = false;
    this.timer = null;        // setInterval handle

    this.tempo = BASE_BPM;    // current BPM (setLevel nudges this)
    this.nextTime = 0;        // ctx time of the next unscheduled step
    this.step = 0;            // 0..31 within the current section
    this.sectionIdx = 0;      // index into this.order

    // Sections: A = verse, B = verse up an octave (played with echo).
    this.sections = {
      A: { lead: stepify(VERSE, 0), echo: false },
      B: { lead: stepify(VERSE, 12), echo: true },
    };
    this.order = ['A', 'A', 'B', 'A'];
  }

  /**
   * Start the looping chiptune. Lazily creates the AudioContext (the first
   * call always follows a user gesture) and resumes it if suspended.
   * Idempotent: calling start() while already playing does nothing.
   */
  start() {
    if (this.playing) return;
    if (!this._ensureCtx()) return;
    this.playing = true;

    const now = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(now);
    this.master.gain.setValueAtTime(this.muted ? 0 : MASTER_GAIN, now);

    this.step = 0;
    this.sectionIdx = 0;
    this.nextTime = now + 0.06;
    this.timer = setInterval(() => this._schedule(), LOOKAHEAD_MS);
    this._schedule();
  }

  /**
   * Quick master-gain fade (~0.3 s) and stop scheduling.
   * Safe to call when not playing.
   */
  stop() {
    if (!this.playing) return;
    this.playing = false;
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.ctx && this.master) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(0, now + 0.3);
    }
  }

  /**
   * Difficulty level 0, 1, 2, … — tempo = 132 · (1 + 0.02·n), capped at
   * 1.25× base. Takes effect from the next scheduled beat; the loop is
   * not restarted.
   */
  setLevel(n) {
    const mult = Math.min(1 + 0.02 * Math.max(0, n | 0), TEMPO_CAP);
    this.tempo = BASE_BPM * mult;
  }

  /**
   * Flip muted state; returns the new state (true = muted). While muted
   * the scheduler keeps running with the master gain at 0, so unmuting
   * resumes mid-phrase.
   */
  toggleMute() {
    this.muted = !this.muted;
    if (this.ctx && this.master && this.playing) {
      const now = this.ctx.currentTime;
      this.master.gain.cancelScheduledValues(now);
      this.master.gain.setValueAtTime(this.master.gain.value, now);
      this.master.gain.linearRampToValueAtTime(
        this.muted ? 0 : MASTER_GAIN, now + 0.05);
    }
    return this.muted;
  }

  // ---------------------------------------------------------------- internal

  _ensureCtx() {
    if (!this.ctx) {
      const AC = (typeof window !== 'undefined')
        ? (window.AudioContext || window.webkitAudioContext)
        : null;
      if (!AC) return null;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : MASTER_GAIN;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  /** Lookahead scheduler tick: schedule every step due within the window. */
  _schedule() {
    if (!this.playing || !this.ctx) return;
    const horizon = this.ctx.currentTime + SCHEDULE_AHEAD;
    while (this.nextTime < horizon) {
      const spb = 60 / this.tempo; // seconds per beat, re-read each step
      this._scheduleStep(this.nextTime, spb);
      this.nextTime += STEP_BEATS * spb;
      this.step++;
      if (this.step >= STEPS_PER_SECTION) {
        this.step = 0;
        this.sectionIdx = (this.sectionIdx + 1) % this.order.length;
      }
    }
  }

  /** Emit everything that sounds on one eighth-note step at ctx time t. */
  _scheduleStep(t, spb) {
    const section = this.sections[this.order[this.sectionIdx]];

    // Square lead.
    const note = section.lead[this.step];
    if (note) {
      const freq = midiToFreq(note.midi);
      const dur = note.beats * spb * 0.9; // slight gap for articulation
      this._tone(t, freq, dur, 'square', 0.5);
      if (section.echo) {
        // Light slap-back echo a sixteenth later, much quieter.
        this._tone(t + 0.25 * spb, freq, dur * 0.8, 'square', 0.15);
      }
    }

    // Triangle bass: root notes on the beats (even eighth steps).
    if (this.step % 2 === 0) {
      const root = BASS[this.step / 2];
      this._tone(t, midiToFreq(root), spb * 0.85, 'triangle', 0.6);
    } else {
      // Noise hi-hat on the offbeat eighths.
      this._hat(t);
    }
  }

  /** One oscillator note with a click-free envelope (5 ms attack, 30 ms release). */
  _tone(t, freq, dur, type, peak) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    const relStart = Math.max(t + 0.005, t + dur - 0.03);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.005);
    g.gain.setValueAtTime(peak, relStart);
    g.gain.linearRampToValueAtTime(0, t + dur);
    osc.connect(g).connect(this.master);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  /** Very quiet, short high-passed noise burst. */
  _hat(t) {
    const ctx = this.ctx;
    if (!this.noiseBuf) {
      const len = Math.floor(ctx.sampleRate * 0.05);
      this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = this.noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    }
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 6000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.15, t + 0.002);
    g.gain.linearRampToValueAtTime(0, t + 0.035);
    src.connect(hp).connect(g).connect(this.master);
    src.start(t);
    src.stop(t + 0.05);
  }
}
