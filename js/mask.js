import { clamp, smoothFactor } from './utils.js';

// ---------------------------------------------------------------------------
// Tuning constants
// ---------------------------------------------------------------------------

// Sprite sheet layout: 3 equal horizontal thirds.
const SPRITE_URL = 'image-stock-samples/mask-wolf.png';
const SPRITE_COUNT = 3;
// Sheet order → yaw state (see CONTRACTS.md): [0] front, [1] screen-left, [2] screen-right.
const SPRITE_INDEX = { front: 0, left: 1, right: 2 };

// White-background removal.
const WHITE_THRESHOLD = 235; // pixel is "white-ish" if r,g,b all > this
const CONTENT_ALPHA = 10; // alpha > this counts as sprite content for bboxes
const FEATHER_MULT = 0.5; // edge pixels next to transparency get alpha *= this

// Face size metric.
const NOSE_OFF_MULT = 1.4; // nose↔earMid distance → face width
const EYE_DIST_MULT = 1.8; // eye↔eye distance → face width
const MASK_WIDTH_MULT = 2.6; // face width → mask width
const MASK_WIDTH_MIN = 60;
const MASK_WIDTH_MAX = 520;

// Yaw sprite selection (hysteresis + debounce).
const YAW_CLAMP = 2; // |r| ceiling
const YAW_ENTER = 0.4; // front → profile when |r| exceeds this
const YAW_EXIT = 0.25; // profile → front when |r| falls below this
const SWITCH_HOLD_S = 0.12; // candidate must hold this long before switching

// Roll.
const ROLL_MAX = (20 * Math.PI) / 180; // clamp head tilt to ±20°

// Placement: mask center sits above earMid (on the forehead), along the
// rolled vertical axis.
const UP_OFFSET_MULT = 0.18; // fraction of mask width

// Smoothing rates (Hz) for frame-rate independent easing.
const POS_HZ = 12;
const SIZE_HZ = 8;
const ROLL_HZ = 8;
const ALPHA_IN_HZ = 6;
const ALPHA_OUT_HZ = 4;

const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/**
 * Cartoon wolf mask "worn" on the player's head. Follows the head tracked by
 * PoseTracker, picks one of 3 sprites (front / left profile / right profile)
 * from head yaw with hysteresis, smooths position/size/roll, and fades out
 * when the head is lost.
 */
export class WolfMask {
  constructor() {
    /** True once the sprite sheet is loaded and processed. */
    this.ready = false;
    /** @type {Array<{canvas: HTMLCanvasElement, aspect: number}>} */
    this._sprites = [];

    // Smoothed presentation state (stage pixels / radians).
    this.x = 0;
    this.y = 0;
    this.width = MASK_WIDTH_MIN;
    this.roll = 0;
    this.alpha = 0;

    // Yaw state machine.
    /** @type {'front'|'left'|'right'} */
    this._yawState = 'front';
    /** @type {'front'|'left'|'right'|null} */
    this._pending = null;
    this._pendingS = 0;

    this._seen = false; // has a head ever been seen
  }

  /**
   * Load the sprite sheet, remove the white background with an edge flood
   * fill (interior whites — sclera, teeth — survive), split into 3 sprites
   * and compute tight per-sprite content bounding boxes.
   * Resolves even on failure: the mask just stays non-ready and draw() no-ops.
   * @returns {Promise<void>}
   */
  async load() {
    try {
      const img = await new Promise((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error(`failed to load ${SPRITE_URL}`));
        el.src = SPRITE_URL;
      });

      const w = img.naturalWidth;
      const h = img.naturalHeight;
      const sheet = document.createElement('canvas');
      sheet.width = w;
      sheet.height = h;
      const ctx = sheet.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0);
      const imageData = ctx.getImageData(0, 0, w, h);

      this._removeBackground(imageData.data, w, h);
      ctx.putImageData(imageData, 0, 0);

