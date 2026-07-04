import { clamp, lerp } from './utils.js';
import { Sound } from './sound.js';

export class Game {
  constructor() {
    this.state = 'idle'; // 'idle' | 'playing' | 'gameover'
    this.score = 0;
    this.lives = 3;
    this.level = 0; // = floor(score / 8); main.js may read it (music tempo)
    this.eggs = [];
    this.ramps = [];
    this.stageW = 0;
    this.stageH = 0;
    this._events = [];
    this._spawnTimer = 1.2;
    this._recentRamps = [];
    this._lastLevelup = 0;
    this._sound = new Sound();
  }

  setRamps(ramps) {
    this.ramps = ramps || [];
  }

  setStageSize(w, h) {
    this.stageW = w;
    this.stageH = h;
  }

  start() {
    this.score = 0;
    this.lives = 3;
    this.level = 0;
    this.eggs = [];
    this._events = [];
    this._spawnTimer = 1.2;
    this._recentRamps = [];
    this._lastLevelup = 0;
    this.state = 'playing';
  }

  /** One-shot visual events for the renderer; cleared on read. */
  consumeEvents() {
    const ev = this._events;
    this._events = [];
    return ev;
  }

  _emit(ev) {
    this._events.push(ev);
    if (ev.type === 'catch') this._sound.catch();
    else if (ev.type === 'crack') this._sound.crack();
    else if (ev.type === 'gameover') this._sound.gameover();
    else if (ev.type === 'levelup') this._sound.levelup();
  }

  _spawnInterval() {
    // Stepwise, gradual — like the original device: shrinks per level, floored.
    const base = Math.max(0.9, 2.4 * Math.pow(0.92, this.level));
    return base * (0.85 + Math.random() * 0.3);
  }

  _pickRamp() {
    if (!this.ramps.length) return null;
    const recent = this._recentRamps;
    const candidates = this.ramps.filter((r) => {
      // no same ramp 3 times in a row
      if (recent.length >= 2 && recent[0] === r.id && recent[1] === r.id) return false;
      // no overlapping eggs at spawn
      return !this.eggs.some((e) => e.rampId === r.id && e.phase === 'rolling' && e.t < 0.25);
    });
    const pool = candidates.length ? candidates : this.ramps;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  /**
   * Advance the simulation one frame.
   * @param {number} dt seconds
   * @param {import('./basket.js').Basket} basket
   */
  update(dt, basket) {
    if (this.state !== 'playing') return;

    this.level = Math.floor(this.score / 8);

    const H = this.stageH;
    const eggR = clamp(H * 0.028, 14, 26);

    // spawning — capped concurrency: never more than min(2 + level/2, 6) eggs
    this._spawnTimer -= dt;
    if (this._spawnTimer <= 0) {
      const maxEggs = Math.min(2 + Math.floor(this.level / 2), 6);
      if (this.eggs.length >= maxEggs) {
        this._spawnTimer = 0.2; // at the cap — retry shortly after a slot frees
      } else {
        const ramp = this._pickRamp();
        if (ramp) {
          this.eggs.push({
            x: ramp.start.x,
            y: ramp.start.y,
            angle: 0,
            phase: 'rolling',
            rampId: ramp.id,
            r: eggR,
            t: 0,
            vx: 0,
            vy: 0,
          });
          this._recentRamps.unshift(ramp.id);
          this._recentRamps.length = Math.min(this._recentRamps.length, 2);
        }
        this._spawnTimer = this._spawnInterval();
      }
    }

    const rollTime = Math.max(1.2, 2.6 * Math.pow(0.94, this.level));
    const g = H * 1.35;
    const floorY = H - H * 0.045;

    for (let i = this.eggs.length - 1; i >= 0; i--) {
      const egg = this.eggs[i];
      const ramp = this.ramps.find((r) => r.id === egg.rampId);

      if (egg.phase === 'rolling') {
        if (!ramp) { this.eggs.splice(i, 1); continue; }
        egg.t += dt / rollTime;
        const t = Math.min(1, egg.t);
        egg.x = lerp(ramp.start.x, ramp.end.x, t);
        egg.y = lerp(ramp.start.y, ramp.end.y, t);
        egg.angle = ramp.dir * t * Math.PI * 4;
        if (egg.t >= 1) {
          egg.phase = 'falling';
          const rampLen = Math.hypot(ramp.end.x - ramp.start.x, ramp.end.y - ramp.start.y);
          const speed = rampLen / rollTime;
          const nx = (ramp.end.x - ramp.start.x) / rampLen;
          const ny = (ramp.end.y - ramp.start.y) / rampLen;
          egg.vx = nx * speed;
          egg.vy = Math.max(ny * speed, 20);
        }
      } else {
        egg.vy += g * dt;
        egg.x += egg.vx * dt;
        egg.y += egg.vy * dt;
        egg.angle += egg.vx * dt * 0.02;

        // catch (only while moving downward), with a small near-rim grace point
        if (
          egg.vy > 0 &&
          (basket.containsPoint(egg.x, egg.y) ||
            basket.containsPoint(egg.x, egg.y + egg.r * 0.5))
        ) {
          this.eggs.splice(i, 1);
          this.score++;
          this._emit({ type: 'catch', x: egg.x, y: egg.y });
          const threshold = Math.floor(this.score / 10);
          if (threshold > this._lastLevelup) {
            this._lastLevelup = threshold;
            this._emit({ type: 'levelup', x: this.stageW / 2, y: H * 0.3 });
          }
          continue;
        }

        // floor
        if (egg.y > floorY) {
          this.eggs.splice(i, 1);
          this.lives--;
          this._emit({ type: 'crack', x: egg.x, y: H - H * 0.05 });
          if (this.lives <= 0) {
            this.state = 'gameover';
            this._emit({ type: 'gameover' });
          }
        }
      }
    }
  }
}
