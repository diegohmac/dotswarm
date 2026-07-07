/*
 * Optional dev panel for live-tuning a ParticleField's physics.
 *
 *   import { createTuner } from 'antigravity-particles/tuner';
 *   const tuner = createTuner(field, { storageKey: 'my-tuning' });
 *
 * Reset restores the values the field had when the tuner was created.
 * Pass storageKey to persist adjustments in localStorage between reloads.
 */

const SLIDERS = [
  { key: 'formSpeed', label: 'Form speed', min: 0.05, max: 1.5, step: 0.05 },
  { key: 'elasticity', label: 'Elasticity', min: 0, max: 1, step: 0.01 },
  { key: 'floatSpeed', label: 'Float speed', min: 0, max: 3, step: 0.05 },
  { key: 'floatAmount', label: 'Float drift', min: 0, max: 3, step: 0.05 },
];

const STYLE_ID = 'ag-tuner-style';
const CSS = `
.ag-tuner {
  position: fixed; right: 20px; bottom: 20px; z-index: 2147483647;
  width: 250px; padding: 14px 16px; box-sizing: border-box;
  background: #fff; border: 1px solid #e8eaed; border-radius: 14px;
  box-shadow: 0 8px 28px rgba(60, 64, 67, 0.15);
  font: 13px/1.4 system-ui, sans-serif; color: #1f1f1f;
}
.ag-tuner * { box-sizing: border-box; }
.ag-tuner-head { display: flex; align-items: center; justify-content: space-between; margin-bottom: 12px; }
.ag-tuner-head strong { font-weight: 600; }
.ag-tuner-actions button {
  font: inherit; font-size: 12px; font-weight: 500; color: #5f6368;
  background: none; border: 1px solid #e8eaed; border-radius: 999px;
  padding: 3px 10px; margin-left: 4px; cursor: pointer;
}
.ag-tuner-actions button:hover { color: #1f1f1f; border-color: #cdd1d6; }
.ag-tuner.ag-collapsed { width: auto; }
.ag-tuner.ag-collapsed .ag-tuner-body, .ag-tuner.ag-collapsed .ag-tuner-reset { display: none; }
.ag-tuner.ag-collapsed .ag-tuner-head { margin-bottom: 0; gap: 12px; }
.ag-tuner-row { display: block; margin-bottom: 12px; }
.ag-tuner-row:last-child { margin-bottom: 2px; }
.ag-tuner-row .ag-lbl { display: flex; justify-content: space-between; color: #5f6368; margin-bottom: 4px; }
.ag-tuner-row .ag-val { font-variant-numeric: tabular-nums; color: #1f1f1f; }
.ag-tuner-row input[type='range'] { width: 100%; margin: 0; accent-color: #1a73e8; }
`;

export function createTuner(field, { container = document.body, storageKey = null } = {}) {
  const defaults = field.get();

  if (storageKey) {
    try {
      field.set(JSON.parse(localStorage.getItem(storageKey) || '{}'));
    } catch (_) {
      /* corrupted storage: keep the field's values */
    }
  }

  if (!document.getElementById(STYLE_ID)) {
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = CSS;
    document.head.appendChild(style);
  }

  const persist = () => {
    if (!storageKey) return;
    try {
      localStorage.setItem(storageKey, JSON.stringify(field.get()));
    } catch (_) {
      /* storage unavailable: tuning still works, just not remembered */
    }
  };

  const root = document.createElement('aside');
  root.className = 'ag-tuner';
  root.innerHTML =
    '<div class="ag-tuner-head"><strong>Particle tuning</strong>' +
    '<div class="ag-tuner-actions">' +
    '<button type="button" class="ag-tuner-reset">Reset</button>' +
    '<button type="button" class="ag-tuner-toggle">Hide</button>' +
    '</div></div><div class="ag-tuner-body"></div>';

  const body = root.querySelector('.ag-tuner-body');
  const refreshers = [];
  for (const s of SLIDERS) {
    const row = document.createElement('label');
    row.className = 'ag-tuner-row';
    row.innerHTML =
      `<span class="ag-lbl">${s.label} <span class="ag-val"></span></span>` +
      `<input type="range" min="${s.min}" max="${s.max}" step="${s.step}">`;
    const input = row.querySelector('input');
    const val = row.querySelector('.ag-val');
    const refresh = () => {
      input.value = field.get()[s.key];
      val.textContent = Number(field.get()[s.key]).toFixed(2);
    };
    input.addEventListener('input', () => {
      field.set({ [s.key]: +input.value });
      val.textContent = Number(input.value).toFixed(2);
      persist();
    });
    refresh();
    refreshers.push(refresh);
    body.appendChild(row);
  }

  root.querySelector('.ag-tuner-reset').addEventListener('click', () => {
    field.set(defaults);
    for (const refresh of refreshers) refresh();
    persist();
  });

  const toggle = root.querySelector('.ag-tuner-toggle');
  toggle.addEventListener('click', () => {
    const collapsed = root.classList.toggle('ag-collapsed');
    toggle.textContent = collapsed ? 'Show' : 'Hide';
  });

  container.appendChild(root);

  return {
    element: root,
    destroy() {
      root.remove();
    },
  };
}
