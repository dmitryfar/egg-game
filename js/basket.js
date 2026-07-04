import { clamp, lerp, smoothFactor } from './utils.js';

const MAX_TILT = (25 * Math.PI) / 180;
const HALF_PI = Math.PI / 2;

// Speed-adaptive position smoothing (One-Euro style): cutoff frequency rises
// with target speed — low when hands are slow (kills jitter), high when they
// sweep fast (kills lag).
const POS_HZ_MIN = 8; // Hz: slow hands → steady, no jitter
const POS_HZ_MAX = 30; // Hz: fast sweeps → almost no lag
const POS_HZ_GAIN = 0.02; // Hz added per px/s of target speed
const VEL_SMOOTH_HZ = 1; // Hz: smoothing of the speed estimate itself
// Mode-switch grace: if one wrist drops out briefly, keep two-hand behavior
// by estimating the missing wrist from the last wrist-to-wrist offset.
const MODE_GRACE = 0.35; // seconds

export class Basket {
  constructor() {
    this.x = 0;
    this.y = 0;
    this.angle = 0; // radians
    this.width = 0;
    this.height = 0; // = width * 0.55
    this.alpha = 0;
    this.tracked = false;

    this._targetX = 0;
    this._targetY = 0;
    this._targetAngle = 0;
    this._targetWidth = 0;
    this._initialized = false;

    // One-Euro state: previous target + smoothed target speed (px/s).
    this._prevTargetX = 0;
    this._prevTargetY = 0;
    this._speed = 0;
    // Mode-switch grace state: last wrist-to-wrist vector (left → right)
    // and time since both wrists were last seen together.
    this._offsetX = 0;
    this._offsetY = 0;
    this._hasOffset = false;
    this._sinceBoth = Infinity;
  }

  /**
   * Smoothly follow the tracked hands.
   * Both wrists: center = midpoint, angle = tilt of the wrist line (clamped
   * to ±25°), width scales with wrist distance. One wrist: centered on it,
   * level, near-minimum width. No wrists: keep last targets, fade to ghost.
   * @param {{leftWrist:{x:number,y:number}|null, rightWrist:{x:number,y:number}|null}} hands
   * @param {number} dt seconds since last frame
   * @param {number} stageW
   * @param {number} stageH
   */
  update(hands, dt, stageW, stageH) {
    const minW = clamp(stageW * 0.13, 120, 220);
    const maxW = clamp(stageW * 0.3, 260, 480);

    if (!this._initialized) {
      this._initialized = true;
      this.x = this._targetX = this._prevTargetX = stageW / 2;
      this.y = this._targetY = this._prevTargetY = stageH * 0.6;
      this.width = this._targetWidth = minW;
      this.height = this.width * 0.55;
    }

    const l = hands.leftWrist;
    const r = hands.rightWrist;

    if (l && r) {
      this._targetX = (l.x + r.x) / 2;
      this._targetY = (l.y + r.y) / 2;
      // Angle of the wrist line; wrap into [-90°, 90°] so the order of the
      // wrists (which flips the line direction by 180°) doesn't matter.
      let a = Math.atan2(r.y - l.y, r.x - l.x);
      while (a > HALF_PI) a -= Math.PI;
      while (a < -HALF_PI) a += Math.PI;
      this._targetAngle = clamp(a, -MAX_TILT, MAX_TILT);
      this._targetWidth = clamp(Math.hypot(r.x - l.x, r.y - l.y) * 1.1, minW, maxW);
      this._offsetX = r.x - l.x;
      this._offsetY = r.y - l.y;
      this._hasOffset = true;
      this._sinceBoth = 0;
      this.tracked = true;
    } else if (l || r) {
      this._sinceBoth += dt;
      const w = l || r;
      if (this._hasOffset && this._sinceBoth <= MODE_GRACE) {
        // Grace window: one wrist dropped out briefly. Estimate the missing
        // wrist from the last known offset and keep the basket center at the
        // estimated midpoint; leave width/angle targets untouched so the
        // basket doesn't snap onto the single hand.
        const ex = l ? l.x + this._offsetX : r.x - this._offsetX;
        const ey = l ? l.y + this._offsetY : r.y - this._offsetY;
        this._targetX = (w.x + ex) / 2;
        this._targetY = (w.y + ey) / 2;
      } else {
        this._targetX = w.x;
        this._targetY = w.y;
        this._targetAngle = 0;
        this._targetWidth = minW * 1.15;
      }
      this.tracked = true;
    } else {
      // Keep last targets; just become a ghost.
      this._sinceBoth += dt;
      this.tracked = false;
    }

    // One-Euro-style adaptive cutoff: estimate target speed (smoothed so a
    // single noisy frame doesn't spike it), then raise the position cutoff
    // with speed.
    const rawSpeed =
      dt > 0
        ? Math.hypot(this._targetX - this._prevTargetX, this._targetY - this._prevTargetY) / dt
        : 0;
    this._speed = lerp(this._speed, rawSpeed, smoothFactor(dt, VEL_SMOOTH_HZ));
    this._prevTargetX = this._targetX;
    this._prevTargetY = this._targetY;
    const posHz = clamp(POS_HZ_MIN + this._speed * POS_HZ_GAIN, POS_HZ_MIN, POS_HZ_MAX);

    const kPos = smoothFactor(dt, posHz);
    const kShape = smoothFactor(dt, 8);
    const kAlpha = smoothFactor(dt, 4);

    this.x = lerp(this.x, this._targetX, kPos);
    this.y = lerp(this.y, this._targetY, kPos);
    this.angle = lerp(this.angle, this._targetAngle, kShape);
    this.width = lerp(this.width, this._targetWidth, kShape);
    this.height = this.width * 0.55;
    this.alpha = lerp(this.alpha, this.tracked ? 1 : 0.25, kAlpha);

    this.x = clamp(this.x, this.width / 2, stageW - this.width / 2);
    this.y = clamp(this.y, 60, stageH - 20);
  }

  /**
   * Catch zone test: is the point inside the (rotated) ellipse at the basket
   * rim? radiusX = width/2 * 0.92, radiusY = height/2 * 0.9.
   * @param {number} px
   * @param {number} py
   * @returns {boolean}
   */
  containsPoint(px, py) {
    const rx = (this.width / 2) * 0.92;
    const ry = (this.height / 2) * 0.9;
    if (rx <= 0 || ry <= 0) return false;
    // Transform the point into basket-local space (rotate by -angle).
    const dx = px - this.x;
    const dy = py - this.y;
    const cos = Math.cos(-this.angle);
    const sin = Math.sin(-this.angle);
    const lx = dx * cos - dy * sin;
    const ly = dx * sin + dy * cos;
    return (lx * lx) / (rx * rx) + (ly * ly) / (ry * ry) <= 1;
  }
}
