/* decor.js — pastel «Электроника Ну, погоди!» scenery + ramp geometry.
   All drawing is inline SVG built from strings (no top-level DOM usage).
   ONE geometry() function feeds both buildDecor() and getRamps() so the
   drawn planks and the physics lines can never diverge. */

// round to 0.1px to keep markup compact
function n(v) { return Math.round(v * 10) / 10; }

/* ---------------------------------------------------------------------- */
/* Shared geometry — single source of truth                                */
/* ---------------------------------------------------------------------- */
function geometry(stageW, stageH) {
  const W = stageW, H = stageH;
  const eggR = H * 0.028;            // egg radius the game uses visually
  const edgeX = W * 0.005;           // plank begins at the very screen edge
  const nestX = W * 0.075;           // egg spawn x (right under the hen)
  const tipX  = W * 0.225;           // ramp tip → central 55% of screen clear
  const drop  = H * 0.125;           // vertical drop from edge to tip
  const plankT = Math.max(8, H * 0.02); // plank thickness

  const rows = [
    { id: 'lt', mirror: false, y0: H * 0.155 },
    { id: 'lb', mirror: false, y0: H * 0.545 },
    { id: 'rt', mirror: true,  y0: H * 0.155 },
    { id: 'rb', mirror: true,  y0: H * 0.545 },
  ];

  return rows.map((c) => {
    const y1 = c.y0 + drop;
    const yAt = (x) => c.y0 + ((x - edgeX) / (tipX - edgeX)) * drop;
    const m = (x) => (c.mirror ? W - x : x);
    return {
      id: c.id,
      mirror: c.mirror,
      eggR,
      plankT,
      // drawn plank TOP surface, outer (screen edge) → inner (tip)
      plank: { x0: m(edgeX), y0: c.y0, x1: m(tipX), y1 },
      // where nest + hen sit on the plank
      nest: { x: m(nestX), y: yAt(nestX) },
      // physics line = path of the EGG CENTER (plank top minus egg radius)
      start: { x: m(nestX), y: yAt(nestX) - eggR },
      end:   { x: m(tipX),  y: y1 - eggR },
      dir: c.mirror ? -1 : 1,
    };
  });
}

/* ---------------------------------------------------------------------- */
/* Public: ramp segments for the game engine                               */
/* ---------------------------------------------------------------------- */
export function getRamps(stageW, stageH) {
  return geometry(stageW, stageH).map((r) => ({
    id: r.id,
    start: { x: r.start.x, y: r.start.y },
    end:   { x: r.end.x,  y: r.end.y },
    dir: r.dir,
  }));
}

/* ---------------------------------------------------------------------- */
/* SVG piece builders (pure string functions)                              */
/* ---------------------------------------------------------------------- */

function defs() {
  return `<defs>
    <linearGradient id="dk-wood" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#b9884e"/>
      <stop offset="0.25" stop-color="#a9793f"/>
      <stop offset="1" stop-color="#8f6534"/>
    </linearGradient>
    <linearGradient id="dk-grass" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="rgba(158,196,142,0.55)"/>
      <stop offset="1" stop-color="rgba(126,168,112,0.85)"/>
    </linearGradient>
    <radialGradient id="dk-nest" cx="0.5" cy="0.35" r="0.8">
      <stop offset="0" stop-color="#f0d488"/>
      <stop offset="1" stop-color="#d9ae54"/>
    </radialGradient>
  </defs>`;
}

