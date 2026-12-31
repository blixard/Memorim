/* The pond and the finale. Reads window.MEMORIM; holds no content of its own. */

/* ==========================================================================
   Helpers
   ========================================================================== */
const TAU = Math.PI * 2;
const $ = id => document.getElementById(id);
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (lo, hi) => lo + Math.random() * (hi - lo);
const pick = list => list[Math.floor(Math.random() * list.length)];
const angleDiff = (to, from) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

const CONFIG = window.MEMORIM;               // from content.js, or the editor's preview
const THEME = CONFIG.theme;
const MEMORIES = CONFIG.memories || [];
const TOTAL = MEMORIES.length;
const CALM = matchMedia("(prefers-reduced-motion: reduce)").matches;

const fill = (text, extra) => (text || "").replace(/\{(\w+)\}/g, (all, key) =>
  ({ name: CONFIG.recipient, from: CONFIG.from, count: TOTAL, year: CONFIG.year, ...extra })[key] ?? all);

// Repeatable randomness, so scenery doesn't reshuffle when the window resizes.
function seeded(seed) {
  const next = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return (lo = 0, hi = 1) => lo + next() * (hi - lo);
}

function makeCanvas(w, h, scale = 1) {
  const c = document.createElement("canvas");
  c.width = Math.max(1, Math.ceil(w * scale));
  c.height = Math.max(1, Math.ceil(h * scale));
  const g = c.getContext("2d");
  g.scale(scale, scale);
  return [c, g];
}

// Any CSS colour -> [r, g, b], read back from a 1px canvas.
const rgbOf = (() => {
  const cache = new Map();
  const g = makeCanvas(1, 1)[1];
  return color => {
    if (!cache.has(color)) {
      g.fillStyle = color;
      g.fillRect(0, 0, 1, 1);
      cache.set(color, [...g.getImageData(0, 0, 1, 1).data].slice(0, 3));
    }
    return cache.get(color);
  };
})();
const tint = (color, alpha) => `rgba(${rgbOf(color)},${alpha})`;
const mix = (a, b, t) => {
  const A = rgbOf(a), B = rgbOf(b);
  return `rgb(${A.map((v, i) => Math.round(lerp(v, B[i], t)))})`;
};

// Soft round glow, pre-rendered once per colour.
const glowCache = new Map();
function drawGlow(g, color, x, y, r, alpha) {
  if (alpha <= 0 || r <= 0) return;
  let sprite = glowCache.get(color);
  if (!sprite) {
    const [c, s] = makeCanvas(128, 128);
    const grad = s.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [stop, a] of [[0, 1], [.2, .6], [.45, .22], [.75, .05], [1, 0]]) grad.addColorStop(stop, tint(color, a));
    s.fillStyle = grad;
    s.fillRect(0, 0, 128, 128);
    glowCache.set(color, sprite = c);
  }
  g.globalAlpha = Math.min(1, alpha);
  g.drawImage(sprite, x - r, y - r, r * 2, r * 2);
  g.globalAlpha = 1;
}

// Closed, rounded curve through a list of [x, y] points.
function smoothPath(points) {
  const path = new Path2D();
  const n = points.length;
  const last = points[n - 1];
  path.moveTo((last[0] + points[0][0]) / 2, (last[1] + points[0][1]) / 2);
  for (let i = 0; i < n; i++) {
    const p = points[i], q = points[(i + 1) % n];
    path.quadraticCurveTo(p[0], p[1], (p[0] + q[0]) / 2, (p[1] + q[1]) / 2);
  }
  path.closePath();
  return path;
}

/* ==========================================================================
   Stage: sizes, and the shape of the pond
   ========================================================================== */
const pondCanvas = $("pond"), skyCanvas = $("sky");
const pond = pondCanvas.getContext("2d"), sky = skyCanvas.getContext("2d");
let W = 0, H = 0, DPR = 1, U = 1;   // U scales everything drawn, by screen area
const EDGE = 4;                     // squareness of the pond outline

const pondRadii = () => [W / 2 - 14 * U, H / 2 - 16 * U];

// 0 at the centre of the pond, 1 at the shoreline.
function shoreDistance(x, y) {
  const [rx, ry] = pondRadii();
  return (Math.abs((x - W / 2) / rx) ** EDGE + Math.abs((y - H / 2) / ry) ** EDGE) ** (1 / EDGE);
}
// Point in direction `a`, at `rho` of the way to the shore.
function pondPoint(a, rho) {
  const [rx, ry] = pondRadii();
  const c = Math.cos(a), s = Math.sin(a);
  const k = rho / (Math.abs(c) ** EDGE + Math.abs(s) ** EDGE) ** (1 / EDGE);
  return [W / 2 + rx * c * k, H / 2 + ry * s * k];
}
const moonSpot = () => [W * .7, H * .24, 58 * U];

/* ==========================================================================
   Painted scenery (rendered once per size)
   ========================================================================== */
let bedLayer, bankLayer, moonSprite, causticTile, pads = [], petals = [], fireflies = [], glints = [];

function shorePath(rho = 1) {
  const points = [];
  for (let i = 0; i < 110; i++) {
    const a = i / 110 * TAU;
    points.push(pondPoint(a, rho + .012 * Math.sin(a * 5 + 1) + .009 * Math.sin(a * 11 + 2) + .006 * Math.sin(a * 19)));
  }
  return smoothPath(points);
}

function paintBed() {
  const r = seeded(7);
  const [c, g] = makeCanvas(W, H, DPR);
  const [mx, my] = moonSpot();
  const water = g.createRadialGradient(mx, my, 0, mx, my, Math.hypot(W, H) * .85);
  water.addColorStop(0, mix(THEME.waterMid, THEME.waterLight, .55));
  water.addColorStop(.32, THEME.waterMid);
  water.addColorStop(.72, mix(THEME.waterMid, THEME.waterDeep, .65));
  water.addColorStop(1, THEME.waterDeep);
  g.fillStyle = water;
  g.fillRect(0, 0, W, H);

  // Gouache-like washes of colour.
  for (let i = 0; i < 46; i++) {
    drawGlow(g, i % 3 ? THEME.waterLight : THEME.waterDeep, r(0, W), r(0, H), r(90, 260) * U, r(.05, .17));
  }
  // Pebbles, thicker toward the shore.
  for (let i = 0; i < 150; i++) {
    const [x, y] = pondPoint(r(0, TAU), 1 - r() ** 2 * .5);
    const s = r(4, 15) * U;
    g.save();
    g.translate(x, y);
    g.rotate(r(0, TAU));
    g.fillStyle = tint(THEME.waterDeep, .2);
    g.beginPath(); g.ellipse(2 * U, 3 * U, s, s * .7, 0, 0, TAU); g.fill();
    g.fillStyle = tint(i % 4 ? THEME.waterLight : THEME.moon, r(.05, .15));
    g.beginPath(); g.ellipse(0, 0, s, s * .7, 0, 0, TAU); g.fill();
    g.restore();
  }
  // Water weed.
  g.lineCap = "round";
  for (let i = 0; i < 16; i++) {
    const a = r(0, TAU), [x, y] = pondPoint(a, r(.84, 1));
    for (let j = 0; j < 6; j++) {
      const b = a + Math.PI + r(-.8, .8), len = r(24, 62) * U, bend = r(-.6, .6);
      g.strokeStyle = tint(THEME.lily, r(.1, .24));
      g.lineWidth = r(2, 5) * U;
      g.beginPath(); g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(b + bend) * len * .6, y + Math.sin(b + bend) * len * .6, x + Math.cos(b) * len, y + Math.sin(b) * len);
      g.stroke();
    }
  }
  return c;
}

