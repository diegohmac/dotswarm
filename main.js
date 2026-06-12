/*
 * Antigravity-style particle field.
 *
 * A jittered grid of dots drifts with per-particle sine wander. Hovering a
 * panel rasterizes that panel's glyph ({ } braces or a ring of circles) to an
 * offscreen canvas, samples target points from its pixels (sampling
 * probability proportional to pixel alpha, so strokes read denser than
 * fills), then greedily assigns each target to its nearest free particle so
 * the dots already nearby are the ones pulled into the shape.
 */

const canvas = document.getElementById('field');
const ctx = canvas.getContext('2d');

const SPACING = 26;        // grid spacing between dot home positions
const MAX_TARGETS = 850;   // dots recruited per shape

// live-tunable physics (see the tuning panel, persisted in localStorage)
const DEFAULTS = {
  formSpeed: 0.45,   // multiplies per-particle spring stiffness toward targets
  elasticity: 0.65,  // 0 = settles dead, 1 = long springy overshoot
  floatSpeed: 1,     // how fast the ambient wander cycles
  floatAmount: 1,    // how far dots drift from home
};
const STORE_KEY = 'antigravity-tuning';
const CONFIG = { ...DEFAULTS };
try {
  Object.assign(CONFIG, JSON.parse(localStorage.getItem(STORE_KEY) || '{}'));
} catch (_) {
  /* corrupted storage: fall back to defaults */
}
const BLUES = [
  [66, 133, 244],
  [26, 115, 232],
  [102, 157, 246],
  [23, 78, 166],
];

// the font used for text shapes (the braces and the playground word)
const SHAPE_FONT = 'Figtree, Arial, sans-serif';

let W = 0;
let H = 0;
let DPR = 1;
let particles = [];
const activePanels = new Set();
const mouse = { x: -9999, y: -9999 };

function rand(min, max) {
  return min + Math.random() * (max - min);
}

function buildParticles() {
  particles = [];
  const cols = Math.ceil(W / SPACING) + 1;
  const rows = Math.ceil(H / SPACING) + 1;
  for (let i = 0; i < cols; i++) {
    for (let j = 0; j < rows; j++) {
      const blue = BLUES[(Math.random() * BLUES.length) | 0];
      particles.push({
        hx: i * SPACING + rand(-9, 9),
        hy: j * SPACING + rand(-9, 9),
        x: 0,
        y: 0,
        vx: 0,
        vy: 0,
        // ambient wander: two incommensurate sines per axis
        a1: rand(2.5, 7),
        a2: rand(2.5, 7),
        f1: rand(0.0004, 0.0011),
        f2: rand(0.0004, 0.0011),
        p1: rand(0, Math.PI * 2),
        p2: rand(0, Math.PI * 2),
        size: rand(0.8, 1.8),
        alpha: rand(0.3, 0.8),
        twinkle: rand(0.0008, 0.002),
        stiff: rand(0.025, 0.05),
        blue,
        assigned: false,
        owner: null,
        tx: 0,
        ty: 0,
        active: 0, // 0 = ambient gray dot, 1 = fully recruited blue dot
      });
    }
  }
  for (const p of particles) {
    p.x = p.hx;
    p.y = p.hy;
  }
}

function resize() {
  DPR = Math.min(window.devicePixelRatio || 1, 2);
  W = window.innerWidth;
  H = window.innerHeight;
  canvas.width = W * DPR;
  canvas.height = H * DPR;
  ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  buildParticles();
  for (const panel of activePanels) activatePanel(panel);
}

/* ---------------------------------------------------------------- shapes */

function textDrawer(text) {
  return (off, w, h) => {
    let size = h * 0.5;
    off.font = `500 ${size}px ${SHAPE_FONT}`;
    const maxW = w * 0.85;
    const tw = off.measureText(text).width;
    if (tw > maxW) {
      size *= maxW / tw;
      off.font = `500 ${size}px ${SHAPE_FONT}`;
    }
    off.textAlign = 'center';
    off.textBaseline = 'middle';
    off.globalAlpha = 0.2;
    off.fillText(text, w / 2, h / 2);
    off.globalAlpha = 1;
    off.lineWidth = Math.max(3, size * 0.027);
    off.strokeText(text, w / 2, h / 2);
  };
}

