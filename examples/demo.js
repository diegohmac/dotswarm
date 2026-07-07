import { ParticleField } from '../src/field.js';
import { createTuner } from '../src/tuner.js';

const FONT = 'Figtree, Arial, sans-serif';

const field = new ParticleField({ font: FONT });

// the hero glyphs are demo-specific, registered through the plugin API
field.registerShape('braces', (ctx, w, h) => {
  const size = h * 0.66;
  ctx.font = `500 ${size}px ${FONT}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const offset = Math.min(w * 0.3, 430);
  ctx.globalAlpha = 0.2;
  ctx.fillText('{', w / 2 - offset, h / 2);
  ctx.fillText('}', w / 2 + offset, h / 2);
  ctx.globalAlpha = 1;
  ctx.lineWidth = 9;
  ctx.strokeText('{', w / 2 - offset, h / 2);
  ctx.strokeText('}', w / 2 + offset, h / 2);
});

field.registerShape('ring', (ctx, w, h) => {
  const s = Math.min(w, h);
  const ringR = s * 0.29;
  const circleR = s * 0.115;
  ctx.lineWidth = 7;
  for (let i = 0; i < 6; i++) {
    const ang = (i / 6) * Math.PI * 2 - Math.PI / 2;
    const cx = w / 2 + Math.cos(ang) * ringR;
    const cy = h / 2 + Math.sin(ang) * ringR;
    ctx.globalAlpha = 0.1;
    ctx.beginPath();
    ctx.arc(cx, cy, circleR, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, circleR, 0, Math.PI * 2);
    ctx.stroke();
  }
});

// make sure glyphs rasterize with the real font, not the fallback
document.fonts?.load?.('500 100px Figtree');

// hero panels form their data-shape on hover
for (const panel of document.querySelectorAll('.hero .panel')) {
  field.attach(panel);
}

// playground: the typed word becomes the section's shape
const wordInput = document.getElementById('word-input');
const playground = document.querySelector('.playground');
let typeTimer;
wordInput.addEventListener('input', () => {
  clearTimeout(typeTimer);
  typeTimer = setTimeout(() => {
    const word = wordInput.value.trim();
    if (word) field.form(playground, `text:${word}`);
    else field.release(playground);
  }, 250);
});

createTuner(field, { storageKey: 'antigravity-tuning' });

// hooks for tests and static screenshots:
// window.__field for assertions, ?hover=0|1 force-activates a hero panel
window.__field = field;
const forced = new URLSearchParams(location.search).get('hover');
if (forced !== null) {
  const panel = document.querySelectorAll('.hero .panel')[+forced];
  if (panel) document.fonts.ready.then(() => field.form(panel));
}