function paintBank() {
  const r = seeded(21);
  const [c, g] = makeCanvas(W, H, DPR);
  const shore = shorePath();
  const land = new Path2D();
  land.rect(-20, -20, W + 40, H + 40);
  land.addPath(shore);

  for (const [width, a] of [[54, .12], [30, .16], [13, .25]]) {
    g.strokeStyle = tint(THEME.waterDeep, a);
    g.lineWidth = width * U;
    g.stroke(shore);
  }
  const soil = g.createLinearGradient(W, 0, 0, H);
  soil.addColorStop(0, mix(THEME.bank, THEME.lily, .35));
  soil.addColorStop(.5, THEME.bank);
  soil.addColorStop(1, mix(THEME.bank, THEME.waterDeep, .55));
  g.fillStyle = soil;
  g.fill(land, "evenodd");
  g.save();
  g.clip(land, "evenodd");
  for (let i = 0; i < 90; i++) {
    const [x, y] = pondPoint(r(0, TAU), r(1, 1.2));
    drawGlow(g, i % 2 ? THEME.lily : THEME.waterDeep, x, y, r(14, 46) * U, r(.15, .4));
  }
  g.restore();
  g.strokeStyle = tint(THEME.moon, .22);
  g.lineWidth = 1.4 * U;
  g.stroke(shore);

  // Stones sitting on the waterline, lit from the moon's side.
  const stones = Math.round((W + H) / (30 * U));
  for (let i = 0; i < stones; i++) {
    const [x, y] = pondPoint((i + r(-.4, .4)) / stones * TAU, r(1, 1.045));
    const s = r(7, 23) * U, squash = r(.65, .9), turn = r(0, TAU);
    const outline = Array.from({ length: 8 }, (_, k) => {
      const a = k / 8 * TAU, d = s * r(.92, 1.18);
      return [Math.cos(a) * d, Math.sin(a) * d * squash];
    });
    g.save();
    g.translate(x, y);
    g.fillStyle = tint(THEME.waterDeep, .4);
    g.beginPath(); g.ellipse(-3 * U, 5 * U, s * 1.1, s * .9, 0, 0, TAU); g.fill();
    const light = g.createRadialGradient(s * .4, -s * .5, 0, 0, 0, s * 1.3);
    light.addColorStop(0, mix("#8fa0ad", THEME.moon, .3));
    light.addColorStop(.6, mix("#55687a", THEME.waterMid, .4));
    light.addColorStop(1, mix("#33465a", THEME.waterDeep, .5));
    g.fillStyle = light;
    g.rotate(turn * .12);
    g.fill(smoothPath(outline));
    if (i % 3 === 0) drawGlow(g, THEME.lily, -s * .3, s * .1, s * .8, .55);
    g.restore();
  }
  // Grass leaning over the water.
  g.lineCap = "round";
  for (let i = 0; i < 64; i++) {
    const a = r(0, TAU), [x, y] = pondPoint(a, r(1.03, 1.1));
    const inward = Math.atan2(H / 2 - y, W / 2 - x);
    for (let j = 0; j < 8; j++) {
      const b = inward + r(-1.1, 1.1), len = r(12, 34) * U, bend = r(-.5, .5);
      g.strokeStyle = mix(THEME.bank, j % 3 ? THEME.lily : THEME.moon, r(.2, .6));
      g.lineWidth = r(1.2, 2.8) * U;
      g.beginPath(); g.moveTo(x, y);
      g.quadraticCurveTo(x + Math.cos(b + bend) * len * .6, y + Math.sin(b + bend) * len * .6, x + Math.cos(b) * len, y + Math.sin(b) * len);
      g.stroke();
    }
    if (i % 4 === 0) {
      for (let k = 0; k < 5; k++) {
        g.fillStyle = i % 8 ? THEME.lotus : THEME.moon;
        g.beginPath(); g.arc(x + Math.cos(k / 5 * TAU) * 2.6 * U, y + Math.sin(k / 5 * TAU) * 2.6 * U, 2 * U, 0, TAU); g.fill();
      }
      g.fillStyle = THEME.lantern;
      g.beginPath(); g.arc(x, y, 1.5 * U, 0, TAU); g.fill();
    }
  }
  const shade = g.createRadialGradient(W * .56, H * .42, Math.min(W, H) * .35, W / 2, H / 2, Math.hypot(W, H) * .6);
  shade.addColorStop(0, tint(THEME.waterDeep, 0));
  shade.addColorStop(1, tint(THEME.waterDeep, .6));
  g.fillStyle = shade;
  g.fillRect(0, 0, W, H);
  return c;
}

function paintMoon(radius) {
  const size = radius * 2 + 8;
  const [c, g] = makeCanvas(size, size, DPR);
  const m = size / 2;
  const grad = g.createRadialGradient(m, m, 0, m, m, radius);
  grad.addColorStop(0, tint(THEME.moon, 1));
  grad.addColorStop(.86, tint(THEME.moon, .92));
  grad.addColorStop(1, tint(THEME.moon, 0));
  g.fillStyle = grad;
  g.beginPath(); g.arc(m, m, radius, 0, TAU); g.fill();
  for (const [x, y, s] of [[-.3, -.25, .26], [.2, -.4, .14], [.3, .15, .3], [-.25, .35, .18], [-.55, .1, .12]]) {
    drawGlow(g, mix(THEME.moon, THEME.waterMid, .45), m + x * radius, m + y * radius, s * radius * 1.5, .5);
  }
  return c;
}

// Tileable web of light: bright where two cells of random points meet.
function paintCaustics() {
  const size = 256, r = seeded(5);
  const dots = Array.from({ length: 20 }, () => [r(0, size), r(0, size)]);
  const [c, g] = makeCanvas(size, size);
  const image = g.createImageData(size, size);
  const [R, G, B] = rgbOf(mix(THEME.moon, THEME.waterLight, .35));
  const k = TAU / size;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const px = x + 9 * Math.sin(y * k * 3) + 5 * Math.sin((x + y) * k * 5);
    const py = y + 9 * Math.sin(x * k * 2 + 1) + 5 * Math.sin((x - y) * k * 4);
    let near = 1e9, next = 1e9;
    for (const [dx, dy] of dots) {
      let ax = Math.abs(px - dx) % size, ay = Math.abs(py - dy) % size;
      ax = Math.min(ax, size - ax); ay = Math.min(ay, size - ay);
      const d = Math.sqrt(ax * ax + ay * ay);
      if (d < near) { next = near; near = d; } else if (d < next) next = d;
    }
    const line = clamp(1 - (next - near) / 15, 0, 1);
    const i = (y * size + x) * 4;
    image.data[i] = R; image.data[i + 1] = G; image.data[i + 2] = B;
    image.data[i + 3] = 255 * line ** 2.4;
  }
  g.putImageData(image, 0, 0);
  return pond.createPattern(c, "repeat");
}

function paintPad(radius, seed) {
  const r = seeded(seed), size = radius * 2.3;
  const [c, g] = makeCanvas(size, size, DPR);
  g.translate(size / 2, size / 2);
  const gap = r(.16, .3);
  const edge = [[radius * .1, 0]];
  for (let i = 0; i <= 30; i++) {
    const a = lerp(gap, TAU - gap, i / 30);
    const d = radius * (1 + .025 * Math.sin(a * 7 + seed) + r(-.01, .01));
    edge.push([Math.cos(a) * d, Math.sin(a) * d]);
  }
  const leaf = smoothPath(edge);
  const color = mix(THEME.lily, THEME.waterMid, r(0, .3));
  const grad = g.createRadialGradient(radius * .3, -radius * .35, 0, 0, 0, radius * 1.1);
  grad.addColorStop(0, mix(color, THEME.moon, .32));
  grad.addColorStop(.55, color);
  grad.addColorStop(1, mix(color, THEME.waterDeep, .42));
  g.fillStyle = grad;
  g.fill(leaf);
  g.save();
  g.clip(leaf);
  for (let i = 0; i < 7; i++) drawGlow(g, i % 2 ? THEME.moon : THEME.waterDeep, r(-1, 1) * radius, r(-1, 1) * radius, r(.3, .7) * radius, .12);
  g.lineCap = "round";
  g.strokeStyle = tint(mix(color, THEME.moon, .5), .5);
  for (let i = 0; i < 13; i++) {
    const a = lerp(gap, TAU - gap, (i + .5) / 13);
    g.lineWidth = radius * .022;
    g.beginPath(); g.moveTo(Math.cos(a) * radius * .08, Math.sin(a) * radius * .08);
    g.quadraticCurveTo(Math.cos(a + .1) * radius * .5, Math.sin(a + .1) * radius * .5, Math.cos(a) * radius * .9, Math.sin(a) * radius * .9);
    g.stroke();
  }
  g.restore();
  g.strokeStyle = tint(THEME.moon, .38);
  g.lineWidth = Math.max(1, radius * .025);
  g.stroke(leaf);
  return c;
}

