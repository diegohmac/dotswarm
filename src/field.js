/*
 * ParticleField: a floating dot field that forms shapes on demand.
 *
 * A jittered grid of dots drifts with per-particle sine wander on a fixed
 * full-viewport canvas. Forming a shape rasterizes it to an offscreen
 * canvas, samples target points with probability proportional to pixel
 * alpha (opaque strokes read denser than translucent fills), then greedily
 * assigns each target to its nearest free dot so the dots already nearby
 * are the ones pulled in. Dots spring to their targets with tunable
 * stiffness and damping, and tint while recruited.
 */

import { textDrawer, svgLoader, imageLoader } from './shapes.js';

const DEFAULT_PHYSICS = {
  formSpeed: 0.45, // multiplies spring stiffness toward targets
  elasticity: 0.65, // 0 = settles dead, 1 = long springy overshoot
  floatSpeed: 1, // how fast the ambient wander cycles
  floatAmount: 1, // how far dots drift from home
};

const DEFAULT_IDLE_COLOR = [45, 50, 60];
const DEFAULT_ACTIVE_COLORS = [
  [66, 133, 244],
  [26, 115, 232],
  [102, 157, 246],
  [23, 78, 166],
];

const SAMPLE_STEP = 3; // px grid when reading shape pixels
const SAMPLE_KEEP = 0.24; // keep probability multiplier (vs alpha)
const TARGET_JITTER = 4; // px of scatter per target point
const CANDIDATE_PAD = 240; // px around a shape's rect to recruit from
const REPEL_RADIUS = 90; // px of mouse repulsion on idle dots

function rand(min, max) {
  return min + Math.random() * (max - min);
}

export class ParticleField {
  #canvas;
  #ctx;
  #particles = [];
  #raf = 0;
  #lastT = 0;
  #W = 0;
  #H = 0;
  #mouse = { x: -9999, y: -9999 };
  #active = new Map(); // element -> shape spec currently formed on it
  #cache = new Map(); // shape spec -> Promise<drawer>
  #drawers = new Map(); // registered procedural shapes
  #loaders = new Map(); // prefix -> loader fn
  #listeners = [];
  #detachers = new Set();
  #scrollTimer = 0;
  #resizeTimer = 0;
  #reducedMotion = false;
  #destroyed = false;

