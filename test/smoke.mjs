/*
 * End-to-end smoke test: drives the demo with real mouse input in Chrome
 * at deviceScaleFactor 2 (fake DPR-1 screenshots once hid a Retina-only
 * scaling bug). Screenshots land in test/output/.
 *
 * Keep hover coordinates away from the bottom-right corner: the tuning
 * panel sits there and swallows the section's mouseenter.
 */
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startServer } from './server.mjs';

const OUT = new URL('./output/', import.meta.url).pathname;
await mkdir(OUT, { recursive: true });

const root = new URL('..', import.meta.url).pathname;
const { port, close } = await startServer(root);

let failures = 0;
function check(name, ok, detail = '') {
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `  (${detail})` : ''}`);
  if (!ok) failures++;
}

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({
  viewport: { width: 1000, height: 505 },
  deviceScaleFactor: 2,
});
page.on('pageerror', (e) => check('no page errors', false, e.message));

await page.goto(`http://127.0.0.1:${port}/examples/`);
await page.waitForTimeout(1200);
await page.screenshot({ path: OUT + 'idle.png' });

const stats = () => page.evaluate(() => window.__field.stats());

// hero left: braces form on hover, on the left half only
await page.mouse.move(250, 200);
await page.waitForTimeout(2500);
let s = await stats();
check('braces recruit dots', s.assigned > 300, `assigned=${s.assigned}`);
await page.screenshot({ path: OUT + 'braces.png' });

// hero right: bolt from a static svg file
await page.mouse.move(700, 200, { steps: 10 });
await page.waitForTimeout(2500);
s = await stats();
check('svg file recruits dots', s.assigned > 200, `assigned=${s.assigned}`);
check('one shape active after panel switch', s.activeShapes === 1);
await page.screenshot({ path: OUT + 'svg.png' });

// playground: typing forms the word, clearing releases it
await page.click('#word-input');
await page.waitForTimeout(600);
await page.keyboard.type('Diego', { delay: 60 });
await page.waitForTimeout(3000);
s = await stats();
check('typed word recruits dots', s.assigned > 300, `assigned=${s.assigned}`);
await page.screenshot({ path: OUT + 'word.png' });

await page.fill('#word-input', '');
await page.waitForTimeout(1000);
s = await stats();
check('clearing input releases dots', s.assigned === 0, `assigned=${s.assigned}`);

// image shape: PNG with transparency, served over http
await page.evaluate(() =>
  window.__field.form(document.querySelector('.playground'), '/test/fixtures/star.png')
);
await page.waitForTimeout(2500);
s = await stats();
check('png shape recruits dots', s.assigned > 200, `assigned=${s.assigned}`);
await page.screenshot({ path: OUT + 'png.png' });
await page.evaluate(() =>
  window.__field.release(document.querySelector('.playground'))
);

// inline svg markup passed directly as the shape spec
await page.evaluate(() =>
  window.__field.form(
    document.querySelector('.playground'),
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">' +
      '<circle cx="12" cy="12" r="9" fill="#000" fill-opacity="0.16" ' +
      'stroke="#000" stroke-width="0.45"/></svg>'
  )
);
await page.waitForTimeout(2500);
s = await stats();
check('inline svg recruits dots', s.assigned > 200, `assigned=${s.assigned}`);
await page.screenshot({ path: OUT + 'inline-svg.png' });
await page.evaluate(() =>
  window.__field.release(document.querySelector('.playground'))
);

// tuner: slider drives physics, reset restores
const before = await page.evaluate(() => window.__field.get().elasticity);
await page
  .locator('.ag-tuner-row input')
  .nth(1)
  .evaluate((el) => {
    el.value = 1;
    el.dispatchEvent(new Event('input', { bubbles: true }));
  });
const after = await page.evaluate(() => window.__field.get().elasticity);
check('tuner slider sets physics', after === 1 && before !== 1);
await page.click('.ag-tuner-reset');
const reset = await page.evaluate(() => window.__field.get().elasticity);
check('tuner reset restores defaults', reset === before, `value=${reset}`);

// teardown is clean
await page.evaluate(() => window.__field.destroy());
const canvases = await page.evaluate(() => document.querySelectorAll('canvas').length);
check('destroy removes the canvas', canvases === 0);

await browser.close();
await close();

console.log(failures ? `\n${failures} check(s) failed` : '\nall checks passed');
process.exit(failures ? 1 : 0);