function petalShape(g, length, width) {
  g.beginPath();
  g.moveTo(0, 0);
  g.bezierCurveTo(length * .3, -width, length * .8, -width * .8, length, 0);
  g.bezierCurveTo(length * .8, width * .8, length * .3, width, 0, 0);
}

function paintLotus(radius) {
  const size = radius * 2.4;
  const [c, g] = makeCanvas(size, size, DPR);
  g.translate(size / 2, size / 2);
  drawGlow(g, THEME.lotus, 0, 0, radius * 1.2, .5);
  for (const [n, len, wide, turn, pale] of [[9, 1, .27, 0, .1], [8, .8, .25, .3, .35], [6, .55, .2, .1, .62]]) {
    for (let i = 0; i < n; i++) {
      g.save();
      g.rotate(i / n * TAU + turn);
      const grad = g.createLinearGradient(0, 0, radius * len, 0);
      grad.addColorStop(0, mix(THEME.lotus, "#fff", .85));
      grad.addColorStop(.6, mix(THEME.lotus, "#fff", pale));
      grad.addColorStop(1, mix(THEME.lotus, "#d8547f", .3 - pale * .3));
      g.fillStyle = grad;
      petalShape(g, radius * len, radius * wide);
      g.fill();
      g.strokeStyle = tint("#b8456f", .25);
      g.lineWidth = Math.max(.6, radius * .015);
      g.stroke();
      g.restore();
    }
  }
  drawGlow(g, THEME.lantern, 0, 0, radius * .42, .9);
  g.fillStyle = mix(THEME.lantern, THEME.moon, .5);
  g.beginPath(); g.arc(0, 0, radius * .13, 0, TAU); g.fill();
  return c;
}

function layoutFloaters() {
  const r = seeded(33);
  pads = [];
  // Clusters hug the shore and leave open water in the middle.
  const clusters = [
    { a: .68, rho: .8, size: 60, extra: 3, lotus: true },
    { a: 2.45, rho: .82, size: 48, extra: 2, lotus: true },
    { a: 3.92, rho: .79, size: 56, extra: 3, lotus: true },
    { a: 5.75, rho: .93, size: 30, extra: 1 },
  ];
  if (W > 900) clusters.push({ a: 1.62, rho: .9, size: 38, extra: 1 }, { a: 4.95, rho: .9, size: 34, extra: 1 });
  for (const cluster of clusters) {
    const [cx, cy] = pondPoint(cluster.a, cluster.rho);
    const start = r(0, TAU);
    for (let i = 0; i <= cluster.extra; i++) {
      const radius = cluster.size * U * (i ? r(.42, .66) : 1);
      const away = i ? (cluster.size * U + radius) * r(.92, 1.05) : 0;
      const a = start + i * 1.75;
      const x = cx + Math.cos(a) * away, y = cy + Math.sin(a) * away;
      pads.push({
        x, y, homeX: x, homeY: y, vx: 0, vy: 0, radius, turn: r(0, TAU), phase: r(0, TAU),
        sprite: paintPad(radius, 50 + pads.length),
        lotus: cluster.lotus && !i ? paintLotus(radius * .72) : null,
      });
    }
  }
  petals = Array.from({ length: 15 }, () => {
    const [x, y] = pondPoint(r(0, TAU), Math.sqrt(r()) * .88);
    return { x, y, vx: 0, vy: 0, turn: r(0, TAU), spin: r(-.12, .12), size: r(10, 17) * U, phase: r(0, TAU), pale: r(0, .6) };
  });
  fireflies = Array.from({ length: 15 }, () => ({ x: r(0, W), y: r(0, H), phase: r(0, TAU), pace: r(.5, 1.2) }));
  const [mx, my, mr] = moonSpot();
  glints = Array.from({ length: 46 }, () => {
    const spread = r() ** 1.5;
    return { x: mx + r(-1, 1) * (mr + spread * W * .35), y: my + r(-.6, 1) * (mr + spread * H * .5), phase: r(0, TAU), pace: r(.8, 2), len: r(5, 17) * U };
  }).filter(p => shoreDistance(p.x, p.y) < .95);
}

/* ==========================================================================
   Fish. Koi and memory fish share one body: a head that steers, and a chain
   of joints that follows it with a travelling wave.
   ========================================================================== */
const BODY_PROFILE = [[0, .3], [.05, .6], [.16, .9], [.32, 1], [.5, .87], [.7, .56], [.88, .29], [1, .18]];
function profile(t) {
  for (let i = 1; i < BODY_PROFILE.length; i++) {
    const [t1, w1] = BODY_PROFILE[i];
    if (t <= t1) {
      const [t0, w0] = BODY_PROFILE[i - 1];
      return lerp(w0, w1, (t - t0) / (t1 - t0));
    }
  }
  return .18;
}

class Fish {
  constructor(options) {
    Object.assign(this, options);             // koi, colors, index
    this.body = this.koi ? 12 : 7;
    this.tail = this.koi ? 6 : 4;
    const [x, y] = this.koi
      ? pondPoint((this.index + rand(.1, .5)) / CONFIG.koiCount * TAU, .5)
      : pondPoint(rand(0, TAU), rand(.15, .7));
    this.x = x; this.y = y;
    this.angle = rand(0, TAU);
    this.spin = 0; this.scare = 0; this.flee = 0;
    this.seed = rand(0, 100); this.phase = rand(0, TAU);
    this.pace = rand(.85, 1.15);
    this.resize();
    this.joints = Array.from({ length: this.body + this.tail + 1 }, (_, i) =>
      [x - Math.cos(this.angle) * i * this.step, y - Math.sin(this.angle) * i * this.step]);
    // Colour patches: [position along body, sideways offset, size, colour key]
    this.marks = this.koi && [
      [.1, rand(-.2, .2), rand(.55, .75), "patch"], [rand(.32, .4), rand(-.5, .5), rand(.75, 1), "patch"],
      [rand(.62, .7), rand(-.4, .4), rand(.5, .7), "patch"], [rand(.22, .3), rand(-.8, .8), .3, "spot"],
      [rand(.48, .55), rand(-.8, .8), .36, "spot"], [rand(.76, .84), rand(-.5, .5), .26, "spot"],
    ];
  }

  resize() {
    // With many memories the small fish shrink a little, so the pond stays readable.
    this.length = this.koi ? 205 * U * this.pace : Math.max(40, 62 * U) * clamp(Math.sqrt(16 / TOTAL), .68, 1);
    this.step = this.length / (this.body + this.tail);
    this.speed = (this.koi ? 34 : 30) * Math.sqrt(U) * this.pace;
  }

  startle(x, y, reach) {
    const [cx, cy] = this.joints[2];
    const d = Math.hypot(cx - x, cy - y);
    if (d > reach) return;
    this.flee = Math.atan2(cy - y, cx - x);
    this.scare = Math.max(this.scare, 1 - d / reach * .7);
  }

  update(dt, t) {
    let turn = Math.sin(t * .37 * this.pace + this.seed) * .45 + Math.sin(t * .83 + this.seed * 2.3) * .3;
    const edge = shoreDistance(this.x, this.y), limit = this.koi ? .58 : .7;
    if (this.scare > 0) {
      turn += angleDiff(this.flee, this.angle) * 5 * this.scare;
      this.scare = Math.max(0, this.scare - dt / 1.3);
    }
    if (edge > limit) turn += angleDiff(Math.atan2(H / 2 - this.y, W / 2 - this.x), this.angle) * (edge - limit) * 9;
    if (!this.koi) for (const other of memoryFish) {
      if (other === this) continue;
      const dx = this.x - other.x, dy = this.y - other.y, d = Math.hypot(dx, dy);
      if (d < this.length * 1.5) turn += angleDiff(Math.atan2(dy, dx), this.angle) * .7 * (1 - d / (this.length * 1.5));
    }
    const maxSpin = (this.koi ? .95 : 1.7) * (1 + this.scare * 1.8);
    this.spin += (clamp(turn, -maxSpin, maxSpin) - this.spin) * Math.min(1, dt * 4);
    this.angle += this.spin * dt;

    const speed = this.speed * (1 + .22 * Math.sin(t * .6 + this.seed) + this.scare * 2.6);
    this.x += Math.cos(this.angle) * speed * dt;
    this.y += Math.sin(this.angle) * speed * dt;
    if (edge > .96) {
      this.x += (W / 2 - this.x) * dt * .5;
      this.y += (H / 2 - this.y) * dt * .5;
    }
    this.phase += dt * (this.koi ? 3 : 6) * (1 + this.scare * 1.8);

    // Each joint trails the one ahead, with a limit on how sharply it can bend.
    let ahead = this.angle;
    this.joints[0] = [this.x, this.y];
    for (let i = 1; i < this.joints.length; i++) {
      const [px, py] = this.joints[i - 1], [x, y] = this.joints[i];
      const a = ahead + clamp(angleDiff(Math.atan2(py - y, px - x), ahead), -.32, .32);
      this.joints[i] = [px - Math.cos(a) * this.step, py - Math.sin(a) * this.step];
      ahead = a;
    }
  }