  constructor(options = {}) {
    this.options = {
      container: options.container ?? document.body,
      spacing: options.spacing ?? 26,
      maxTargets: options.maxTargets ?? 850,
      font: options.font ?? 'sans-serif',
      zIndex: options.zIndex ?? 0,
      mouseRepel: options.mouseRepel ?? true,
      respectReducedMotion: options.respectReducedMotion ?? true,
      idleColor: options.idleColor ?? DEFAULT_IDLE_COLOR,
      activeColors: options.activeColors ?? DEFAULT_ACTIVE_COLORS,
    };
    this.physics = { ...DEFAULT_PHYSICS, ...options.physics };

    this.#loaders.set('text:', (text) => textDrawer(text, this.options.font));

    this.#canvas = document.createElement('canvas');
    // the element must be pinned to viewport size: the backing store is
    // DPR-scaled, and an abs-positioned canvas otherwise keeps its
    // intrinsic size, rendering everything at 2x on Retina screens
    Object.assign(this.#canvas.style, {
      position: 'fixed',
      inset: '0',
      width: '100%',
      height: '100%',
      display: 'block',
      pointerEvents: 'none',
      zIndex: String(this.options.zIndex),
    });
    this.#canvas.setAttribute('aria-hidden', 'true');
    this.options.container.appendChild(this.#canvas);
    this.#ctx = this.#canvas.getContext('2d');

    if (this.options.respectReducedMotion && window.matchMedia) {
      const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
      this.#reducedMotion = mq.matches;
      this.#on(mq, 'change', (e) => {
        this.#reducedMotion = e.matches;
      });
    }

    // mobile browsers fire resize continuously while the URL bar collapses;
    // rebuilding the grid per event would teleport every dot
    this.#on(window, 'resize', () => {
      clearTimeout(this.#resizeTimer);
      this.#resizeTimer = setTimeout(() => this.#resize(), 150);
    });
    this.#on(window, 'pointermove', (e) => {
      this.#mouse.x = e.clientX;
      this.#mouse.y = e.clientY;
    });
    // the field is a fixed backdrop while content scrolls, so re-anchor
    // active shapes once scrolling pauses
    if ('onscrollend' in window) {
      this.#on(window, 'scrollend', () => this.#reform());
    } else {
      this.#on(window, 'scroll', () => {
        clearTimeout(this.#scrollTimer);
        this.#scrollTimer = setTimeout(() => this.#reform(), 150);
      });
    }

    this.#resize();
    this.#raf = requestAnimationFrame((t) => this.#tick(t));
  }

  /* ------------------------------------------------------------- public */

  /** Merge new physics values (formSpeed, elasticity, floatSpeed, floatAmount). */
  set(patch) {
    Object.assign(this.physics, patch);
    return this;
  }

  /** Current physics values. */
  get() {
    return { ...this.physics };
  }

  /** Register a procedural shape: a function (ctx, w, h) under a name. */
  registerShape(name, drawer) {
    this.#drawers.set(name, drawer);
    this.#cache.delete(name);
    return this;
  }

  /** Register a shape loader for a spec prefix, e.g. "myicons:". */
  registerLoader(prefix, loader) {
    this.#loaders.set(prefix, loader);
    return this;
  }

  /** Start resolving a shape spec so the first form() doesn't wait on it. */
  preload(spec) {
    if (spec) this.#getDrawer(spec).catch(() => {});
    return this;
  }

  /**
   * Bind a shape to an element: forms on mouseenter, releases on
   * mouseleave. The spec defaults to the element's data-shape attribute.
   * Returns a detach function.
   */
  attach(el, { shape } = {}) {
    const spec = shape ?? el.dataset.shape;
    const enter = () => this.form(el, spec);
    const leave = () => this.release(el);
    el.addEventListener('mouseenter', enter);
    el.addEventListener('mouseleave', leave);
    this.preload(spec);
    const detach = () => {
      el.removeEventListener('mouseenter', enter);
      el.removeEventListener('mouseleave', leave);
      this.release(el);
      this.#detachers.delete(detach);
    };
    this.#detachers.add(detach);
    return detach;
  }

  /**
   * Form a shape over an element's bounding box. The spec is a registered
   * shape name, "text:...", inline SVG markup, an image/SVG URL, or a
   * drawer function directly. Defaults to the element's data-shape attribute.
   */
  async form(el, spec = el.dataset?.shape) {
    this.#active.set(el, spec);
    let drawer;
    try {
      drawer = await this.#getDrawer(spec);
    } catch (err) {
      console.warn('[dotswarm]', err);
      if (this.#active.get(el) === spec) this.#active.delete(el);
      return;
    }
    // the element may have been released, or a newer form() superseded
    // this one, while the shape was loading
    if (this.#destroyed || this.#active.get(el) !== spec) return;
    this.#recruit(el, drawer);
  }

  /** Release an element's dots back to floating. */
  release(el) {
    this.#active.delete(el);
    this.#free(el);
    return this;
  }

  /** Release everything. */
  releaseAll() {
    this.#active.clear();
    for (const p of this.#particles) {
      p.assigned = false;
      p.owner = null;
    }
    return this;
  }

  /** Counts for debugging and tests. */
  stats() {
    let assigned = 0;
    for (const p of this.#particles) if (p.assigned) assigned++;
    return {
      particles: this.#particles.length,
      assigned,
      activeShapes: this.#active.size,
    };
  }

  /** Remove the canvas, listeners and animation loop. */
  destroy() {
    this.#destroyed = true;
    cancelAnimationFrame(this.#raf);
    clearTimeout(this.#scrollTimer);
    clearTimeout(this.#resizeTimer);
    for (const detach of [...this.#detachers]) detach();
    for (const [target, type, fn] of this.#listeners) {
      target.removeEventListener(type, fn);
    }
    this.#listeners = [];
    this.#canvas.remove();
    this.#active.clear();
    this.#particles = [];
  }

  /* ------------------------------------------------------------ internals */

  #on(target, type, fn) {
    target.addEventListener(type, fn);
    this.#listeners.push([target, type, fn]);
  }

  #resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = window.innerWidth;
    const h = window.innerHeight;
    if (w === this.#W && h === this.#H && this.#canvas.width === w * dpr) return;
    this.#W = w;
    this.#H = h;
    this.#canvas.width = w * dpr;
    this.#canvas.height = h * dpr;
    this.#ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.#buildParticles();
    this.#reform();
  }

  #reform() {
    for (const [el, spec] of this.#active) this.form(el, spec);
  }

  #buildParticles() {
    const { spacing, activeColors } = this.options;
    this.#particles = [];
    const cols = Math.ceil(this.#W / spacing) + 1;
    const rows = Math.ceil(this.#H / spacing) + 1;
    const jitter = spacing * 0.35;
    for (let i = 0; i < cols; i++) {
      for (let j = 0; j < rows; j++) {
        const hx = i * spacing + rand(-jitter, jitter);
        const hy = j * spacing + rand(-jitter, jitter);
        this.#particles.push({
          hx,
          hy,
          x: hx,
          y: hy,
          vx: 0,
          vy: 0,
          // ambient wander: two incommensurate sines per axis, advanced as
          // accumulated phase so floatSpeed changes glide instead of jumping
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
          color: activeColors[(Math.random() * activeColors.length) | 0],
          assigned: false,
          owner: null,
          tx: 0,
          ty: 0,
          active: 0, // eases 0..1, drives the idle -> active color lerp
        });
      }
    }
  }

  #getDrawer(spec) {
    if (typeof spec === 'function') return Promise.resolve(spec);
    if (!spec) return Promise.reject(new Error('no shape given'));
    if (this.#cache.has(spec)) return this.#cache.get(spec);
    let result;
    if (this.#drawers.has(spec)) {
      result = Promise.resolve(this.#drawers.get(spec));
    } else if (/^\s*<svg[\s>]/i.test(spec)) {
      result = svgLoader(spec);
    } else {
      let loaded = null;
      for (const [prefix, loader] of this.#loaders) {
        if (spec.startsWith(prefix)) {
          loaded = loader(spec.slice(prefix.length));
          break;
        }
      }
      result = Promise.resolve(loaded ?? imageLoader(spec));
    }
    // evict failures so the next form() retries
    result = result.catch((err) => {
      this.#cache.delete(spec);
      throw err;
    });
    this.#cache.set(spec, result);
    return result;
  }

  #sample(drawer, rect) {
    const w = Math.ceil(rect.width);
    const h = Math.ceil(rect.height);
    if (w < 1 || h < 1) return [];
    const off = document.createElement('canvas');
    off.width = w;
    off.height = h;
    const ctx = off.getContext('2d');
    ctx.fillStyle = '#000';
    ctx.strokeStyle = '#000';
    drawer(ctx, w, h);

    let data;
    try {
      data = ctx.getImageData(0, 0, w, h).data;
    } catch (err) {
      console.warn(
        '[dotswarm] canvas is tainted, cannot sample shape ' +
          'pixels. Local raster images need the page served over http(s).',
        err
      );
      return [];
    }

    const points = [];
    for (let y = 0; y < h; y += SAMPLE_STEP) {
      for (let x = 0; x < w; x += SAMPLE_STEP) {
        const a = data[(y * w + x) * 4 + 3];
        if (a > 8 && Math.random() * 255 < a * SAMPLE_KEEP) {
          points.push({
            x: rect.left + x + rand(-TARGET_JITTER, TARGET_JITTER),
            y: rect.top + y + rand(-TARGET_JITTER, TARGET_JITTER),
          });
        }
      }
    }
    for (let i = points.length - 1; i > 0; i--) {
      const j = (Math.random() * (i + 1)) | 0;
      [points[i], points[j]] = [points[j], points[i]];
    }
    return points.slice(0, this.options.maxTargets);
  }

  #recruit(el, drawer) {
    this.#free(el);
    const rect = el.getBoundingClientRect();
    // drop off-screen targets: the dot field only exists in the viewport,
    // so they would just drag dots to the edges and pin them there
    const targets = this.#sample(drawer, rect).filter(
      (t) => t.x > -40 && t.x < this.#W + 40 && t.y > -40 && t.y < this.#H + 40
    );

    const candidates = this.#particles.filter(
      (p) =>
        !p.assigned &&
        p.x > rect.left - CANDIDATE_PAD &&
        p.x < rect.right + CANDIDATE_PAD &&
        p.y > rect.top - CANDIDATE_PAD &&
        p.y < rect.bottom + CANDIDATE_PAD
    );

    // greedy nearest-free-dot per target: the dots already floating close
    // to the shape are the ones that get pulled in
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
      best.owner = el;
      best.tx = t.x;
      best.ty = t.y;
    }
  }

  #free(el) {
    for (const p of this.#particles) {
      if (p.owner === el) {
        p.assigned = false;
        p.owner = null;
      }
    }
  }

  #tick(t) {
    const dt = this.#lastT ? Math.min(t - this.#lastT, 50) : 16.667;
    this.#lastT = t;
    // physics constants are tuned at 60fps; k rescales each step so high
    // refresh displays (and dropped frames) integrate to the same motion
    const k = dt / 16.667;
    const ctx = this.#ctx;
    const cfg = this.physics;
    const { idleColor, mouseRepel } = this.options;
    const reduced = this.#reducedMotion;
    const floatAmount = reduced ? 0 : cfg.floatAmount;
    const mouse = this.#mouse;
    ctx.clearRect(0, 0, this.#W, this.#H);

    for (const p of this.#particles) {
      p.p1 += p.f1 * dt * cfg.floatSpeed;
      p.p2 += p.f2 * dt * cfg.floatSpeed;
      const wx = Math.sin(p.p1) * p.a1 * floatAmount;
      const wy = Math.cos(p.p2) * p.a2 * floatAmount;

      let dx;
      let dy;
      let stiff;
      let damp;
      if (p.assigned) {
        // a share of the wander keeps formed shapes breathing
        dx = p.tx + wx * 0.35 - p.x;
        dy = p.ty + wy * 0.35 - p.y;
        stiff = p.stiff * cfg.formSpeed;
        damp = 0.8 + (reduced ? 0 : cfg.elasticity) * 0.17;
      } else {
        dx = p.hx + wx - p.x;
        dy = p.hy + wy - p.y;
        stiff = 0.015;
        damp = 0.9;

        if (mouseRepel && !reduced) {
          const mdx = p.x - mouse.x;
          const mdy = p.y - mouse.y;
          const md2 = mdx * mdx + mdy * mdy;
          if (md2 < REPEL_RADIUS * REPEL_RADIUS && md2 > 0.01) {
            const md = Math.sqrt(md2);
            const force = ((REPEL_RADIUS - md) / REPEL_RADIUS) * 0.6;
            p.vx += (mdx / md) * force * k;
            p.vy += (mdy / md) * force * k;
          }
        }
      }

      p.vx = (p.vx + dx * stiff * k) * Math.pow(damp, k);
      p.vy = (p.vy + dy * stiff * k) * Math.pow(damp, k);
      p.x += p.vx * k;
      p.y += p.vy * k;

      p.active += ((p.assigned ? 1 : 0) - p.active) * (1 - Math.pow(0.94, k));

      const a = p.active;
      const r = idleColor[0] + (p.color[0] - idleColor[0]) * a;
      const g = idleColor[1] + (p.color[1] - idleColor[1]) * a;
      const b = idleColor[2] + (p.color[2] - idleColor[2]) * a;
      const twinkle = reduced ? 0 : Math.sin(t * p.twinkle + p.p1) * 0.12;
      const alpha = p.alpha + twinkle + a * (0.95 - p.alpha);

      ctx.fillStyle = `rgba(${r | 0},${g | 0},${b | 0},${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size + a * 0.9, 0, Math.PI * 2);
      ctx.fill();
    }

    this.#raf = requestAnimationFrame((next) => this.#tick(next));
  }
}
