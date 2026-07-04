# Egg Catcher — Module Contracts

Web game: camera-based egg catching, styled after the Soviet «Электроника Ну, погоди!» handheld,
but the basket freely follows the player's hands (tracked via webcam + MediaPipe Pose).

**No build step.** Plain ES modules, served statically. MediaPipe loaded from CDN.
All visual style: soft pastel cartoon (see `image-stock-samples/`, especially the pastel
Электроника redraw: hens on nests in 4 corners, wooden ramps, greens/pinks/lavender/cream).

## Coordinate system

Everything works in **CSS pixels of the fullscreen `#stage` element** (`stage.clientWidth/Height`).
The `<video>` is fullscreen, mirrored (selfie view), `object-fit: cover`.
`js/utils.js` provides `mapVideoToStage(nx, ny, videoW, videoH, stageW, stageH)` which maps a
**normalized, already-mirrored** video coordinate to stage pixels using cover-fit math.

## DOM (index.html — already written, do not restructure)

```
#stage
  video#cam           (mirrored via CSS)
  canvas#fx           (game canvas: eggs, basket, particles — Renderer owns it)
  #decor              (decor layer: SVG scenery — decor.js owns it, pointer-events:none)
  #hud                (score/lives — main.js updates text, decor styles it)
    #score  #lives
  #overlay            (start / game-over screens — main.js controls visibility)
```

Layering (z-index): video < canvas#fx < #decor edges < #hud/#overlay.
Decor must hug screen edges/corners and NOT cover the center — the player must stay visible.

## js/pose.js  (Agent: tracking)

```js
export class PoseTracker {
  /** Start webcam into videoEl + load MediaPipe PoseLandmarker. Throws Error with
      human-readable .message on camera/model failure. */
  async init(videoEl): Promise<void>

  /** Detect on current video frame. Cheap to call every rAF; internally skips
      duplicate video frames. Returns wrists in STAGE pixels (mirrored), or null
      per-hand when not confidently visible.
      Also returns elbows (same format) for "arms extended" heuristics. */
  update(nowMs, stageW, stageH): {
    leftWrist:  {x,y} | null,
    rightWrist: {x,y} | null,
    leftElbow:  {x,y} | null,
    rightElbow: {x,y} | null,
    // head landmarks (visibility threshold 0.3 — the far ear in profile is dim):
    nose:     {x,y} | null,
    leftEye:  {x,y} | null,
    rightEye: {x,y} | null,
    leftEar:  {x,y} | null,
    rightEar: {x,y} | null,
  }
}
```

## js/mask.js  (wolf mask "worn" on the player's head)

Sprite sheet: `image-stock-samples/mask-wolf.png` (1536×1024, white background,
3 sprites in equal horizontal thirds: [0] front-facing, [1] profile facing
screen-LEFT, [2] profile facing screen-RIGHT).

```js
export class WolfMask {
  /** Load the sheet, remove the white background (flood fill from the outer
      edges so interior whites — eye sclera, teeth — survive), split into 3
      sprites, compute per-sprite content bounding boxes. */
  async load(): Promise<void>
  /** head = the pose.update() result (nose/eyes/ears fields). Smooths position,
      size and roll; picks the sprite from head yaw with hysteresis so it never
      flickers at the boundary. Fades out when the head is lost. */
  update(head, dt): void
  /** Draw on the game canvas (called between eggs and basket). No-op until
      load() resolves and a head has been seen. */
  draw(ctx): void
}
```

Yaw metric: r = (nose.x − earMid.x) / earDist, clamped; |r| small → front,
r negative → screen-left profile, positive → screen-right. Hysteresis:
enter profile at |r| > 0.4, return to front at |r| < 0.25.

## js/music.js  (8-bit background music)

```js
export class Music {
  start(): void          // begin looping chiptune; lazy AudioContext (first call
                         // follows a user gesture), ctx.resume() if suspended
  stop(): void           // fade out quickly and stop scheduling
  setLevel(n): void      // difficulty level 0.. — nudges tempo up slightly, capped
  toggleMute(): boolean  // returns new muted state; keeps scheduling while muted=gain 0
}
```

Pure WebAudio synth (square lead, triangle bass, noise hats), no audio assets.
Melody: «Во поле берёза стояла» (public-domain folk), cheerful arrangement,
master gain ≈ 0.07 so SFX stay audible. Lookahead scheduler (setInterval ~100ms,
schedule ~300ms ahead) so it survives rAF throttling.

Use `@mediapipe/tasks-vision` from jsdelivr CDN, `pose_landmarker_lite` float16 model from
`storage.googleapis.com/mediapipe-models/...`, `runningMode: "VIDEO"`, GPU delegate with
CPU fallback. Visibility threshold ~0.5. Remember: video is mirrored in CSS, so mirror x
(`1 - x`) before mapping so coordinates match what the user sees.

## js/basket.js  (Agent: tracking)