  // Works out this frame's curves; called once before shadow and body are drawn.
  pose() {
    const n = this.joints.length, L = this.length;
    const spine = [], normals = [];
    for (let i = 0; i < n; i++) {
      const p = this.joints[i], a = this.joints[Math.max(0, i - 1)], b = this.joints[Math.min(n - 1, i + 1)];
      const d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
      const nx = -(a[1] - b[1]) / d, ny = (a[0] - b[0]) / d;
      const u = i / (n - 1);
      const wave = Math.sin(this.phase - u * 5.2) * L * (.006 + .062 * u ** 1.7) * (1 + this.scare * .5);
      spine.push([p[0] + nx * wave, p[1] + ny * wave]);
      normals.push([nx, ny]);
    }
    this.spine = spine; this.normals = normals;
    this.girth = L * (this.koi ? .098 : .115);

    const left = [], right = [];
    for (let i = 0; i <= this.body; i++) {
      const w = this.girth * profile(i / this.body);
      left.push(this.at(i, w)); right.push(this.at(i, -w));
    }
    const nose = [this.x + Math.cos(this.angle) * L * .022, this.y + Math.sin(this.angle) * L * .022];
    this.bodyPath = smoothPath([nose, ...left, ...right.reverse()]);

    const flare = L * .115 * (1 + .14 * Math.sin(this.phase * .5));
    const up = [], down = [];
    for (let k = 0; k <= this.tail; k++) {
      const w = this.girth * .16 + flare * (k / this.tail) ** .85;
      up.push(this.at(this.body - 1 + k * (this.tail + 1) / this.tail, w));
      down.push(this.at(this.body - 1 + k * (this.tail + 1) / this.tail, -w));
    }
    const notch = this.at(this.body + this.tail * .45, 0);
    this.tailPath = smoothPath([...up, up[this.tail], notch, down[this.tail], ...down.reverse()]);
  }

  // Point at (fractional) joint i, offset sideways.
  at(i, side) {
    const lo = Math.min(Math.floor(i), this.spine.length - 1), hi = Math.min(lo + 1, this.spine.length - 1), f = i - lo;
    const a = this.spine[lo], b = this.spine[hi], n = this.normals[lo], m = this.normals[hi];
    return [lerp(a[0], b[0], f) + lerp(n[0], m[0], f) * side, lerp(a[1], b[1], f) + lerp(n[1], m[1], f) * side];
  }

  drawShadow(g) {
    g.save();
    g.translate(-9 * U, (this.koi ? 17 : 9) * U);
    g.fillStyle = g.strokeStyle = tint(THEME.waterDeep, .22);
    g.lineWidth = 7 * U;
    g.stroke(this.bodyPath);
    g.fill(this.bodyPath);
    g.fill(this.tailPath);
    g.restore();
  }

  drawFin(g, joint, side, length, width, sweep, color) {
    const [x, y] = this.at(joint, side * this.girth * profile(joint / this.body) * .75);
    const [hx, hy] = this.spine[Math.floor(joint)], [tx, ty] = this.spine[Math.floor(joint) + 1];
    g.save();
    g.translate(x, y);
    g.rotate(Math.atan2(ty - hy, tx - hx) - side * sweep);
    g.fillStyle = color;
    petalShape(g, length, width);
    g.fill();
    g.restore();
  }

  draw(g, t) {
    const L = this.length, c = this.colors, flap = Math.sin(this.phase * .55) * .16;
    if (!this.koi) {
      const pulse = .8 + .2 * Math.sin(t * 2 + this.seed);
      const [gx, gy] = this.spine[3];
      g.globalCompositeOperation = "lighter";
      drawGlow(g, c.base, gx, gy, L * 1.05, .5 * pulse);
      drawGlow(g, c.base, gx, gy, L * .5, .5 * pulse);
      g.globalCompositeOperation = "source-over";
    }
    const film = tint(mix(c.base, "#fff", .4), this.koi ? .55 : .7);

    // Tail, with fine rays.
    g.fillStyle = film;
    g.fill(this.tailPath);
    if (this.koi) {
      g.strokeStyle = tint(c.patch, .38);
      g.lineWidth = Math.max(.6, L * .005);
      for (let k = -3; k <= 3; k++) {
        g.beginPath(); g.moveTo(...this.at(this.body, 0));
        g.quadraticCurveTo(...this.at(this.body + 2, k * L * .013), ...this.at(this.body + this.tail * (.5 + Math.abs(k) * .13), k * L * .03));
        g.stroke();
      }
      this.drawFin(g, 6.4, 1, L * .1, L * .026, .55 + flap, film);
      this.drawFin(g, 6.4, -1, L * .1, L * .026, .55 - flap, film);
    }
    const reach = this.koi ? .175 : .2, joint = this.body * .27;
    this.drawFin(g, joint, 1, L * reach, L * .058, .85 + flap, film);
    this.drawFin(g, joint, -1, L * reach, L * .058, .85 - flap, film);

    g.fillStyle = this.koi ? c.base : mix(c.base, "#fff", .45);
    g.fill(this.bodyPath);

    if (this.koi) {
      g.save();
      g.clip(this.bodyPath);
      for (const [pos, side, size, key] of this.marks) {
        const [x, y] = this.at(pos * this.body, side * this.girth);
        const s = size * this.girth;
        const a = Math.atan2(this.normals[1][1], this.normals[1][0]);
        g.fillStyle = c[key];
        g.beginPath(); g.ellipse(x, y, s, s * 1.25, a, 0, TAU); g.fill();
        g.beginPath(); g.arc(x + s * .7, y + s * .5, s * .55, 0, TAU); g.fill();
      }
      g.strokeStyle = tint(THEME.waterDeep, .16);   // rounds the flanks
      g.lineWidth = this.girth * .55;
      g.stroke(this.bodyPath);
      g.restore();
      // Back fin and sheen along the spine.
      g.lineCap = "round";
      g.strokeStyle = "rgba(255,255,255,.42)";
      g.lineWidth = this.girth * .16;
      g.beginPath(); g.moveTo(...this.at(3.2, 0));
      for (let i = 4; i <= 8; i++) g.lineTo(...this.at(i, 0));
      g.stroke();
      g.strokeStyle = tint(c.base, .8);             // whiskers
      g.lineWidth = Math.max(.7, L * .006);
      for (const s of [1, -1]) {
        const [x, y] = this.at(0, s * this.girth * .3), a = this.angle + s * .75;
        g.beginPath(); g.moveTo(x, y);
        g.quadraticCurveTo(x + Math.cos(a) * L * .04, y + Math.sin(a) * L * .04, x + Math.cos(a + s * .7) * L * .055, y + Math.sin(a + s * .7) * L * .055);
        g.stroke();
      }
    }
    g.fillStyle = "#252438";
    for (const s of [1, -1]) {
      const [x, y] = this.at(this.koi ? .95 : .8, s * this.girth * .6);
      g.beginPath(); g.arc(x, y, Math.max(1.1, L * (this.koi ? .011 : .022)), 0, TAU); g.fill();
    }
  }

  distanceTo(x, y) {
    return Math.min(...this.joints.map(p => Math.hypot(p[0] - x, p[1] - y)));
  }
}

/* ==========================================================================
   Pond state and interaction
   ========================================================================== */
let koi = [], memoryFish = [], ripples = [], particles = [];
let caught = 0, busy = false, inFinale = false, nextDrip = 3;

function stockPond() {
  koi = Array.from({ length: CONFIG.koiCount }, (_, i) => new Fish({ koi: true, index: i, colors: THEME.koi[i % THEME.koi.length] }));
  memoryFish = MEMORIES.map((_, index) => new Fish({ koi: false, index, colors: { base: THEME.memoryFish[index % THEME.memoryFish.length] } }));
  caught = 0;
  updateCount();
}

