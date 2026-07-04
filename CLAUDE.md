# Egg Catcher ("Ну, погоди!") — Project Notes

A browser game inspired by the Soviet "Электроника" handheld egg-catching game.
The player is tracked via webcam (MediaPipe Pose) and catches eggs with a basket
that follows their hands anywhere on screen — not fixed to four slots like the
original device. No build step: plain ES modules served statically, MediaPipe
loaded from CDN at runtime. Everything runs client-side; video never leaves the
browser.

## Running it

Needs a static file server (camera access requires `localhost` or HTTPS):

```powershell
npx http-server -p 8971
# open http://127.0.0.1:8971/
```

First run needs internet — the MediaPipe wasm runtime and pose model are loaded
from `cdn.jsdelivr.net` / `storage.googleapis.com`.

There is no test suite, linter, or bundler. Verification so far has been manual:
`node --check` per file for syntax, small `node` smoke scripts importing the
modules directly to sanity-check game/basket math, and headless Chrome
(`--headless=new --screenshot` / `--dump-dom`) for visual and console-error
checks — camera/pose itself can't be exercised headlessly, so that always needs
a live manual test in a real browser.

## Architecture

Single authoritative interface doc: **`CONTRACTS.md`** — read it before touching
any `js/*.js` file. It defines the exact public API of every module (constructor
args, method signatures, field names) so the modules stay swappable. If you
change a module's public shape, update `CONTRACTS.md` in the same change.

```
index.html          DOM skeleton — do not restructure (ids are load-bearing)
styles.css           base layout rules + theme (score/lives/overlay/decor anim)
js/main.js           orchestrator: rAF loop, HUD text, overlay flow, resize
js/utils.js          clamp, lerp, mapVideoToStage (video→stage coordinate math),
                     smoothFactor (frame-rate independent exponential easing)
js/pose.js           PoseTracker — webcam + MediaPipe PoseLandmarker, returns
                     wrists/elbows + head landmarks (nose/eyes/ears) in stage
                     pixels (already mirrored); head uses a lower visibility
                     threshold (0.3) so the far ear survives in profile
js/mask.js           WolfMask — wolf mask "worn" on the player's head; loads
                     image-stock-samples/mask-wolf.png, removes the white bg
                     with an edge flood fill (interior whites survive), splits
                     sprites by transparent column gaps (NOT fixed thirds —
                     the front sprite crosses the 1/3 boundary), picks
                     front/left/right sprite from head yaw with hysteresis +
                     120 ms debounce, follows the head with smoothing
js/music.js          Music — self-contained 8-bit chiptune loop («Во поле
                     берёза стояла», public domain), WebAudio square lead +
                     triangle bass + noise hats, lookahead setInterval
                     scheduler (survives rAF throttling), setLevel() nudges
                     tempo with difficulty, toggleMute() wired to #btn-mute
js/basket.js         Basket — smooths hand position into basket x/y/angle/width,
                     containsPoint() for catch detection
js/game.js           Game — spawning, rolling-then-falling egg physics, score/
                     lives, difficulty ramp, one-shot events for the renderer
js/render.js         Renderer — Canvas2D drawing of eggs/basket/particles
js/sound.js          Sound — tiny WebAudio synth (no audio assets), lazy
                     AudioContext created on first call (must follow a user
                     gesture — browsers block autoplay otherwise)
js/decor.js          buildDecor() SVG scenery + getRamps() ramp geometry —
                     ONE shared geometry() function feeds both, so drawn planks
                     and physics paths can never diverge
```

### Coordinate system

Everything is in **CSS pixels of the fullscreen `#stage` element**
(`stage.clientWidth/Height`). The `<video>` fills the stage with
`object-fit: cover` and is mirrored via CSS (`transform: scaleX(-1)`) for a
selfie view. `mapVideoToStage()` in `utils.js` maps a normalized,
**already-mirrored** video coordinate to stage pixels using cover-fit math —
always mirror (`1 - x`) before calling it, since MediaPipe reports raw
(unmirrored) video-space coordinates.

### Layering (z-index, low to high)

`video#cam` → `canvas#fx` (game rendering) → `#decor` (SVG scenery,
`pointer-events: none`) → `#hud` / `#overlay`. Decor must hug the screen edges/
corners and leave the central ~55-60% clear so the player stays visible.

## Gameplay design (already implemented, for context on any tuning)

- 4 ramps (`lt`, `lb`, `rt`, `rb`), one hen/nest each in the screen corners.
  Eggs roll from `start` (at the nest) to `end` (ramp tip), then free-fall with
  gravity. Roll and fall both keep spinning the egg sprite.
- Basket tracks the midpoint of both wrists when visible (angle = clamped
  wrist-line tilt ±25°, width scales with wrist distance); one wrist → basket
  centers on it, levels out; no wrists → basket freezes and fades to a
  "ghost" (alpha ~0.25) until hands reappear. All smoothing is exponential
  (`smoothFactor(dt, hz)`), not literal lerp-per-frame, so it's frame-rate
  independent.
- Catching is deliberately *not* Электроника-style four fixed slots — the
  basket can catch anywhere on screen, at any point during the fall. This was
  an explicit design choice (see conversation / product intent) to make the
  free-roaming hand tracking actually matter, rather than just gating movement
  between four hotspots.
- Difficulty is gradual and stepwise like the original device:
  `level = floor(score / 8)`; spawn interval `max(0.9, 2.4·0.92^level)` s,
  roll time `max(1.2, 2.6·0.94^level)` s, and a concurrency cap of
  `min(2 + floor(level/2), 6)` eggs alive at once — the first level never has
  more than 2 eggs on screen. 3 lives; game over at 0. Basket smoothing is
  One-Euro-style (speed-adaptive cutoff 8–30 Hz) with a 0.35 s grace window
  when one wrist briefly drops out (midpoint estimated from the survivor +
  last wrist-to-wrist offset — no snap).
- Visual style is pastel/soft-cartoon, referenced from `image-stock-samples/`
  (especially the pastel Электроника redraw) — warm creams, sage green,
  lavender, dusty pink/red. Keep new visuals consistent with that palette
  rather than the harsher original device colors.

## Conventions

- Plain ES2022 modules, no TypeScript, no bundler, no framework. Keep it that
  way unless explicitly asked to add tooling.
- No external image/audio assets — scenery is inline SVG (`decor.js`), egg/
  basket/particles are Canvas2D (`render.js`), sound is a WebAudio synth
  (`sound.js`). If you need new visuals, draw them the same way rather than
  reaching for an image file.
- Russian strings are used for all in-game UI text (title, buttons, hints,
  error messages) — the game is Russian-audience-facing; keep new user-facing
  strings in Russian unless told otherwise. Code, comments, and this doc are
  in English.
- `CONTRACTS.md` is the source of truth for module boundaries — prefer
  updating it over letting code and doc drift apart.