/* wooden ramp: plank polygon + light top edge + support posts */
function rampSvg(r, H) {
  const { x0, y0, x1, y1 } = r.plank;
  const t = r.plankT;
  const parts = [];
  // support posts (drawn behind the plank)
  const postW = t * 0.85;
  const postLen = H * 0.105;
  for (const f of [0.5, 0.88]) {
    const px = x0 + (x1 - x0) * f;
    const py = y0 + (y1 - y0) * f + t * 0.6;
    parts.push(
      `<rect x="${n(px - postW / 2)}" y="${n(py)}" width="${n(postW)}" height="${n(postLen)}"` +
      ` rx="${n(postW * 0.3)}" fill="#8f6534" stroke="#6e4c25" stroke-width="1.5" opacity="0.92"/>`
    );
  }
  // plank body
  parts.push(
    `<polygon points="${n(x0)},${n(y0)} ${n(x1)},${n(y1)} ${n(x1)},${n(y1 + t)} ${n(x0)},${n(y0 + t)}"` +
    ` fill="url(#dk-wood)" stroke="#6e4c25" stroke-width="2" stroke-linejoin="round" opacity="0.95"/>`
  );
  // lighter top edge (the surface eggs roll on)
  parts.push(
    `<line x1="${n(x0)}" y1="${n(y0 + 1.5)}" x2="${n(x1)}" y2="${n(y1 + 1.5)}"` +
    ` stroke="#dcb379" stroke-width="3" stroke-linecap="round" opacity="0.9"/>`
  );
  // a couple of plank seams
  for (const f of [0.33, 0.66]) {
    const sx = x0 + (x1 - x0) * f;
    const sy = y0 + (y1 - y0) * f;
    parts.push(
      `<line x1="${n(sx)}" y1="${n(sy + 2)}" x2="${n(sx)}" y2="${n(sy + t - 2)}"` +
      ` stroke="#6e4c25" stroke-width="1.2" opacity="0.4"/>`
    );
  }
  return `<g>${parts.join('')}</g>`;
}

/* straw nest + white hen sitting on it. (cx, baseY) = nest base center
   on the plank top; facing: 1 = hen looks right, -1 = looks left */
function henNestSvg(cx, baseY, H, facing, delay) {
  const s = H * 0.055;               // hen scale unit
  const nw = s * 1.9, nh = s * 0.85; // nest size
  const straw = [];
  // straw texture strokes (deterministic)
  for (let i = 0; i < 9; i++) {
    const a = -0.85 + i * 0.21;
    const lx = Math.cos(a) * nw * 0.55;
    const ly = -Math.abs(Math.sin(a)) * nh * 0.45;
    const col = i % 2 ? '#c89a3a' : '#f0d488';
    straw.push(
      `<line x1="${n(lx * 0.25)}" y1="${n(-nh * 0.3)}" x2="${n(lx)}" y2="${n(ly - nh * 0.15)}"` +
      ` stroke="${col}" stroke-width="2" stroke-linecap="round" opacity="0.85"/>`
    );
  }
  const nest =
    `<ellipse cx="0" cy="${n(-nh * 0.32)}" rx="${n(nw * 0.62)}" ry="${n(nh * 0.5)}"` +
    ` fill="url(#dk-nest)" stroke="#b08a35" stroke-width="2" opacity="0.95"/>` +
    straw.join('') +
    `<ellipse cx="0" cy="${n(-nh * 0.52)}" rx="${n(nw * 0.44)}" ry="${n(nh * 0.28)}"` +
    ` fill="#c89a3a" opacity="0.55"/>`;

  // hen drawn facing RIGHT in local coords, mirrored with scale(facing,1)
  const hen =
    `<g transform="translate(0 ${n(-nh * 0.75)}) scale(${facing} 1)">` +
      // tail feathers
      `<path d="M ${n(-s * 0.85)} ${n(-s * 0.55)} q ${n(-s * 0.45)} ${n(-s * 0.35)} ${n(-s * 0.25)} ${n(-s * 0.75)}` +
      ` q ${n(s * 0.1)} ${n(s * 0.05)} ${n(-s * 0.05)} ${n(-s * 0.35)} q ${n(s * 0.35)} ${n(s * 0.1)} ${n(s * 0.15)} ${n(s * 0.5)} Z"` +
      ` fill="#fdfaf4" stroke="#d9c4ae" stroke-width="1.6" stroke-linejoin="round"/>` +
      // plump body
      `<ellipse cx="0" cy="${n(-s * 0.42)}" rx="${n(s * 0.95)}" ry="${n(s * 0.68)}"` +
      ` fill="#ffffff" stroke="#d9c4ae" stroke-width="2"/>` +
      // folded wing line
      `<path d="M ${n(-s * 0.45)} ${n(-s * 0.45)} q ${n(s * 0.45)} ${n(s * 0.42)} ${n(s * 0.8)} ${n(s * 0.05)}"` +
      ` fill="none" stroke="#d9c4ae" stroke-width="2" stroke-linecap="round"/>` +
      // head
      `<circle cx="${n(s * 0.78)}" cy="${n(-s * 1.05)}" r="${n(s * 0.4)}"` +
      ` fill="#ffffff" stroke="#d9c4ae" stroke-width="2"/>` +
      // comb (three red bumps)
      `<circle cx="${n(s * 0.62)}" cy="${n(-s * 1.48)}" r="${n(s * 0.12)}" fill="#e05a4e"/>` +
      `<circle cx="${n(s * 0.80)}" cy="${n(-s * 1.55)}" r="${n(s * 0.13)}" fill="#e05a4e"/>` +
      `<circle cx="${n(s * 0.97)}" cy="${n(-s * 1.46)}" r="${n(s * 0.11)}" fill="#e05a4e"/>` +
      // beak
      `<path d="M ${n(s * 1.14)} ${n(-s * 1.1)} l ${n(s * 0.3)} ${n(s * 0.08)} l ${n(-s * 0.28)} ${n(s * 0.14)} Z"` +
      ` fill="#f0a04a" stroke="#cf8236" stroke-width="1"/>` +
      // wattle
      `<circle cx="${n(s * 1.02)}" cy="${n(-s * 0.82)}" r="${n(s * 0.09)}" fill="#e05a4e"/>` +
      // eye
      `<circle cx="${n(s * 0.88)}" cy="${n(-s * 1.12)}" r="${n(s * 0.055)}" fill="#3a3230"/>` +
    `</g>`;

  return `<g transform="translate(${n(cx)} ${n(baseY)})">` +
           `<g class="dk-hen" style="animation-delay:${delay}s">${hen}</g>${nest}` +
         `</g>`;
}