function updateCount() {
  $("count").textContent = `${caught} / ${TOTAL}`;
}

function addRipple(x, y, strength = 1) {
  ripples.push({ x, y, age: 0, life: 2.4, reach: 150 * U * (.5 + strength * .5), strength });
  if (ripples.length > 14) ripples.shift();
}

function tapPond(x, y) {
  $("intro").classList.add("gone");
  if (inFinale) return;
  if (!busy) {
    let best = null, bestDistance = 1e9;
    for (const fish of memoryFish) {
      const d = fish.distanceTo(x, y);
      if (d < bestDistance) { best = fish; bestDistance = d; }
    }
    if (best && bestDistance < 26) return catchFish(best);
  }
  addRipple(x, y);
  for (const fish of [...koi, ...memoryFish]) fish.startle(x, y, 150 * U);
}

function catchFish(fish) {
  busy = true;
  $("intro").classList.add("gone");
  const [x, y] = fish.joints[2], color = fish.colors.base;
  memoryFish.splice(memoryFish.indexOf(fish), 1);
  const memory = MEMORIES[CONFIG.revealInOrder ? caught : fish.index];
  photoOf(memory);
  sound.chime(caught / Math.max(1, TOTAL - 1));
  caught++;
  updateCount();
  $("hud").classList.remove("bump");
  void $("hud").offsetWidth;                   // restarts the animation
  $("hud").classList.add("bump");

  addRipple(x, y, 1.3);
  for (const other of [...koi, ...memoryFish]) other.startle(x, y, 120 * U);
  particles.push({ kind: "flash", x, y, vx: 0, vy: 0, age: 0, life: .6, size: 80 * U, color });
  for (let i = 0; i < 34; i++) {
    const a = rand(0, TAU), v = rand(40, 210) * Math.sqrt(U), drop = i % 2;
    particles.push({
      kind: drop ? "drop" : "spark", x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - (drop ? 40 : 0),
      age: 0, life: rand(.6, 1.25), size: drop ? rand(2, 5) : rand(5, 12), color: i % 3 ? color : THEME.moon, turn: rand(0, TAU),
    });
  }
  setTimeout(() => openMemory(memory), 750);
}

function drawPond(t, dt) {
  const g = pond;
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.drawImage(bedLayer, 0, 0, W, H);

  // Shadows on the pond floor.
  g.fillStyle = tint(THEME.waterDeep, .32);
  for (const p of pads) { g.beginPath(); g.arc(p.x - 11 * U, p.y + 17 * U, p.radius * .98, 0, TAU); g.fill(); }
  const everyone = [...koi, ...memoryFish];
  for (const fish of everyone) { fish.update(dt, t); fish.pose(); fish.drawShadow(g); }
  for (const fish of everyone) fish.draw(g, t);

  // Two sheets of light sliding over each other make the shimmer.
  g.globalCompositeOperation = "lighter";
  const flow = CALM ? t * .25 : t;
  for (const [scale, dx, dy, a] of [[1.5, 7, 4, .13], [2.3, -5, 6, .1]]) {
    g.save();
    g.globalAlpha = a * (.85 + .15 * Math.sin(t * .7 + scale));
    causticTile.setTransform(new DOMMatrix().translate(flow * dx + 12 * Math.sin(t * .3), flow * dy).scale(scale * Math.max(.75, U)));
    g.fillStyle = causticTile;
    g.fillRect(0, 0, W, H);
    g.restore();
  }
  drawGlow(g, THEME.moon, moonSpot()[0], moonSpot()[1], moonSpot()[2] * 4.4, .26);
  g.globalCompositeOperation = "source-over";
  drawMoonReflection(g, t);

  drawRipples(g, dt);
  drawFloaters(g, t, dt);

  g.globalCompositeOperation = "lighter";
  for (const fish of memoryFish) drawGlow(g, fish.colors.base, ...fish.spine[3], fish.length * .7, .2);   // shows through lily pads
  g.globalCompositeOperation = "source-over";
  g.drawImage(bankLayer, 0, 0, W, H);

  g.globalCompositeOperation = "lighter";
  for (const f of fireflies) {
    const x = f.x + Math.sin(t * .21 * f.pace + f.phase) * 60 * U, y = f.y + Math.cos(t * .27 * f.pace + f.phase * 2) * 50 * U;
    const glow = Math.max(0, Math.sin(t * f.pace + f.phase));
    drawGlow(g, "#e6ff9e", x, y, 15 * U, glow * .75);
    drawGlow(g, "#ffffff", x, y, 4 * U, glow);
  }
  g.globalCompositeOperation = "source-over";
  drawParticles(g, dt);
}

function drawMoonReflection(g, t) {
  const [x, y, r] = moonSpot();
  // The disc is cut into thin strips that sway, as on moving water.
  const size = r * 2 + 8, strip = 3;
  let stir = 1;
  for (const w of ripples) {
    const d = Math.hypot(w.x - x, w.y - y);
    if (d < w.reach + r) stir += 2.2 * (1 - w.age / w.life) * w.strength;
  }
  g.globalAlpha = .82;
  for (let s = 0; s < size; s += strip) {
    const sway = (Math.sin(s * .16 / U + t * 1.5) * 1.8 + Math.sin(s * .37 / U - t * 2.1) * 1.1) * U * (.6 + s / size) * stir;
    g.drawImage(moonSprite, 0, s * DPR, moonSprite.width, strip * DPR, x - size / 2 + sway, y - size / 2 + s, size, strip);
  }
  g.lineCap = "round";
  g.lineWidth = 1.5 * U;
  g.strokeStyle = THEME.moon;
  for (const p of glints) {
    const a = Math.sin(t * p.pace + p.phase);
    if (a <= 0) continue;
    g.globalAlpha = a * .55;
    g.beginPath(); g.moveTo(p.x - p.len * a, p.y);
    g.quadraticCurveTo(p.x, p.y - 1.5 * U, p.x + p.len * a, p.y);
    g.stroke();
  }
  g.globalAlpha = 1;
}

function drawRipples(g, dt) {
  for (const w of ripples) {
    w.age += dt;
    for (let ring = 0; ring < 3; ring++) {
      const p = w.age / w.life - ring * .13;
      if (p <= 0 || p >= 1) continue;
      const r = w.reach * (1 - (1 - p) ** 2), fade = (1 - p) ** 1.6 * w.strength * (1 - ring * .22);
      g.lineWidth = lerp(3.4, 1, p) * U;
      g.strokeStyle = tint(THEME.waterDeep, Math.min(1, fade * .4));
      g.beginPath(); g.arc(w.x, w.y + 2.5 * U, r, 0, TAU); g.stroke();
      g.strokeStyle = tint(THEME.moon, Math.min(1, fade * .65));
      g.beginPath(); g.arc(w.x, w.y, r, 0, TAU); g.stroke();
    }
  }
  ripples = ripples.filter(w => w.age < w.life * 1.3);
}

// Pads and petals get a nudge as a ripple's front passes under them.
function pushByRipples(item, dt, force) {
  for (const w of ripples) {
    const p = Math.min(1, w.age / w.life), front = w.reach * (1 - (1 - p) ** 2);
    const dx = item.x - w.x, dy = item.y - w.y, d = Math.hypot(dx, dy) || 1;
    if (Math.abs(d - front) < 22 * U) {
      const k = force * (1 - p) * w.strength * dt / d;
      item.vx += dx * k; item.vy += dy * k;
    }
  }
}

