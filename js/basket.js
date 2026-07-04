import { clamp, lerp, smoothFactor } from './utils.js';

const MAX_TILT = (25 * Math.PI) / 180;
const HALF_PI = Math.PI / 2;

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
      this.x = this._targetX = stageW / 2;
      this.y = this._targetY = stageH * 0.6;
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
      this.tracked = true;
    } else if (l || r) {
      const w = l || r;
      this._targetX = w.x;
      this._targetY = w.y;
      this._targetAngle = 0;
      this._targetWidth = minW * 1.15;
      this.tracked = true;
    } else {
      // Keep last targets; just become a ghost.
      this.tracked = false;
    }

    const kPos = smoothFactor(dt, 14);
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
