import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1000, height: 505 } });
page.on('console', (m) => console.log('[console]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

await page.goto('file://' + process.cwd() + '/index.html');
await page.waitForTimeout(1500);

const info = await page.evaluate(() => {
  const out = {};
  out.figtreeLoaded = document.fonts.check('500 100px Figtree');
  const panels = [...document.querySelectorAll('.panel')];
  for (const p of panels) {
    const rect = p.getBoundingClientRect();
    const pts = sampleShape(p.dataset.shape, rect);
    const xs = pts.map((q) => q.x);
    const ys = pts.map((q) => q.y);
    out[p.dataset.shape] = {
      rect: { l: rect.left, t: rect.top, w: rect.width, h: rect.height },
      count: pts.length,
      xRange: [Math.min(...xs) | 0, Math.max(...xs) | 0],
      yRange: [Math.min(...ys) | 0, Math.max(...ys) | 0],
    };
  }
  // simulate what activatePanel recruits for the LEFT panel
  releaseAll();
  activatePanel(panels[0]);
  const recruited = particles.filter((q) => q.assigned);
  const rx = recruited.map((q) => q.tx);
  out.leftRecruit = {
    count: recruited.length,
    txRange: [Math.min(...rx) | 0, Math.max(...rx) | 0],
  };
  releaseAll();
  return out;
});
console.log(JSON.stringify(info, null, 2));
await browser.close();