function drawFloaters(g, t, dt) {
  for (const p of petals) {
    pushByRipples(p, dt, 260);
    p.vx += Math.sin(t * .13 + p.phase) * dt * 2.4; p.vy += Math.cos(t * .11 + p.phase * 1.7) * dt * 2.4;
    if (shoreDistance(p.x, p.y) > .9) { p.vx += (W / 2 - p.x) * dt * .06; p.vy += (H / 2 - p.y) * dt * .06; }
    p.vx *= 1 - dt * .4; p.vy *= 1 - dt * .4;
    p.x += p.vx * dt; p.y += p.vy * dt;
    p.turn += p.spin * dt;
    g.save();
    g.translate(p.x, p.y);
    g.rotate(p.turn);
    g.translate(-p.size / 2, 0);
    g.fillStyle = tint(THEME.waterDeep, .28);
    g.save(); g.translate(-2 * U, 4 * U); petalShape(g, p.size, p.size * .42); g.fill(); g.restore();
    g.fillStyle = mix(THEME.lotus, "#fff", p.pale);
    petalShape(g, p.size, p.size * .42); g.fill();
    g.strokeStyle = "rgba(255,255,255,.5)";
    g.lineWidth = .8;
    g.beginPath(); g.moveTo(p.size * .15, 0); g.lineTo(p.size * .75, 0); g.stroke();
    g.restore();
  }
  for (const p of pads) {
    pushByRipples(p, dt, 150);
    p.vx += (p.homeX - p.x) * dt * 1.4; p.vy += (p.homeY - p.y) * dt * 1.4;
    p.vx *= 1 - dt * .9; p.vy *= 1 - dt * .9;
    p.x += p.vx * dt; p.y += p.vy * dt;
    const size = p.radius * 2.3 * (1 + .008 * Math.sin(t * .9 + p.phase));
    g.save();
    g.translate(p.x + Math.sin(t * .4 + p.phase) * 2 * U, p.y + Math.cos(t * .33 + p.phase) * 2 * U);
    g.rotate(p.turn + Math.sin(t * .22 + p.phase) * .05);
    g.drawImage(p.sprite, -size / 2, -size / 2, size, size);
    if (p.lotus) {
      const s = p.radius * .72 * 2.4;
      g.fillStyle = tint(THEME.waterDeep, .28);
      g.beginPath(); g.arc(-p.radius * .1, p.radius * .12, p.radius * .56, 0, TAU); g.fill();
      g.drawImage(p.lotus, -s / 2, -s / 2, s, s);
    }
    g.restore();
  }
}

function drawParticles(g, dt) {
  for (const p of particles) {
    p.age += dt;
    const left = 1 - p.age / p.life;
    if (left <= 0) continue;
    const drag = Math.exp(-2.4 * dt);
    p.vx *= drag; p.vy = p.vy * drag + (p.kind === "drop" ? 130 * dt : 0);
    p.x += p.vx * dt; p.y += p.vy * dt;
    if (p.kind === "flash") {
      g.globalCompositeOperation = "lighter";
      drawGlow(g, p.color, p.x, p.y, p.size * (1.7 - left), left);
      g.globalCompositeOperation = "source-over";
    } else if (p.kind === "drop") {
      g.globalAlpha = Math.min(1, left * 1.6);
      g.fillStyle = mix(p.color, "#dff6ff", .5);
      g.beginPath(); g.arc(p.x, p.y, p.size * (.4 + left * .6), 0, TAU); g.fill();
      g.fillStyle = "#fff";
      g.beginPath(); g.arc(p.x + p.size * .25, p.y - p.size * .25, p.size * .25, 0, TAU); g.fill();
    } else {
      const s = p.size * Math.sin(Math.min(1, left * 1.4) * Math.PI / 2);
      g.globalAlpha = Math.min(1, left * 1.5);
      g.fillStyle = p.color;
      g.save();
      g.translate(p.x, p.y);
      g.rotate(p.turn + p.age);
      g.beginPath();
      for (let k = 0; k < 8; k++) {
        const d = k % 2 ? s * .2 : s, a = k / 8 * TAU;
        g.lineTo(Math.cos(a) * d, Math.sin(a) * d);
      }
      g.fill();
      g.restore();
    }
    g.globalAlpha = 1;
  }
  particles = particles.filter(p => p.age < p.life);
}

/* ==========================================================================
   Finale: every memory becomes a lantern
   ========================================================================== */
let skyLayer, lanternSprite, lanterns = [], rockets = [], embers = [], nextRocket = 2.5;
const horizon = () => H * .84;

function paintSky() {
  const r = seeded(12);
  const [c, g] = makeCanvas(W, H, DPR);
  const line = horizon();
  const grad = g.createLinearGradient(0, 0, 0, line);
  grad.addColorStop(0, mix(THEME.waterDeep, "#120f33", .5));
  grad.addColorStop(.5, mix(THEME.waterMid, "#2f2c66", .5));
  grad.addColorStop(.85, mix(THEME.waterLight, "#6a5a96", .6));
  grad.addColorStop(1, mix(THEME.lantern, "#a06a90", .55));
  g.fillStyle = grad;
  g.fillRect(0, 0, W, line + 1);

  for (let i = 0; i < W * H / 4200; i++) {
    g.fillStyle = tint(THEME.moon, r(.25, .9));
    g.beginPath(); g.arc(r(0, W), r() ** 1.4 * line * .85, r(.4, 1.5), 0, TAU); g.fill();
  }
  const mr = 46 * U, mx = W * .8, my = H * .13;
  drawGlow(g, THEME.moon, mx, my, mr * 5, .4);
  g.drawImage(paintMoon(mr), mx - mr - 4, my - mr - 4, mr * 2 + 8, mr * 2 + 8);

  // Towering summer clouds: one silhouette of many puffs, then painted light.
  for (const [cx, base, scale, a] of [[.52, .85, .8, .45], [.06, .82, 1.15, .8], [.96, .82, 1.3, .85]]) {
    const [cloud, k] = makeCanvas(W, H, DPR);
    const top = base * H - 250 * U * scale, puffs = [];
    for (let i = 0; i < 80; i++) {
      const up = r() ** 1.5, wide = (1 - up * .82) * 230 * U * scale;
      puffs.push([cx * W + r(-1, 1) * wide, base * H - up * 200 * U * scale, r(22, 50) * U * scale * (1 - up * .3)]);
    }
    k.fillStyle = "#fff";
    for (const [x, y, s] of puffs) { k.beginPath(); k.arc(x, y, s, 0, TAU); k.fill(); }
    k.globalCompositeOperation = "source-atop";
    const body = k.createLinearGradient(0, top, 0, base * H);
    body.addColorStop(0, mix("#98a5d4", THEME.moon, .45));
    body.addColorStop(.5, "#7480b6");
    body.addColorStop(1, "#565f9c");
    k.fillStyle = body;
    k.fillRect(0, 0, W, H);
    puffs.sort((p, q) => p[1] - q[1]);
    for (const [x, y, s] of puffs) {       // each puff: soft shade below, moonlight on its shoulder
      drawGlow(k, "#59639f", x - s * .2, y + s * .5, s * 1.2, .3);
      drawGlow(k, mix("#b4c0e6", THEME.moon, .4), x + s * .2, y - s * .5, s * .95, .34);
    }
    k.globalCompositeOperation = "destination-in";
    const fade = k.createLinearGradient(0, top, 0, base * H + 20 * U);
    fade.addColorStop(.45, "#000");
    fade.addColorStop(1, "rgba(0,0,0,.1)");
    k.fillStyle = fade;
    k.fillRect(0, 0, W, H);
    g.globalAlpha = a;
    g.drawImage(cloud, 0, 0, W, H);
    g.globalAlpha = 1;
  }
  // Hills, then water below them.
  for (const [lift, color, k] of [[70, mix(THEME.waterMid, "#4a4580", .5), 1.3], [34, mix(THEME.bank, THEME.waterDeep, .45), 2.2]]) {
    g.fillStyle = color;
    g.beginPath(); g.moveTo(0, line + 1);
    for (let x = 0; x <= W + 8; x += 8) {
      const q = x / W * TAU;
      g.lineTo(x, line - lift * U * (.6 + .3 * Math.sin(q * k + lift) + .14 * Math.sin(q * k * 2.7 + 1)));
    }
    g.lineTo(W + 8, line + 1);
    g.fill();
  }
  const lake = g.createLinearGradient(0, line, 0, H);
  lake.addColorStop(0, mix(THEME.waterMid, THEME.lantern, .22));
  lake.addColorStop(.35, THEME.waterMid);
  lake.addColorStop(1, THEME.waterDeep);
  g.fillStyle = lake;
  g.fillRect(0, line, W, H - line);
  return c;
}

