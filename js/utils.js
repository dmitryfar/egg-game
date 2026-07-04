export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const lerp = (a, b, t) => a + (b - a) * t;

/**
 * Map a normalized (0..1), ALREADY-MIRRORED video coordinate to stage CSS pixels,
 * assuming the video fills the stage with object-fit: cover.
 */
export function mapVideoToStage(nx, ny, videoW, videoH, stageW, stageH) {
  const scale = Math.max(stageW / videoW, stageH / videoH);
  const drawnW = videoW * scale;
  const drawnH = videoH * scale;
  const offX = (stageW - drawnW) / 2;
  const offY = (stageH - drawnH) / 2;
  return { x: offX + nx * drawnW, y: offY + ny * drawnH };
}

/** Exponential smoothing factor for frame-rate independent easing. */
export function smoothFactor(dt, hz) {
  return 1 - Math.exp(-dt * hz);
}
