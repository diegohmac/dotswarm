# Antigravity particle effect

A recreation of the hover effect on [antigravity.google](https://antigravity.google/): a field of dots that floats around lazily until you hover a section, at which point the dots nearest to that section get pulled in and arrange themselves into a symbol. Built with plain HTML, CSS and canvas. No frameworks, no build step.

## Running it

Open `index.html` in a browser. That's it.

The only exception is if you point a section at a local PNG: browsers refuse to read pixels from images loaded over `file://`, so in that case serve the folder first:

```bash
python3 -m http.server 8765
# then open http://localhost:8765
```

Built-in shapes, text, and Lucide icons all work fine when opening the file directly.

## Files

| File | What it is |
|---|---|
| `index.html` | The three sections and the tuning panel shell |
| `style.css` | Page styling, tuning panel, playground input |
| `main.js` | Everything else: particle field, physics, shape pipeline, UI wiring |
| `test-*.mjs` | Playwright scripts used to verify behavior with real mouse input |

## The big picture

There are two independent systems that meet in the middle:

1. **A particle field.** A couple thousand dots in a fixed full-viewport canvas behind the page content. Each dot has a "home" position on a jittered grid and drifts around it forever.
2. **A shape pipeline.** When a section activates (hover, or typing in the playground), its symbol is rasterized to a hidden canvas, converted into a few hundred target points, and each target recruits the nearest free dot. Recruited dots spring to their targets and turn blue. When the section deactivates they're released and drift home.

The pipeline never cares what the symbol is. Braces, a ring of circles, a Lucide icon, a PNG logo, a typed word: by the time sampling happens it's all just pixels with an alpha channel.

## The particle field

`buildParticles()` lays dots on a grid (`SPACING = 26px`) with up to 9px of random offset per dot, so the field looks organic instead of ruled. Each particle stores:

- `hx, hy`: its home position
- `x, y, vx, vy`: current position and velocity
- wander parameters: two sine waves per axis with random amplitude (2.5 to 7px), frequency, and phase
- `size`, `alpha`, a twinkle speed, and a personal blue from a small Google-blue palette
- `stiff`: its personal spring stiffness, randomized so recruited dots don't move in lockstep
- `assigned`, `owner`, `tx, ty`, `active`: recruitment state

### Why the dots feel alive

Three things stack up:

**Wander.** Every frame, each dot's resting point is displaced by `sin`/`cos` waves with per-dot randomized parameters. Two incommensurate frequencies per axis means the motion never visibly repeats. The wander runs on accumulated phase (`p.p1 += p.f1 * dt * floatSpeed`) rather than absolute time, which is what lets the Float speed slider change smoothly instead of teleporting every dot.

**Springs, not positions.** Dots are never placed anywhere directly. They always accelerate toward a desired point and carry velocity with damping, so every change of state (recruit, release, resize) turns into smooth motion for free.

**Mouse repulsion.** Idle dots within 90px of the cursor get pushed away, scaled by how close they are. Recruited dots ignore the mouse so you can't break a formed symbol by moving over it.

## The shape pipeline

This is the heart of the effect, in `activatePanel()` and `sampleShape()`.

### Step 1: draw the symbol on a hidden canvas

Each shape source boils down to a "drawer", a function `(ctx, w, h)` that paints the symbol in black onto an offscreen canvas the size of the section. The drawers:

- `braces` draws `{` and `}` as 66%-of-section-height font glyphs
- `ring` draws six stroked circles arranged in a ring
- `text:whatever` draws the string, auto-shrinking the font until it fits 85% of the section width
- `lucide:rocket` fetches the icon's SVG from a CDN and rasterizes it
- anything else is treated as an image URL and drawn centered at 62% of the section size

### Step 2: alpha is density

The clever bit that produces the "dense outline, scattered interior" texture from the original site. Every drawer paints in two passes:

- the symbol's **fill** (or fat stroke, for Lucide icons) at low opacity, around 0.15 to 0.3
- the symbol's **outline** as a thin stroke at full opacity

Then `sampleShape()` reads the pixels with `getImageData()`, walks them on a 3px grid, and keeps each pixel as a target point with probability proportional to its alpha (`random * 255 < alpha * 0.24`). Opaque outline pixels almost always survive; translucent fill pixels rarely do. Pixel opacity literally becomes dot density, and you can art-direct the texture just by choosing opacities. Each surviving point gets ±4px of jitter so the result never looks like a pixel grid, and the list is shuffled and capped at `MAX_TARGETS = 850`.

Targets that fall outside the viewport are thrown away, since the dot field only exists on screen and an off-screen target would just drag a dot to the edge and pin it there.

### Step 3: recruitment, nearest dot wins

For each target point, scan the free dots near the section (its rect padded by 240px) and grab the closest one:

```js
for (const t of targets) {
  let best = nearest free particle to t;
  best.assigned = true;
  best.owner = panel;
  best.tx = t.x; best.ty = t.y;
}
```

This greedy nearest-neighbor pass is why the effect reads as "the dots close to the symbol get attracted": targets simply claim whatever was already floating nearby. It's O(targets × candidates), roughly a million distance checks, but it runs once per activation, not per frame, so nobody notices.

### Step 4: springs pull them in

Every frame, each dot accelerates toward its desired point:

```js
// recruited                      // idle
desired = target + wander * 0.35  desired = home + wander
stiff   = p.stiff * formSpeed     stiff   = 0.015
damp    = 0.8 + elasticity * 0.17 damp    = 0.9

v = (v + (desired - pos) * stiff) * damp
pos += v
```

Stiffness is how hard the spring pulls, damping is how much velocity survives each frame. High damping with decent stiffness gives overshoot and wobble, which is exactly what the Elasticity slider controls. Recruited dots keep 35% of their wander so a formed symbol still breathes instead of freezing.

### Step 5: color and size

Each dot carries an `active` value that eases toward 1 when recruited and 0 when released. It drives a lerp from the idle near-black to that dot's personal blue, an alpha boost, and a slight size increase. Because it eases rather than switches, dots visibly "light up" as they join the symbol and fade as they leave.

## Sections and ownership

Recruited dots remember which section owns them (`p.owner`). Activating a section only releases *its own* dots before re-recruiting, so the hero braces and the playground word can be formed at the same time without stealing from each other.

Activation comes from two sources:

- **Hover** on the two hero panels (`mouseenter` adds the panel to `activePanels` and activates it, `mouseleave` removes and releases)
- **Typing** in the playground input. On each keystroke (debounced 250ms) the section's shape is set to `text:<value>` and re-activated. Clearing the input releases the dots.

Shape loading is async (icons and images may hit the network), so `activatePanel()` re-checks that the section is still active after the drawer resolves. Shapes are also pre-fetched at page load and cached, so the first hover never waits; failed loads are evicted from the cache and retried on the next activation.

The canvas itself is `position: fixed`, a backdrop that doesn't scroll with the page. Section rects are viewport-relative, so this mostly just works; the one case that needs care is scrolling *while* a shape is formed, so a scroll listener re-anchors all active shapes 150ms after scrolling stops.

## The tuning panel

The card in the bottom-right corner writes directly into `CONFIG`, which the physics reads every frame. Values persist in `localStorage`; Reset restores `DEFAULTS`.

| Slider | Config key | What it actually does |
|---|---|---|
| Form speed | `formSpeed` | Multiplies spring stiffness toward targets. Lower is slower, dreamier formation |
| Elasticity | `elasticity` | Maps to damping (`0.8 + e * 0.17`). At 0 dots glide in and stop dead, at 1 they overshoot and wobble |
| Float speed | `floatSpeed` | Multiplies wander frequency, how fast idle dots cycle their drift |
| Float drift | `floatAmount` | Multiplies wander amplitude, how far dots stray from home |

When you find values you like, copy them into `DEFAULTS` at the top of `main.js`. That becomes the new baseline and the Reset target.

## Adding your own shapes

Point any section's `data-shape` at one of:

```html
<section class="panel" data-shape="braces">          <!-- built-in -->
<section class="panel" data-shape="ring">            <!-- built-in -->
<section class="panel" data-shape="text:Hello">      <!-- any string, page font -->
<section class="panel" data-shape="lucide:rocket">   <!-- any lucide.dev icon name -->
<section class="panel" data-shape="logo.png">        <!-- any transparent image -->
```

Notes per source:

- **Text font** is the `SHAPE_FONT` constant in `main.js`. Any webfont the page has loaded works.
- **Lucide icons** are stroke-only, so the loader draws them twice to fake the fill/outline density: once with the icon's native fat stroke at 14% opacity, once with a thin opaque stroke. Tweak those numbers in `loadLucide()` to taste.
- **Images** need a transparent background, because alpha is the only thing the sampler reads. A logo with transparency forms beautifully; an opaque photo would just form a solid rectangle. Resolution matters too, there's no vector to rescale.
- A brand-new procedural shape is just another function in the `SHAPES` map with the signature `(ctx, w, h)`. Paint translucent where you want scattered dots and opaque where you want dense edges.

## Gotchas learned the hard way

- **Retina scaling.** The canvas backing store is sized `viewport × devicePixelRatio`, and the element must be pinned to viewport size with CSS (`width: 100%; height: 100%`). Without that, an absolutely positioned canvas keeps its intrinsic size and everything renders at 2x on Retina screens while looking fine at 1x. This shipped broken once; screenshots at DPR 1 hid it.
- **Tainted canvas.** `getImageData()` throws if the canvas ever drew an image the browser considers cross-origin, which includes local files opened over `file://`. The sampler catches this and logs a warning telling you to serve over http.
- **Font timing.** Canvas text uses whatever font is loaded at draw time, with no reflow later. The page preloads Figtree (`document.fonts.load`) so the braces don't rasterize with a fallback font on a cold cache.
- **Slider-driven time.** Anything multiplied into absolute time jumps when the multiplier changes. The wander uses per-frame phase accumulation so Float speed can be dragged live.

## Tests

The `test-*.mjs` scripts use Playwright with your installed Chrome (`channel: 'chrome'`) and real mouse events at `deviceScaleFactor: 2`, since fake DPR-1 screenshots are exactly how the Retina bug slipped through.

```bash
node test-hover.mjs    # hover both hero panels, screenshot idle/formed states
node test-text.mjs     # type in the playground, verify formation and release
node test-shapes.mjs   # lucide over file://, PNG over http (starts no server itself)
node test-tuner.mjs    # slider changes, persistence, reset, collapse
```

There's also a hands-free hook for static screenshots: `index.html?hover=0` or `?hover=1` force-activates a hero panel once fonts are ready.