function drawBraces(off, w, h) {
  const size = h * 0.66;
  off.font = `500 ${size}px ${SHAPE_FONT}`;
  off.textAlign = 'center';
  off.textBaseline = 'middle';
  const offset = Math.min(w * 0.3, 430);
  // translucent fill = sparse interior dots, opaque stroke = dense edge
  off.globalAlpha = 0.2;
  off.fillText('{', w / 2 - offset, h / 2);
  off.fillText('}', w / 2 + offset, h / 2);
  off.globalAlpha = 1;
  off.lineWidth = 9;
  off.strokeText('{', w / 2 - offset, h / 2);
  off.strokeText('}', w / 2 + offset, h / 2);
}

function drawRing(off, w, h) {
  const s = Math.min(w, h);
  const ringR = s * 0.29;
  const circleR = s * 0.115;
  off.lineWidth = 7;
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
    const cx = w / 2 + Math.cos(ang) * ringR;
    const cy = h / 2 + Math.sin(ang) * ringR;
    off.globalAlpha = 0.1;
    off.beginPath();
    off.arc(cx, cy, circleR, 0, Math.PI * 2);
    off.fill();
    off.globalAlpha = 1;
    off.beginPath();
    off.arc(cx, cy, circleR, 0, Math.PI * 2);
    off.stroke();
  }
}

const SHAPES = { braces: drawBraces, ring: drawRing };

/*
 * Shape sources beyond the built-ins: "lucide:<name>" fetches the icon from
 * the lucide-static CDN, anything else is treated as an image URL (PNG/SVG/
 * etc. — sampling uses the alpha channel, so transparent backgrounds are
 * required). Resolved drawers are cached; failures are evicted so the next
 * hover retries.
 */
const drawerCache = new Map();

function getDrawer(shape) {
  if (drawerCache.has(shape)) return drawerCache.get(shape);
  let promise;
  if (SHAPES[shape]) {
    promise = Promise.resolve(SHAPES[shape]);
  } else if (shape.startsWith('text:')) {
    promise = Promise.resolve(textDrawer(shape.slice(5)));
  } else if (shape.startsWith('lucide:')) {
    promise = loadLucide(shape.slice(7));
  } else {
    promise = loadImage(shape).then((img) => imageDrawer(img));
  }
  promise = promise.catch((err) => {
    drawerCache.delete(shape);
    throw err;
  });
  drawerCache.set(shape, promise);
  return promise;
}

async function loadLucide(name) {
  const res = await fetch(`https://unpkg.com/lucide-static@latest/icons/${name}.svg`);
  if (!res.ok) throw new Error(`lucide icon "${name}" not found (${res.status})`);
  const doc = new DOMParser().parseFromString(await res.text(), 'image/svg+xml');
  const inner = doc.documentElement.innerHTML;
  // lucide is stroke-only, so fake the dense-edge/sparse-body density of the
  // built-ins by drawing it twice: a faint pass at the icon's native fat
  // stroke (the body) under an opaque thin-stroke pass (the edge)
  const style =
    'fill="none" stroke="#000" stroke-linecap="round" stroke-linejoin="round"';
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="960" height="960">' +
    `<g ${style} stroke-width="2" opacity="0.14">${inner}</g>` +
    `<g ${style} stroke-width="0.45">${inner}</g></svg>`;
  const img = await loadImage(
    URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }))
  );
  return imageDrawer(img);
}

function loadImage(src) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`failed to load image: ${src}`));
    img.src = src;
  });
}

function imageDrawer(img, scale = 0.62) {
  return (off, w, h) => {
    const k = Math.min((w * scale) / img.width, (h * scale) / img.height);
    const dw = img.width * k;
    const dh = img.height * k;
    off.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  };
}

function sampleShape(drawer, rect) {
  const w = Math.ceil(rect.width);
  const h = Math.ceil(rect.height);
  const offCanvas = document.createElement('canvas');
  offCanvas.width = w;
  offCanvas.height = h;
  const off = offCanvas.getContext('2d');
  off.fillStyle = '#000';
  off.strokeStyle = '#000';
  drawer(off, w, h);

  let data;
  try {
    data = off.getImageData(0, 0, w, h).data;
  } catch (err) {
    console.warn(
      'Canvas is tainted, cannot sample shape pixels. Local raster images ' +
        'need the page served over http(s), e.g. python3 -m http.server',
      err
    );
    return [];
  }
  const points = [];
  const step = 3;
  for (let y = 0; y < h; y += step) {
    for (let x = 0; x < w; x += step) {
      const a = data[(y * w + x) * 4 + 3];
      if (a > 8 && Math.random() * 255 < a * 0.24) {
        points.push({
          x: rect.left + x + rand(-4, 4),
          y: rect.top + y + rand(-4, 4),
        });
      }
    }
  }
  // shuffle, then cap
  for (let i = points.length - 1; i > 0; i--) {
    const j = (Math.random() * (i + 1)) | 0;
    [points[i], points[j]] = [points[j], points[i]];
  }
  return points.slice(0, MAX_TARGETS);
}

