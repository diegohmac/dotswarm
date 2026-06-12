import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({
  viewport: { width: 1000, height: 505 },
  deviceScaleFactor: 2,
});

page.on('console', (m) => console.log('[console]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

await page.goto('file://' + process.cwd() + '/index.html');
await page.waitForTimeout(1500);

const rects = await page.evaluate(() =>
  [...document.querySelectorAll('.panel')].map((p) => {
    const r = p.getBoundingClientRect();
    return { shape: p.dataset.shape, left: r.left, top: r.top, width: r.width, height: r.height };
  })
);
console.log('panel rects:', JSON.stringify(rects));

// real hover over left panel
await page.mouse.move(250, 420);
await page.waitForTimeout(2500);
await page.screenshot({ path: 'real-left.png' });

// sweep to right panel like a user would
await page.mouse.move(500, 400, { steps: 10 });
await page.mouse.move(750, 420, { steps: 10 });
await page.waitForTimeout(400);
await page.screenshot({ path: 'real-transition.png' });
await page.waitForTimeout(2500);
await page.screenshot({ path: 'real-right.png' });

await browser.close();
