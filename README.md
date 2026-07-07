# dotswarm

A floating canvas dot field that swarms into text, icons and shapes on demand, then lets them drift apart again. A recreation of the hover effect on [antigravity.google](https://antigravity.google/), packaged so you can point it at your own sections, words and logos.

**Live demo: https://diegohmac.github.io/dotswarm/**

Zero dependencies, plain ES modules, no build step. The whole library is a fixed-position canvas behind your page and one class.

![Dots floating, then forming braces, a rocket icon, and a typed word](examples/showcase.gif)

## Examples

```bash
git clone https://github.com/diegohmac/dotswarm && cd dotswarm
npm run demo
```

- `http://localhost:4173/examples/` is the full showcase (hover the hero sections, then scroll down and type something)
- [`examples/minimal.html`](examples/minimal.html) is the smallest useful setup, around ten lines of JS

## Install

```bash
npm i github:diegohmac/dotswarm
```

(Not on npm yet; the git install works the same way.)

## Quick start

```js
import { ParticleField } from 'dotswarm';

const field = new ParticleField({ font: 'Figtree, sans-serif' });

// form a shape on hover (reads the element's data-shape attribute)
field.attach(document.querySelector('#hero'), { shape: '/assets/logo.svg' });

// or drive it yourself from any event or state change
field.form(section, 'text:Hello');
field.release(section);
```

The field creates its own full-viewport canvas (pointer-events none, z-index 0 by default) and starts animating immediately. Give your content `position: relative; z-index: 1` so it sits above the dots.

## Shape sources

The second argument to `form()` (or the `data-shape` attribute) accepts:

| Spec | Result |
|---|---|
| `text:Hello` | The string, rendered in the field's `font`, auto-sized to fit the element |
| `<svg ...>...</svg>` | Inline SVG markup, rasterized large so thin strokes keep their density |
| `logo.svg` / `logo.png` (any URL) | An image with a transparent background; alpha becomes dot density |
| a registered name | A procedural shape you registered (see below) |
| a function | A drawer `(ctx, w, h)` passed directly |

Shapes form over the element's bounding box. Loading is async with a staleness guard, results are cached, and failures are evicted so the next attempt retries.

### Custom shapes

A shape is just a function that paints in black on a canvas. Pixel alpha becomes dot density, so the house style is a translucent fill (sparse interior) under an opaque thin stroke (dense edge):

```js
field.registerShape('heart', (ctx, w, h) => {
  ctx.globalAlpha = 0.2;
  // ...fill the heart...
  ctx.globalAlpha = 1;
  ctx.lineWidth = 8;
  // ...stroke the heart...
});
field.form(el, 'heart');
```

For whole new source families, register a prefix loader (this is how `text:` works internally):

```js
field.registerLoader('myicons:', async (name) => {
  const drawer = await buildDrawerSomehow(name);
  return drawer; // (ctx, w, h) => void
});
```

## API

### `new ParticleField(options)`

| Option | Default | What it does |
|---|---|---|
| `container` | `document.body` | Where the canvas is appended |
| `spacing` | `26` | Grid spacing between dot home positions, in px |
| `maxTargets` | `850` | Dots recruited per shape |
| `font` | `'sans-serif'` | Font for `text:` shapes |
| `zIndex` | `0` | Canvas z-index |
| `mouseRepel` | `true` | Idle dots get pushed away from the cursor |
| `respectReducedMotion` | `true` | With `prefers-reduced-motion: reduce`, dots stop drifting and twinkling; shapes still form, without the springy overshoot |
| `idleColor` | dark gray | `[r, g, b]` of floating dots |
| `activeColors` | Google blues | Array of `[r, g, b]`; each dot picks one for when it's recruited |
| `physics` | see below | Initial physics values |

### Methods

| Method | What it does |
|---|---|
| `attach(el, { shape? })` | Form on mouseenter, release on mouseleave. Returns a detach function |
| `form(el, spec?)` | Form a shape over the element now. Async; safe to call repeatedly |
| `release(el)` | Let the element's dots drift home |
| `releaseAll()` | Release everything |
| `set(patch)` / `get()` | Update / read physics values live |
| `registerShape(name, drawer)` | Add a named procedural shape |
| `registerLoader(prefix, loader)` | Add a shape source for a spec prefix |
| `preload(spec)` | Resolve a shape ahead of time (attach does this automatically) |
| `stats()` | `{ particles, assigned, activeShapes }`, for debugging and tests |
| `destroy()` | Stop the loop, remove the canvas and all listeners |

Multiple shapes can be formed at once: dots remember which element recruited them, and releasing one element never disturbs another's dots.

### Physics

Set at construction (`physics: {...}`) or live via `set()`:

| Key | Default | Feel |
|---|---|---|
| `formSpeed` | `0.45` | Spring stiffness toward targets. Lower is slower, dreamier |
| `elasticity` | `0.65` | 0 = dots glide in and stop dead, 1 = overshoot and wobble |
| `floatSpeed` | `1` | How fast idle dots cycle their drift |
| `floatAmount` | `1` | How far dots stray from home |

### The tuner

A drop-in dev panel with sliders for all four physics values:

```js
import { createTuner } from 'dotswarm/tuner';

const tuner = createTuner(field, { storageKey: 'my-tuning' }); // storageKey optional
// tuner.destroy() when done
```

Reset restores the values the field had when the tuner was created. With a `storageKey`, adjustments persist in localStorage across reloads. Find values you like, then bake them into your `physics` option.

## How it works

Two systems meet in the middle:

**The field.** Dots sit on a jittered grid, each drifting around its home on two incommensurate sine waves per axis (random amplitude, frequency, phase), so the motion never visibly repeats. Dots are never positioned directly; they accelerate toward a desired point with velocity and damping, which turns every state change into smooth motion for free.

**The shape pipeline.** Forming rasterizes the shape to an offscreen canvas and reads its pixels. Each pixel becomes a target point with probability proportional to its alpha, which is the trick behind the texture: opaque outline pixels almost always survive sampling, translucent fill pixels rarely do, so opacity is literally dot density. Each target then greedily claims the nearest free dot, which is why the dots already floating near the shape are the ones pulled in. Recruited dots spring to their targets (per-dot randomized stiffness so they don't move in lockstep), keep 35% of their wander so the formed shape breathes, and ease toward their active color.

The canvas is a fixed backdrop while content scrolls; active shapes re-anchor to their element's new position when scrolling pauses, and targets that would land off-screen are dropped.

## Gotchas

- **Serve over http for local images.** Browsers taint the canvas when it draws a `file://` image, which blocks pixel reading. The field catches this and warns instead of breaking. Text, inline SVG and registered shapes are unaffected.
- **Images need transparency.** Alpha is the only thing the sampler reads. A logo with a transparent background forms beautifully; an opaque photo forms a rectangle.
- **Load your font first.** Canvas text uses whatever is loaded at draw time. Call `document.fonts.load('500 100px YourFont')` early if your first formation might race the webfont.
- **SPA cleanup.** Call `destroy()` when the host view unmounts (in React, return it from a `useEffect`).

## Development

```bash
npm install        # playwright, for tests only
npm run demo       # serve the repo, showcase at /examples/
npm test           # end-to-end smoke test with real mouse input in Chrome
npm run gif        # re-record examples/showcase.gif (needs ffmpeg)
```

The test drives the showcase at `deviceScaleFactor: 2` because a fake DPR-1 screenshot once hid a Retina-only canvas scaling bug. Screenshots land in `test/output/`.

## License

MIT. Visual concept inspired by Google's [antigravity.google](https://antigravity.google/); this is an independent reimplementation.