/* pastel tree canopy peeking from an upper corner (behind nests) */
function treeSvg(W, H, side, color, edge) {
  const m = (x) => (side === 'r' ? W - x : x);
  const r1 = H * 0.11, r2 = H * 0.085, r3 = H * 0.065;
  const trunkW = H * 0.028;
  return `<g opacity="0.92">
    <rect x="${n(m(W * 0.055) - trunkW / 2)}" y="${n(H * 0.05)}" width="${n(trunkW)}" height="${n(H * 0.09)}"
      rx="${n(trunkW * 0.4)}" fill="#9a6b4f" stroke="#7c543c" stroke-width="1.5"/>
    <ellipse cx="${n(m(W * 0.015))}" cy="${n(H * 0.03)}" rx="${n(r1)}" ry="${n(r1 * 0.85)}" fill="${color}" stroke="${edge}" stroke-width="2"/>
    <ellipse cx="${n(m(W * 0.075))}" cy="${n(H * 0.015)}" rx="${n(r2)}" ry="${n(r2 * 0.9)}" fill="${color}" stroke="${edge}" stroke-width="2"/>
    <ellipse cx="${n(m(W * 0.115))}" cy="${n(H * 0.055)}" rx="${n(r3)}" ry="${n(r3 * 0.9)}" fill="${color}" stroke="${edge}" stroke-width="2"/>
  </g>`;
}

/* soft cloud blob */
function cloudSvg(cx, cy, s, delay) {
  return `<g transform="translate(${n(cx)} ${n(cy)})">
    <g class="dk-cloud" style="animation-delay:${delay}s" opacity="0.5">
      <ellipse cx="0" cy="0" rx="${n(s)}" ry="${n(s * 0.55)}" fill="#ffffff"/>
      <ellipse cx="${n(-s * 0.6)}" cy="${n(s * 0.18)}" rx="${n(s * 0.55)}" ry="${n(s * 0.38)}" fill="#ffffff"/>
      <ellipse cx="${n(s * 0.65)}" cy="${n(s * 0.2)}" rx="${n(s * 0.5)}" ry="${n(s * 0.34)}" fill="#ffffff"/>
    </g>
  </g>`;
}

