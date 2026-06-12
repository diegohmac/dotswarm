import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({
  viewport: { width: 1000, height: 505 },
  deviceScaleFactor: 2,
});
page.on('console', (m) => console.log('[console]', m.type(), m.text()));
page.on('pageerror', (e) => console.log('[pageerror]', e.message));

await page.goto('file://' + process.cwd() + '/index.html');
await page.waitForTimeout(1200);

// hero still works
await page.mouse.move(250, 200);
await page.waitForTimeout(2500);
await page.screenshot({ path: 'text-hero.png' });

// scroll down to the playground and type
await page.click('#word-input');
await page.waitForTimeout(600);
await page.keyboard.type('Diego', { delay: 80 });
await page.waitForTimeout(3500);
await page.screenshot({ path: 'text-word.png' });

// clearing the input releases the dots
await page.fill('#word-input', '');
await page.waitForTimeout(2000);
await page.screenshot({ path: 'text-cleared.png' });

const state = await page.evaluate(() => ({
  assigned: particles.filter((p) => p.assigned).length,
  active: activePanels.size,
}));
console.log('after clear:', JSON.stringify(state));

await browser.close();