function paintLantern() {
  const [c, g] = makeCanvas(100, 130, 2);
  g.beginPath();
  g.moveTo(24, 12); g.quadraticCurveTo(50, 2, 76, 12);
  g.bezierCurveTo(94, 40, 88, 84, 74, 112);
  g.quadraticCurveTo(50, 120, 26, 112);
  g.bezierCurveTo(12, 84, 6, 40, 24, 12);
  const grad = g.createRadialGradient(50, 100, 4, 50, 70, 78);
  grad.addColorStop(0, "#fffbe0");
  grad.addColorStop(.35, mix(THEME.lantern, THEME.moon, .55));
  grad.addColorStop(.75, THEME.lantern);
  grad.addColorStop(1, mix(THEME.lantern, "#b2415a", .5));
  g.fillStyle = grad;
  g.fill();
  g.strokeStyle = tint("#8c3a3a", .25);
  g.lineWidth = 1.5;
  for (const x of [-14, 14]) { g.beginPath(); g.moveTo(50 + x, 8); g.quadraticCurveTo(50 + x * 2.3, 60, 50 + x, 114); g.stroke(); }
  g.fillStyle = "#7a3b32";
  g.beginPath(); g.ellipse(50, 113, 24, 4, 0, 0, TAU); g.fill();
  g.fillStyle = "#fffbe0";
  g.beginPath(); g.ellipse(50, 108, 7, 5, 0, 0, TAU); g.fill();
  return c;
}

function launchLanterns() {
  if (!TOTAL) return;
  // One per memory; small collections repeat so the sky still feels full.
  const n = clamp(TOTAL, 14, 60);
  lanterns = Array.from({ length: n }, (_, i) => ({
    memory: MEMORIES[i % TOTAL], x: (i * .618 + .13) % 1, y: .5 + i / n * 1.25,
    depth: .5 + (i * .37 % 1) * .5, phase: rand(0, TAU), sx: 0, sy: 0, size: 0,
  })).sort((a, b) => a.depth - b.depth);
}

function launchRocket(x = rand(.12, .88) * W, y = rand(.12, .42) * H, heart = false) {
  if (rockets.length > 7) return;
  const color = pick([THEME.moon, THEME.lotus, THEME.lantern, ...THEME.memoryFish]);
  rockets.push({ x: x + rand(-40, 40), y: horizon(), fromX: 0, tx: x, ty: y, age: 0, life: 1.05, color, heart });
  rockets.at(-1).fromX = rockets.at(-1).x;
}

function explode(rocket) {
  const n = CALM ? 36 : 72, power = rand(120, 190) * Math.max(.75, U), ring = Math.random() < .3;
  const second = pick([THEME.moon, THEME.lotus, ...THEME.memoryFish]);
  for (let i = 0; i < n; i++) {
    const a = i / n * TAU;
    let vx, vy;
    if (rocket.heart) {
      vx = 16 * Math.sin(a) ** 3 / 16 * power;
      vy = -(13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a)) / 16 * power;
    } else {
      const v = power * (ring ? rand(.92, 1) : Math.sqrt(Math.random()) * 1.1);
      vx = Math.cos(a) * v; vy = Math.sin(a) * v;
    }
    embers.push({ x: rocket.tx, y: rocket.ty, vx, vy, age: 0, life: rand(1.3, 2.1), color: rocket.heart ? THEME.accent : i % 3 ? rocket.color : second });
  }
  embers.push({ flash: true, x: rocket.tx, y: rocket.ty, vx: 0, vy: 0, age: 0, life: .7, color: rocket.color });
  if (embers.length > 700) embers.splice(0, embers.length - 700);
}

function drawSky(t, dt) {
  const g = sky, line = horizon();
  g.setTransform(DPR, 0, 0, DPR, 0, 0);
  g.drawImage(skyLayer, 0, 0, W, H);

  nextRocket -= dt;
  if (nextRocket <= 0) { launchRocket(); nextRocket = CALM ? rand(4, 6) : rand(.9, 2.2); }

  g.globalCompositeOperation = "lighter";
  g.lineCap = "round";
  for (const r of rockets) {
    r.age += dt;
    const p = Math.min(1, r.age / r.life), e = 1 - (1 - p) ** 2;
    r.x = lerp(r.fromX, r.tx, e); r.y = lerp(line, r.ty, e);
    g.strokeStyle = tint(r.color, .5 * (1 - p * .6));
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(r.x, r.y); g.lineTo(r.x - (r.tx - r.fromX) * .05, r.y + 34 * (1 - p) + 5); g.stroke();
    drawGlow(g, r.color, r.x, r.y, 9, .9);
    if (p >= 1) explode(r);
  }
  rockets = rockets.filter(r => r.age < r.life);

  for (const p of embers) {
    p.age += dt;
    const left = 1 - p.age / p.life;
    if (left <= 0) continue;
    if (p.flash) { drawGlow(g, p.color, p.x, p.y, 210 * U, left * (CALM ? .15 : .35)); continue; }
    const drag = Math.exp(-1.5 * dt);
    p.vx *= drag; p.vy = p.vy * drag + 34 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
    g.globalAlpha = Math.min(1, left * 1.5) * (left < .4 ? .55 + .45 * Math.sin(p.age * 34 + p.x) : 1);
    g.strokeStyle = p.color;
    g.lineWidth = 1 + left * 1.7;
    g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(p.x - p.vx * .07, p.y - p.vy * .07); g.stroke();
    g.globalAlpha = 1;
  }
  embers = embers.filter(p => p.age < p.life);

  // Lantern light on the lake.
  for (const l of lanterns) {
    if (l.y > 1.05) continue;
    const x = l.x * W, y = line + (H - line) * (.15 + l.depth * .6), a = (1 - clamp(1 - l.y, 0, 1) * .6) * .4;
    g.save();
    g.translate(x + Math.sin(t * 1.4 + l.phase) * 4, y);
    g.scale(1, .3);
    drawGlow(g, THEME.lantern, 0, 0, 46 * U * l.depth * 1.5, a);
    g.restore();
  }
  g.strokeStyle = THEME.moon;
  g.lineWidth = 1.3;
  for (let i = 0; i < 26; i++) {
    const a = Math.sin(t * (.7 + i % 5 * .22) + i * 2.4);
    if (a <= 0) continue;
    const x = (i * .618 % 1) * W, y = line + (H - line) * (.08 + (i * .37 % 1) * .85);
    g.globalAlpha = a * .35;
    g.beginPath(); g.moveTo(x - 13 * a, y); g.lineTo(x + 13 * a, y); g.stroke();
  }
  g.globalAlpha = 1;

  for (const l of lanterns) {
    l.y -= dt * .034 * (.55 + l.depth * .6) * (CALM ? .5 : 1);
    if (l.y < -.16) { l.y = 1.1; l.x = Math.random(); }
    l.size = 46 * Math.max(.8, U) * l.depth;
    l.sx = l.x * W + Math.sin(t * .4 + l.phase) * 16 * U;
    l.sy = l.y * H;
    const flicker = .85 + .15 * Math.sin(t * 5 + l.phase) * Math.sin(t * 3.1 + l.phase);
    g.globalCompositeOperation = "lighter";
    drawGlow(g, THEME.lantern, l.sx, l.sy, l.size * 2, .48 * flicker);
    g.globalCompositeOperation = "source-over";
    g.save();
    g.translate(l.sx, l.sy);
    g.rotate(Math.sin(t * .6 + l.phase) * .07);
    g.globalAlpha = .55 + l.depth * .45;
    g.drawImage(lanternSprite, -l.size / 2, -l.size * .65, l.size, l.size * 1.3);
    g.restore();
  }
  g.globalCompositeOperation = "source-over";
}

function startFinale() {
  inFinale = true;
  skyLayer ||= paintSky();
  sound.flourish();
  launchLanterns();
  rockets = []; embers = []; nextRocket = 3.4;
  kisses = 0;
  $("kissCount").textContent = "";
  $("finale").hidden = false;
  $("finale").scrollTop = 0;
  $("pondUi").inert = true;
  void $("finale").offsetWidth;                // commits opacity 0 so the fade runs
  document.body.classList.add("finale-on");
  $("finaleTitle").focus({ preventScroll: true });
  setTimeout(() => { if (inFinale) pondAsleep = true; }, 3600);
}

function leaveFinale() {
  inFinale = pondAsleep = busy = false;
  stockPond();
  document.body.classList.remove("finale-on");
  $("pondUi").inert = false;
  $("intro").classList.remove("gone");
  setTimeout(() => { if (!inFinale) $("finale").hidden = true; }, 3600);
}