      this._sprites = this._splitSprites(sheet, imageData.data, w, h);
      this.ready = true;
    } catch (err) {
      // Missing/broken asset: stay non-ready forever; the game keeps running.
      this.ready = false;
    }
  }

  /**
   * Flood-fill white-ish pixels from all border pixels (iterative, no
   * recursion) setting their alpha to 0, then feather the resulting edge.
   * @param {Uint8ClampedArray} data RGBA pixels, mutated in place
   * @param {number} w
   * @param {number} h
   */
  _removeBackground(data, w, h) {
    const n = w * h;
    const visited = new Uint8Array(n); // each pixel enqueued at most once
    const stack = new Int32Array(n); // worst case: every pixel
    let top = 0;

    const isWhite = (p) => {
      const i = p * 4;
      return (
        data[i] > WHITE_THRESHOLD &&
        data[i + 1] > WHITE_THRESHOLD &&
        data[i + 2] > WHITE_THRESHOLD
      );
    };
    const push = (p) => {
      if (!visited[p] && isWhite(p)) {
        visited[p] = 1;
        stack[top++] = p;
      }
    };

    // Seed from every border pixel.
    for (let x = 0; x < w; x++) {
      push(x);
      push((h - 1) * w + x);
    }
    for (let y = 0; y < h; y++) {
      push(y * w);
      push(y * w + w - 1);
    }

    while (top > 0) {
      const p = stack[--top];
      data[p * 4 + 3] = 0;
      const x = p % w;
      if (x > 0) push(p - 1);
      if (x < w - 1) push(p + 1);
      if (p >= w) push(p - w);
      if (p < n - w) push(p + w);
    }

    // Feather: single pass over a snapshot — opaque pixels touching a
    // transparent 4-neighbour get their alpha halved for a softer edge.
    const before = data.slice();
    const a = (p) => before[p * 4 + 3];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const p = y * w + x;
        if (a(p) === 0) continue;
        const nearHole =
          (x > 0 && a(p - 1) === 0) ||
          (x < w - 1 && a(p + 1) === 0) ||
          (y > 0 && a(p - w) === 0) ||
          (y < h - 1 && a(p + w) === 0);
        if (nearHole) data[p * 4 + 3] = a(p) * FEATHER_MULT;
      }
    }
  }

  /**
   * Split the processed sheet into 3 sprites. Sprites are found as contiguous
   * runs of columns that contain content (alpha > CONTENT_ALPHA), separated by
   * fully transparent column gaps — robust even when a sprite crosses an equal
   * -thirds boundary (the front mask's strap does). The 3 widest runs win;
   * each is cropped to its tight content bounding box.
   * @param {HTMLCanvasElement} sheet processed full sheet
   * @param {Uint8ClampedArray} data processed RGBA pixels
   * @param {number} w
   * @param {number} h
   * @returns {Array<{canvas: HTMLCanvasElement, aspect: number}>}
   */
  _splitSprites(sheet, data, w, h) {
    // Per-column content flag.
    const hasContent = new Uint8Array(w);
    for (let x = 0; x < w; x++) {
      for (let y = 0; y < h; y++) {
        if (data[(y * w + x) * 4 + 3] > CONTENT_ALPHA) {
          hasContent[x] = 1;
          break;
        }
      }
    }

    // Contiguous content runs [x0, x1).
    const runs = [];
    let runStart = -1;
    for (let x = 0; x <= w; x++) {
      if (x < w && hasContent[x]) {
        if (runStart < 0) runStart = x;
      } else if (runStart >= 0) {
        runs.push([runStart, x]);
        runStart = -1;
      }
    }

    // Keep the 3 widest runs, in left-to-right order; fall back to equal
    // thirds if detection failed (e.g. sprites touching each other).
    let bands;
    if (runs.length >= SPRITE_COUNT) {
      bands = runs
        .slice()
        .sort((a, b) => (b[1] - b[0]) - (a[1] - a[0]))
        .slice(0, SPRITE_COUNT)
        .sort((a, b) => a[0] - b[0]);
    } else {
      const third = Math.floor(w / SPRITE_COUNT);
      bands = [[0, third], [third, 2 * third], [2 * third, w]];
    }

    const sprites = [];
    for (const [x0, x1] of bands) {
      let minX = x1, minY = h, maxX = x0 - 1, maxY = -1;
      for (let y = 0; y < h; y++) {
        for (let x = x0; x < x1; x++) {
          if (data[(y * w + x) * 4 + 3] > CONTENT_ALPHA) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < minX) {
        minX = x0;
        maxX = x1 - 1;
        minY = 0;
        maxY = h - 1;
      }
      const bw = maxX - minX + 1;
      const bh = maxY - minY + 1;
      const canvas = document.createElement('canvas');
      canvas.width = bw;
      canvas.height = bh;
      canvas.getContext('2d').drawImage(sheet, minX, minY, bw, bh, 0, 0, bw, bh);
      sprites.push({ canvas, aspect: bw / bh });
    }
    return sprites;
  }

  /**
   * Track the head for this frame.
   * @param {{nose:{x:number,y:number}|null, leftEye:{x:number,y:number}|null,
   *          rightEye:{x:number,y:number}|null, leftEar:{x:number,y:number}|null,
   *          rightEar:{x:number,y:number}|null}|null} head pose.update() result
   * @param {number} dt seconds since last frame
   */
  update(head, dt) {
    const nose = head && head.nose;
    const leftEye = head && head.leftEye;
    const rightEye = head && head.rightEye;
    const leftEar = head && head.leftEar;
    const rightEar = head && head.rightEar;

    const anySide = leftEar || rightEar || leftEye || rightEye;
    if (!nose || !anySide) {
      // Head lost: fade out, keep last position/size/roll.
      this.alpha += (0 - this.alpha) * smoothFactor(dt, ALPHA_OUT_HZ);
      return;
    }

    // --- Ear midpoint (with eye fallbacks when an ear is hidden in profile).
    let earMid;
    if (leftEar && rightEar) earMid = mid(leftEar, rightEar);
    else if (leftEye && rightEye) earMid = mid(leftEye, rightEye);
    else if (leftEar || rightEar) earMid = leftEar || rightEar;
    else earMid = leftEye || rightEye;

    // --- Face size: must stay stable both frontal and in profile.
    const earDist = leftEar && rightEar ? dist(leftEar, rightEar) : 0;
    const noseOff = dist(nose, earMid);
    const eyeDist = leftEye && rightEye ? dist(leftEye, rightEye) : 0;
    const faceW = Math.max(earDist, noseOff * NOSE_OFF_MULT, eyeDist * EYE_DIST_MULT);
    const targetWidth = clamp(faceW * MASK_WIDTH_MULT, MASK_WIDTH_MIN, MASK_WIDTH_MAX);

    // --- Yaw → sprite, with hysteresis + hold-time debounce.
    const r = clamp((nose.x - earMid.x) / Math.max(faceW, 1), -YAW_CLAMP, YAW_CLAMP);
    let candidate = this._yawState;
    if (this._yawState === 'front') {
      if (r < -YAW_ENTER) candidate = 'left';
      else if (r > YAW_ENTER) candidate = 'right';
    } else if (Math.abs(r) < YAW_EXIT) {
      candidate = 'front';
    } else if (this._yawState === 'left' && r > YAW_ENTER) {
      candidate = 'right'; // fast head swing that skipped the front band
    } else if (this._yawState === 'right' && r < -YAW_ENTER) {
      candidate = 'left';
    }
    if (candidate === this._yawState) {
      this._pending = null;
      this._pendingS = 0;
    } else if (candidate === this._pending) {
      this._pendingS += dt;
      if (this._pendingS >= SWITCH_HOLD_S) {
        this._yawState = candidate;
        this._pending = null;
        this._pendingS = 0;
      }
    } else {
      this._pending = candidate;
      this._pendingS = 0;
    }

    // --- Roll from the ear line (normalized into [-π/2, π/2], clamped).
    let targetRoll = 0;
    if (leftEar && rightEar) {
      let ang = Math.atan2(rightEar.y - leftEar.y, rightEar.x - leftEar.x);
      if (ang > Math.PI / 2) ang -= Math.PI;
      else if (ang < -Math.PI / 2) ang += Math.PI;
      targetRoll = clamp(ang, -ROLL_MAX, ROLL_MAX);
    }
    this.roll += (targetRoll - this.roll) * smoothFactor(dt, ROLL_HZ);

    // --- Position: earMid shifted up by width*UP_OFFSET_MULT along the
    // rolled vertical axis (local "up" (0,-1) rotated by roll).
    const off = targetWidth * UP_OFFSET_MULT;
    const targetX = earMid.x + Math.sin(this.roll) * off;
    const targetY = earMid.y - Math.cos(this.roll) * off;

    if (!this._seen) {
      // First sighting: snap so the mask doesn't fly in from (0,0).
      this._seen = true;
      this.x = targetX;
      this.y = targetY;
      this.width = targetWidth;
      this.roll = targetRoll;
    } else {
      this.x += (targetX - this.x) * smoothFactor(dt, POS_HZ);
      this.y += (targetY - this.y) * smoothFactor(dt, POS_HZ);
      this.width += (targetWidth - this.width) * smoothFactor(dt, SIZE_HZ);
    }
    this.alpha += (1 - this.alpha) * smoothFactor(dt, ALPHA_IN_HZ);
  }

  /**
   * Draw the mask. No-op until load() resolved, a head has been seen, and the
   * mask is visibly faded in.
   * @param {CanvasRenderingContext2D} ctx
   */
  draw(ctx) {
    if (!this.ready || !this._seen || this.alpha <= 0.02) return;
    const sprite = this._sprites[SPRITE_INDEX[this._yawState]];
    if (!sprite) return;
    const w = this.width;
    const h = w / sprite.aspect;
    ctx.save();
    ctx.translate(this.x, this.y);
    ctx.rotate(this.roll);
    ctx.globalAlpha = this.alpha;
    ctx.drawImage(sprite.canvas, -w / 2, -h / 2, w, h);
    ctx.restore();
  }
}