/* lavender allium flower on a stem, swaying */
function alliumSvg(x, baseY, h, delay) {
  return `<g transform="translate(${n(x)} ${n(baseY)})">
    <g class="dk-flower" style="animation-delay:${delay}s">
      <path d="M 0 0 Q ${n(h * 0.08)} ${n(-h * 0.5)} 0 ${n(-h)}" fill="none" stroke="#6f9a68" stroke-width="3" stroke-linecap="round"/>
      <path d="M 0 ${n(-h * 0.3)} q ${n(-h * 0.28)} ${n(-h * 0.1)} ${n(-h * 0.32)} ${n(-h * 0.38)} q ${n(h * 0.28)} ${n(h * 0.08)} ${n(h * 0.32)} ${n(h * 0.38)} Z" fill="#87ab7e"/>
      <circle cx="0" cy="${n(-h * 1.13)}" r="${n(h * 0.24)}" fill="#c9a6dd" stroke="#a987c4" stroke-width="1.5"/>
      <circle cx="${n(-h * 0.08)}" cy="${n(-h * 1.2)}" r="${n(h * 0.045)}" fill="#e6d4f2"/>
      <circle cx="${n(h * 0.09)}" cy="${n(-h * 1.1)}" r="${n(h * 0.04)}" fill="#e6d4f2"/>
      <circle cx="${n(-h * 0.02)}" cy="${n(-h * 1.04)}" r="${n(h * 0.035)}" fill="#e6d4f2"/>
    </g>
  </g>`;
}

/* small white daisy */
function daisySvg(x, baseY, h, delay) {
  const petals = [];
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    petals.push(
      `<ellipse cx="${n(Math.cos(a) * h * 0.14)}" cy="${n(-h - Math.sin(a) * h * 0.14)}"` +
      ` rx="${n(h * 0.1)}" ry="${n(h * 0.07)}" transform="rotate(${n((a * 180) / Math.PI)} ${n(Math.cos(a) * h * 0.14)} ${n(-h - Math.sin(a) * h * 0.14)})" fill="#fdfaf4" stroke="#e3d8c8" stroke-width="1"/>`
    );
  }
  return `<g transform="translate(${n(x)} ${n(baseY)})">
    <g class="dk-flower" style="animation-delay:${delay}s">
      <path d="M 0 0 Q ${n(-h * 0.06)} ${n(-h * 0.5)} 0 ${n(-h)}" fill="none" stroke="#6f9a68" stroke-width="2.5" stroke-linecap="round"/>
      ${petals.join('')}
      <circle cx="0" cy="${n(-h)}" r="${n(h * 0.09)}" fill="#f2c94c" stroke="#d9a832" stroke-width="1"/>
    </g>
  </g>`;
}

/* rounded pastel bush */
function bushSvg(cx, cy, s, fill) {
  return `<g opacity="0.92">
    <ellipse cx="${n(cx)}" cy="${n(cy)}" rx="${n(s)}" ry="${n(s * 0.62)}" fill="${fill}" stroke="#7ea070" stroke-width="2"/>
    <ellipse cx="${n(cx - s * 0.55)}" cy="${n(cy + s * 0.12)}" rx="${n(s * 0.5)}" ry="${n(s * 0.4)}" fill="${fill}" stroke="#7ea070" stroke-width="2"/>
    <circle cx="${n(cx - s * 0.25)}" cy="${n(cy - s * 0.25)}" r="${n(s * 0.05)}" fill="#fdfaf4" opacity="0.9"/>
    <circle cx="${n(cx + s * 0.3)}" cy="${n(cy - s * 0.1)}" r="${n(s * 0.045)}" fill="#fdfaf4" opacity="0.9"/>
  </g>`;
}

/* wavy translucent grass strip along the very bottom */
function grassSvg(W, H) {
  const gh = H * 0.045;
  const top = H - gh;
  const seg = W / 8;
  let d = `M 0 ${n(H)} L 0 ${n(top + gh * 0.3)}`;
  for (let i = 0; i < 8; i++) {
    const x0 = i * seg;
    const up = i % 2 === 0 ? -gh * 0.35 : gh * 0.1;
    d += ` Q ${n(x0 + seg / 2)} ${n(top + gh * 0.3 + up)} ${n(x0 + seg)} ${n(top + gh * 0.3)}`;
  }
  d += ` L ${n(W)} ${n(H)} Z`;
  return `<path d="${d}" fill="url(#dk-grass)" stroke="#7ea070" stroke-width="1.5" stroke-opacity="0.4"/>`;
}

