import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome' });

// 1) lucide icon over file:// (CDN fetch must work from a null origin)
let page = await browser.newPage({
  viewport: { width: 1000, height: 505 },
  deviceScaleFactor: 2,
});
page.on('console', (m) => console.log('[file console]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[file pageerror]', e.message));
await page.goto('file://' + process.cwd() + '/index.html');
await page.waitForTimeout(1500);
await page.mouse.move(700, 200);
await page.waitForTimeout(3500);
await page.screenshot({ path: 'shape-lucide.png' });
await page.close();

// 2) local PNG over http (file:// would taint the canvas)
page = await browser.newPage({
  viewport: { width: 1000, height: 505 },
  deviceScaleFactor: 2,
});
page.on('console', (m) => console.log('[http console]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[http pageerror]', e.message));
await page.goto('http://localhost:8765/index.html');
await page.evaluate(() => {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#000';
  ctx.beginPath();
  ctx.arc(256, 256, 180, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = 'destination-out';
  ctx.beginPath();
  ctx.arc(256, 256, 95, 0, Math.PI * 2);
  ctx.fill();
  document.querySelectorAll('.panel')[1].dataset.shape = canvas.toDataURL('image/png');
});
await page.waitForTimeout(800);
await page.mouse.move(700, 200);
await page.waitForTimeout(3500);
await page.screenshot({ path: 'shape-png.png' });

await browser.close();
