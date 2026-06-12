import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({ viewport: { width: 1000, height: 505 } });
page.on('console', (m) => console.log('[console]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

await page.goto('file://' + process.cwd() + '/index.html');
await page.waitForTimeout(1200);

await page.mouse.move(250, 420);
await page.waitForTimeout(2500);

const state = await page.evaluate(() => {
  const assigned = particles.filter((p) => p.assigned);
  const blue = particles.filter((p) => p.active > 0.5);
  const xs = blue.map((p) => p.x);
  return {
    hovered: hoveredPanel ? hoveredPanel.dataset.shape : null,
    assignedCount: assigned.length,
    assignedTxRange: assigned.length
      ? [Math.min(...assigned.map((p) => p.tx)) | 0, Math.max(...assigned.map((p) => p.tx)) | 0]
      : null,
    blueCount: blue.length,
    blueXRange: blue.length ? [Math.min(...xs) | 0, Math.max(...xs) | 0] : null,
    blueRightHalf: blue.filter((p) => p.x > 500).length,
    particleCount: particles.length,
    canvasW: W,
    canvasH: H,
  };
});
console.log(JSON.stringify(state, null, 2));
await page.screenshot({ path: 'debug-left-hover.png' });
await browser.close();