/* ----------------------------------------------------------- recruitment */

async function activatePanel(panel) {
  let drawer;
  try {
    drawer = await getDrawer(panel.dataset.shape);
  } catch (err) {
    console.warn(err);
    return;
  }
  // the panel may have been deactivated while the shape was loading
  if (!activePanels.has(panel)) return;
  release(panel);
  const rect = panel.getBoundingClientRect();
  // drop targets outside the viewport: the particle field only exists on
  // screen, so off-screen targets would drag dots to the edges
  const targets = sampleShape(drawer, rect).filter(
    (p) => p.x > -40 && p.x < W + 40 && p.y > -40 && p.y < H + 40
  );

  // candidates: free particles near the panel, so recruits come from close by
  const pad = 240;
  const candidates = particles.filter(
    (p) =>
      p.x > rect.left - pad &&
      p.x < rect.right + pad &&
      p.y > rect.top - pad &&
      p.y < rect.bottom + pad
  );

  for (const t of targets) {
    let best = null;
    let bestD = Infinity;
    for (const p of candidates) {
      if (p.assigned) continue;
      const dx = p.x - t.x;
      const dy = p.y - t.y;
      const d = dx * dx + dy * dy;
      if (d < bestD) {
        bestD = d;
        best = p;
      }
    }
    if (!best) break;
    best.assigned = true;
    best.owner = panel;
    best.tx = t.x;
    best.ty = t.y;
  }
}

function release(panel) {
  for (const p of particles) {
    if (p.owner === panel) {
      p.assigned = false;
      p.owner = null;
    }
  }
}

/* ------------------------------------------------------------- main loop */

let lastT = 0;