let kisses = 0;
const HEART = '<svg viewBox="0 0 24 24" width="100%" height="100%"><path fill="currentColor" d="M12 21C5 15.500 2 12 2 8a5 5 0 0 1 10-2 5 5 0 0 1 10 2c0 4-3 7.500-10 13Z"/></svg>';

function sendKiss() {
  kisses++;
  const reached = (CONFIG.finale.kissMessages || []).filter(([at]) => kisses >= at).pop();
  $("kissCount").textContent = reached ? fill(reached[1], { count: kisses, one: CONFIG.finale.kissOne || "kiss", many: CONFIG.finale.kissMany || "kisses" }) : kisses;
  if (kisses % 5 === 0) launchRocket(rand(.25, .75) * W, rand(.14, .3) * H, true);

  const box = $("kiss").getBoundingClientRect();
  const room = 170 - document.querySelectorAll(".heart").length;   // keeps rapid tapping smooth
  for (let i = 0; i < Math.min(room, CALM ? 5 : 20); i++) {
    const el = document.createElement("span");
    const size = rand(14, 38), a = rand(-Math.PI * .95, -Math.PI * .05), far = rand(90, 300) * Math.max(.75, U);
    el.className = "heart";
    el.innerHTML = HEART;
    el.style.cssText = `left:${box.left + box.width * rand(.2, .8) - size / 2}px;top:${box.top + box.height / 2 - size / 2}px;width:${size}px;height:${size}px;color:${pick([THEME.accent, THEME.lotus, "#ff7d9c", THEME.moon])}`;
    document.body.append(el);
    const x = Math.cos(a) * far, y = Math.sin(a) * far, spin = rand(-40, 40);
    el.animate([
      { transform: "translate(0,0) scale(.2)", opacity: 1 },
      { transform: `translate(${x * .8}px,${y * .8}px) rotate(${spin}deg) scale(1.1)`, opacity: 1, offset: .45, easing: "ease-in-out" },
      { transform: `translate(${x + rand(-24, 24)}px,${y - 70}px) rotate(${-spin}deg) scale(.7)`, opacity: 0 },
    ], { duration: rand(1100, 2100), easing: "cubic-bezier(.1,.8,.3,1)" }).onfinish = () => el.remove();
  }
}

/* ==========================================================================
   Polaroid
   ========================================================================== */
const modal = $("modal");

const BLANK = "data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7";
let shown = null;

// Online photos arrive when asked for; resolves to null if one can't be fetched.
const photoOf = async memory => memory?.load ? memory.load().catch(() => null) : null;

function openMemory(memory) {
  shown = memory;
  const position = MEMORIES.indexOf(memory);
  const photo = $("photo");
  photo.onerror = () => { photo.onerror = null; photo.src = drawing(null, position); };
  if (memory.load) {
    photo.src = BLANK;                           // the polaroid opens dark if the photo is still on its way
    photoOf(memory).then(url => { if (shown === memory) photo.src = url || drawing(null, position); });
  } else photo.src = imageFor(memory, position);
  photoOf(MEMORIES[caught]);                     // have the next one ready
  photo.alt = memory.alt || "";
  $("when").textContent = [memory.date, memory.place].filter(Boolean).join(" · ");
  $("note").textContent = fill(memory.note);
  $("closeModal").textContent = inFinale ? "Close" : caught === TOTAL ? "One more thing…" : "Keep it safe";
  modal.style.setProperty("--tilt", `${rand(-3, 3).toFixed(1)}deg`);
  modal.showModal();
  modal.scrollTop = 0;
}

function closeMemory() {
  if (!modal.open || modal.classList.contains("closing")) return;
  modal.classList.add("closing");
  setTimeout(() => {
    modal.classList.remove("closing");
    modal.close();
    if (inFinale) return;
    if (caught === TOTAL) startFinale();
    else busy = false;
  }, 260);
}

/* ==========================================================================
   Startup, sizing and the main loop
   ========================================================================== */
let pondAsleep = false, clock = 0, lastFrame = 0;
let quality = 2, pacing = 16, settled = 0;     // quality caps the pixel ratio

function resize() {
  const oldW = W, oldH = H;
  W = innerWidth; H = innerHeight;
  DPR = Math.min(quality, devicePixelRatio || 1);
  U = clamp(Math.sqrt(W * H) / 1000, .62, 1.3);
  for (const c of [pondCanvas, skyCanvas]) { c.width = Math.round(W * DPR); c.height = Math.round(H * DPR); }
  bedLayer = paintBed();
  bankLayer = paintBank();
  moonSprite = paintMoon(moonSpot()[2]);
  skyLayer = inFinale ? paintSky() : null;     // otherwise painted when needed
  layoutFloaters();
  if (oldW) for (const fish of [...koi, ...memoryFish]) {
    fish.x *= W / oldW; fish.y *= H / oldH;
    fish.joints = fish.joints.map(([x, y]) => [x * W / oldW, y * H / oldH]);
    fish.resize();
  }
}

function frame(now) {
  const dt = Math.min(.05, (now - lastFrame) / 1000 || 0);
  // On slower phones, draw fewer pixels rather than fewer frames.
  pacing = lerp(pacing, Math.min(60, now - lastFrame), .03);
  lastFrame = now;
  clock += dt;
  if (pacing > 25 && clock - settled > 3 && DPR > 1) {
    quality = Math.max(1, DPR * .75);
    settled = clock; pacing = 16;
    resize();
  }
  if (!pondAsleep) {
    nextDrip -= dt;
    if (nextDrip <= 0) {                       // now and then, a petal or fish stirs the surface
      const p = pick(petals);
      addRipple(p.x, p.y, .35);
      nextDrip = rand(2.5, 6);
    }
    drawPond(clock, dt);
  }
  if (inFinale && skyLayer) drawSky(clock, dt);
  requestAnimationFrame(frame);
}

for (const [name, key] of [["deep", "waterDeep"], ["moon", "moon"], ["accent", "accent"], ["paper", "paper"], ["ink", "ink"]]) {
  document.documentElement.style.setProperty(`--${name}`, THEME[key]);
}
document.querySelector('meta[name="theme-color"]').content = THEME.waterDeep;
document.title = fill(CONFIG.intro.title);
$("introTitle").textContent = fill(CONFIG.intro.title);
$("introText").textContent = fill(CONFIG.intro.text);
$("finaleTitle").textContent = fill(CONFIG.finale.title);
$("finaleMessage").textContent = fill(CONFIG.finale.message);
$("finaleFrom").textContent = fill(CONFIG.from);
$("finaleHint").textContent = TOTAL ? fill(CONFIG.finale.hint) : "";
$("kissLabel").textContent = fill(CONFIG.finale.kissLabel);
$("kiss").hidden = $("kissCount").hidden = CONFIG.finale.showKiss === false;

addEventListener("pointerdown", () => document.documentElement.classList.add("by-pointer"), true);
addEventListener("keydown", () => document.documentElement.classList.remove("by-pointer"), true);
sound.setUp(CONFIG.sound);
pondCanvas.addEventListener("pointerdown", e => tapPond(e.clientX, e.clientY));
$("catchNext").addEventListener("click", () => { if (!busy && !inFinale && memoryFish.length) catchFish(memoryFish[0]); });
$("closeModal").addEventListener("click", closeMemory);
modal.addEventListener("click", e => { if (e.target === modal) closeMemory(); });
modal.addEventListener("cancel", e => { e.preventDefault(); closeMemory(); });
$("kiss").addEventListener("click", sendKiss);
$("again").addEventListener("click", leaveFinale);
$("finale").addEventListener("click", e => {
  if (e.target.closest("button") || !inFinale) return;
  const lantern = lanterns.findLast(l => Math.hypot(l.sx - e.clientX, l.sy - e.clientY) < Math.max(26, l.size * .75));
  if (lantern) openMemory(lantern.memory);
  else launchRocket(e.clientX, Math.min(e.clientY, H * .7));
});
let resizeTimer;
addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(resize, 150); });

causticTile = paintCaustics();
lanternSprite = paintLantern();
resize();
stockPond();
MEMORIES.forEach((m, i) => { if (!m.load) new Image().src = imageFor(m, i); });   // so photos are ready when opened
if (CONFIG.revealInOrder) photoOf(MEMORIES[0]);
requestAnimationFrame(frame);
if (window.PREVIEW_VIEW === "finale") startFinale();
else if (!TOTAL) setTimeout(startFinale, 1500);
