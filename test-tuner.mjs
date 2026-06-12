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

// mid-formation snapshot: with slower defaults the braces should still be gathering
await page.mouse.move(250, 420);
await page.waitForTimeout(600);
await page.screenshot({ path: 'tuner-mid-form.png' });
await page.waitForTimeout(3000);
await page.screenshot({ path: 'tuner-settled.png' });

// drag the elasticity slider to max and confirm config + persistence
const slider = page.locator('.tuner-row input').nth(1);
await slider.evaluate((el) => {
  el.value = 1;
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
const cfg = await page.evaluate(() => ({ ...CONFIG, stored: localStorage.getItem('antigravity-tuning') }));
console.log('after slider drag:', JSON.stringify(cfg));

// reset restores defaults
await page.click('#tuner-reset');
console.log('after reset:', await page.evaluate(() => JSON.stringify(CONFIG)));

// collapse works
await page.click('#tuner-toggle');
await page.screenshot({ path: 'tuner-collapsed.png' });

await browser.close();