function tick(t) {
  const dt = lastT ? Math.min(t - lastT, 50) : 16;
  lastT = t;
  ctx.clearRect(0, 0, W, H);

  for (const p of particles) {
    // advance wander as accumulated phase so floatSpeed changes glide
    // instead of teleporting every dot
    p.p1 += p.f1 * dt * CONFIG.floatSpeed;
    p.p2 += p.f2 * dt * CONFIG.floatSpeed;
    const wx = Math.sin(p.p1) * p.a1 * CONFIG.floatAmount;
    const wy = Math.cos(p.p2) * p.a2 * CONFIG.floatAmount;

    let dx;
    let dy;
    let stiff;
    let damp;
    if (p.assigned) {
      // small share of the wander keeps the formed glyph breathing
      dx = p.tx + wx * 0.35 - p.x;
      dy = p.ty + wy * 0.35 - p.y;
      stiff = p.stiff * CONFIG.formSpeed;
      damp = 0.8 + CONFIG.elasticity * 0.17;
    } else {
      dx = p.hx + wx - p.x;
      dy = p.hy + wy - p.y;
      stiff = 0.015;
      damp = 0.9;

      const mdx = p.x - mouse.x;
      const mdy = p.y - mouse.y;
      const md2 = mdx * mdx + mdy * mdy;
      if (md2 < 8100 && md2 > 0.01) {
        const md = Math.sqrt(md2);
        const force = ((90 - md) / 90) * 0.6;
        p.vx += (mdx / md) * force;
        p.vy += (mdy / md) * force;
      }
    }

    p.vx = (p.vx + dx * stiff) * damp;
    p.vy = (p.vy + dy * stiff) * damp;
    p.x += p.vx;
    p.y += p.vy;

    p.active += ((p.assigned ? 1 : 0) - p.active) * 0.06;

    const a = p.active;
    const r = 45 + (p.blue[0] - 45) * a;
    const g = 50 + (p.blue[1] - 50) * a;
    const b = 60 + (p.blue[2] - 60) * a;
    const alpha =
      p.alpha + Math.sin(t * p.twinkle + p.p1) * 0.12 + a * (0.95 - p.alpha);

    ctx.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${alpha.toFixed(3)})`;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size + a * 0.9, 0, Math.PI * 2);
    ctx.fill();
  }

  requestAnimationFrame(tick);
}

/* ----------------------------------------------------------------- wiring */

for (const panel of document.querySelectorAll('.hero .panel')) {
  panel.addEventListener('mouseenter', () => {
    activePanels.add(panel);
    activatePanel(panel);
  });
  panel.addEventListener('mouseleave', () => {
    activePanels.delete(panel);
    release(panel);
  });
}

// playground: the typed word becomes the section's shape
const wordInput = document.getElementById('word-input');
const playground = document.querySelector('.playground');
let typeTimer;
wordInput.addEventListener('input', () => {
  clearTimeout(typeTimer);
  typeTimer = setTimeout(() => {
    const word = wordInput.value.trim();
    if (word) {
      playground.dataset.shape = `text:${word}`;
      activePanels.add(playground);
      activatePanel(playground);
    } else {
      activePanels.delete(playground);
      release(playground);
    }
  }, 250);
});

window.addEventListener('mousemove', (e) => {
  mouse.x = e.clientX;
  mouse.y = e.clientY;
});

window.addEventListener('resize', resize);

// the dot field is a fixed backdrop while sections scroll, so re-anchor any
// active shapes once scrolling pauses
let scrollTimer;
window.addEventListener('scroll', () => {
  clearTimeout(scrollTimer);
  scrollTimer = setTimeout(() => {
    for (const panel of activePanels) activatePanel(panel);
  }, 150);
});

/* ----------------------------------------------------------- tuning panel */

const SLIDERS = [
  { key: 'formSpeed', label: 'Form speed', min: 0.05, max: 1.5, step: 0.05 },
  { key: 'elasticity', label: 'Elasticity', min: 0, max: 1, step: 0.01 },
  { key: 'floatSpeed', label: 'Float speed', min: 0, max: 3, step: 0.05 },
  { key: 'floatAmount', label: 'Float drift', min: 0, max: 3, step: 0.05 },
];

function persistConfig() {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(CONFIG));
  } catch (_) {
    /* storage unavailable: tuning still works, just not remembered */
  }
}

function buildTuner() {
  const body = document.getElementById('tuner-body');
  for (const s of SLIDERS) {
    const row = document.createElement('label');
    row.className = 'tuner-row';
    row.innerHTML =
      `<span class="lbl">${s.label} <span class="val"></span></span>` +
      `<input type="range" min="${s.min}" max="${s.max}" step="${s.step}">`;
    const input = row.querySelector('input');
    const val = row.querySelector('.val');
    const show = () => {
      input.value = CONFIG[s.key];
      val.textContent = Number(CONFIG[s.key]).toFixed(2);
    };
    input.addEventListener('input', () => {
      CONFIG[s.key] = +input.value;
      val.textContent = Number(CONFIG[s.key]).toFixed(2);
      persistConfig();
    });
    show();
    s.refresh = show;
    body.appendChild(row);
  }

  document.getElementById('tuner-reset').addEventListener('click', () => {
    Object.assign(CONFIG, DEFAULTS);
    for (const s of SLIDERS) s.refresh();
    persistConfig();
  });

  const tuner = document.getElementById('tuner');
  const toggle = document.getElementById('tuner-toggle');
  toggle.addEventListener('click', () => {
    const collapsed = tuner.classList.toggle('collapsed');
    toggle.textContent = collapsed ? 'Show' : 'Hide';
  });
}

buildTuner();

// make sure the brace glyphs rasterize with the real font, not the fallback
if (document.fonts && document.fonts.load) {
  document.fonts.load('500 100px Figtree');
}

// warm the shape cache so the first hover doesn't wait on the network
for (const panel of document.querySelectorAll('.panel')) {
  if (panel.dataset.shape) getDrawer(panel.dataset.shape).catch(() => {});
}

resize();
requestAnimationFrame(tick);

// debug hook for headless screenshots: ?hover=0 or ?hover=1 forces a panel's
// hover state once fonts are ready
const forced = new URLSearchParams(location.search).get('hover');
if (forced !== null) {
  const panel = document.querySelectorAll('.panel')[+forced];
  if (panel) {
    document.fonts.ready.then(() => {
      activePanels.add(panel);
      activatePanel(panel);
    });
  }
}