/* «ЭЛЕКТРОНИКА» wordmark + corner game labels */
function brandingSvg(W, H) {
  const fs = Math.max(12, H * 0.024);
  const y = H - H * 0.014;
  const dashW = W * 0.05, dashY = y - fs * 0.32;
  const label = `font-family="'Segoe UI', 'Arial', sans-serif" fill="#5f564c" opacity="0.72"`;
  return `<g>
    <rect x="${n(W / 2 - dashW - fs * 5.2)}" y="${n(dashY)}" width="${n(dashW)}" height="4" rx="2" fill="#d96a5a" opacity="0.7"/>
    <rect x="${n(W / 2 + fs * 5.2)}" y="${n(dashY)}" width="${n(dashW)}" height="4" rx="2" fill="#d96a5a" opacity="0.7"/>
    <text x="${n(W / 2)}" y="${n(y)}" text-anchor="middle" font-size="${n(fs)}" font-weight="700"
      letter-spacing="${n(fs * 0.22)}" ${label}>ЭЛЕКТРОНИКА</text>
    <text x="${n(W * 0.025)}" y="${n(y)}" text-anchor="start" font-size="${n(fs * 0.82)}" font-weight="600"
      letter-spacing="2" ${label}>ИГРА А</text>
    <text x="${n(W * 0.975)}" y="${n(y)}" text-anchor="end" font-size="${n(fs * 0.82)}" font-weight="600"
      letter-spacing="2" ${label}>ИГРА Б</text>
  </g>`;
}

/* ---------------------------------------------------------------------- */
/* Public: build all scenery into #decor                                   */
/* ---------------------------------------------------------------------- */
export function buildDecor(decorEl, stageW, stageH) {
  const W = stageW, H = stageH;
  const ramps = geometry(W, H);
  const parts = [defs()];

  // trees behind everything (sage left, lavender right — like the reference)
  parts.push(treeSvg(W, H, 'l', '#a8c8a0', '#86a87e'));
  parts.push(treeSvg(W, H, 'r', '#c5b3dc', '#a793c4'));

  // soft clouds near the top, off-center
  parts.push(cloudSvg(W * 0.33, H * 0.065, H * 0.05, 0));
  parts.push(cloudSvg(W * 0.66, H * 0.045, H * 0.04, -3.5));
  parts.push(cloudSvg(W * 0.55, H * 0.115, H * 0.028, -6));

  // ramps, then nests + hens on top of them
  for (const r of ramps) parts.push(rampSvg(r, H));
  let d = 0;
  for (const r of ramps) {
    parts.push(henNestSvg(r.nest.x, r.nest.y, H, r.mirror ? -1 : 1, -(d++ * 0.8)));
  }

  // grass strip along the very bottom
  parts.push(grassSvg(W, H));

  // bushes + flowers hugging the bottom corners
  parts.push(bushSvg(W * 0.055, H * 0.94, H * 0.075, '#9dbf94'));
  parts.push(bushSvg(W * 0.155, H * 0.955, H * 0.055, '#b7d4ae'));
  parts.push(bushSvg(W * 0.945, H * 0.94, H * 0.075, '#9dbf94'));
  parts.push(bushSvg(W * 0.845, H * 0.955, H * 0.055, '#b7d4ae'));
  parts.push(alliumSvg(W * 0.105, H * 0.985, H * 0.075, 0));
  parts.push(alliumSvg(W * 0.135, H * 0.99, H * 0.06, -1.6));
  parts.push(daisySvg(W * 0.055, H * 0.99, H * 0.05, -2.8));
  parts.push(alliumSvg(W * 0.895, H * 0.985, H * 0.075, -0.9));
  parts.push(alliumSvg(W * 0.865, H * 0.99, H * 0.06, -2.2));
  parts.push(daisySvg(W * 0.945, H * 0.99, H * 0.05, -3.4));

  // branding + corner labels
  parts.push(brandingSvg(W, H));

  decorEl.innerHTML =
    `<svg viewBox="0 0 ${n(W)} ${n(H)}" width="100%" height="100%" ` +
    `xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${parts.join('')}</svg>`;
}