```js
export class Basket {
  /** Smoothly follow hands. Rules:
      - both wrists: center = midpoint, angle = line between wrists (clamped ±25°),
        width = clamp(wristDistance * 1.1, minW, maxW)
      - one wrist: basket centers on it, angle→0, width→minW+ (eases)
      - no wrists: basket stays at last position, becomes "ghost" (visible=false fades) */
  update(hands, dt, stageW, stageH): void
  // readable state after update:
  x, y, angle, width, height  // height ≈ width*0.55
  alpha        // 1 when tracked, eases to ~0.25 when hands lost
  tracked      // boolean: are we confident this frame
  /** Catch zone = ellipse at basket rim. Egg is caught if moving downward and its
      center is inside. */
  containsPoint(px, py): boolean
}
```

Smoothing: speed-adaptive exponential smoothing (One-Euro-style): low cutoff when the
hands are slow (kills jitter), higher cutoff when they move fast (kills lag). Mode
switches (two hands ↔ one hand) get a short grace window (~0.35 s): if one wrist
drops out briefly, keep estimating the midpoint from the surviving wrist plus the
last-known wrist-to-wrist offset instead of snapping the basket onto one hand.
Clamp position into stage bounds.

## js/decor.js  (Agent: art)

```js
/** Build all scenery into #decor (SVG). Corners: hen + nest + wooden ramp, 2 per side
    (top & bottom), matching the Электроника layout. Pastel palette. Also decorative
    frame edges, bushes/flowers along the very bottom, soft clouds top center.
    Must not obscure the screen center (keep central ~60% clear). Re-callable on resize. */
export function buildDecor(decorEl, stageW, stageH): void

/** Ramp geometry for the game. 4 ramps: left-top, left-bottom, right-top, right-bottom.
    Each ramp: eggs roll from `start` (at the hen) to `end` (ramp tip), then free-fall.
    Points in stage pixels, matching the drawn artwork EXACTLY (eggs must appear to roll
    on the drawn ramps). */
export function getRamps(stageW, stageH): Array<{
  id: 'lt'|'lb'|'rt'|'rb',
  start: {x,y}, end: {x,y},   // straight roll segment
  dir: 1 | -1                  // +1 rolling rightward (left ramps), -1 leftward
}>
```

Also style `#hud` (retro LCD-ish score digits but pastel-friendly) and `#overlay`
(title «НУ, ПОГОДИ!», big friendly start button, short how-to line, game-over panel with
score + restart button) in `styles.css` — extend, don't delete the base rules.
Overlay inner elements (already in HTML): see index.html ids.

## js/game.js  (Agent: engine)

```js
export class Game {
  constructor()
  setRamps(ramps): void            // from decor.getRamps; call on init & resize
  setStageSize(w, h): void
  start(): void                    // reset score/lives/speed, state='playing'
  state                            // 'idle' | 'playing' | 'gameover'
  score, lives                     // lives start at 3
  /** Advance simulation. basket = Basket instance (use containsPoint + .tracked).
      Handles spawning (round-robin-ish random among 4 ramps, interval shrinks as score
      grows), rolling along ramp, falling with gravity, catch (+1 score, effect),
      floor hit (lose life, effect), game over at 0 lives. */
  update(dt, basket): void
  eggs: Array<{x, y, angle, phase: 'rolling'|'falling', rampId}>
  /** One-shot visual events for renderer, cleared each frame after read:
      {type:'catch'|'crack'|'levelup', x, y} */
  consumeEvents(): Array<Event>
}
```

Difficulty (like the original device — gradual, stepwise, never sudden):
`level = floor(score / 8)`. Per level: spawnInterval = max(0.9, 2.4·0.92^level) s,
rollTime = max(1.2, 2.6·0.94^level) s, and a concurrency cap — never more than
`min(2 + floor(level / 2), 6)` eggs alive at once (skip spawning at the cap).
The first level must feel calm: at most 2 eggs on screen, unhurried rolls.
Optional but wanted: tiny WebAudio synth blips (catch = cheerful blip, crack = low thud,
game over = short descending arpeggio) — self-contained in game.js or a small sound.js,
init on first user gesture.

## js/render.js  (Agent: engine)

```js
export class Renderer {
  constructor(canvas)
  resize(w, h, dpr): void
  /** Draw per frame: eggs (white with soft shading, slight rotation while rolling),
      basket (woven wicker look like the reference, pastel brown, drawn at basket
      x/y/angle/width, alpha), particles (catch sparkles ✨, crack: shell halves +
      little chick 🐤 like the original game), all in pastel style. Canvas 2D. */
  draw(game, basket): void
}
```

Renderer owns particle lifetimes (spawned from `game.consumeEvents()`).

## js/main.js (already written — orchestrator; do not modify)

rAF loop: pose.update → basket.update → game.update → renderer.draw; HUD text; overlay
flow; resize handling. Read it to match interfaces exactly.
