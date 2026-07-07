/*
 * Records the README showcase gif: hover both hero panels, then type in the
 * playground. Output: examples/showcase.gif (requires ffmpeg).
 */
import { execFileSync } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import { chromium } from 'playwright';
import { startServer } from './server.mjs';

const OUT = new URL('./output/', import.meta.url).pathname;
const GIF = new URL('../examples/showcase.gif', import.meta.url).pathname;
await mkdir(OUT, { recursive: true });

const root = new URL('..', import.meta.url).pathname;
const { port, close } = await startServer(root);

const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage({
  viewport: { width: 1100, height: 620 },
  recordVideo: { dir: OUT, size: { width: 1100, height: 620 } },
});

await page.goto(`http://127.0.0.1:${port}/examples/`);
await page.waitForTimeout(800);
// keep the gif clean: no tuner panel
await page.evaluate(() => document.querySelector('.ag-tuner')?.remove());
await page.waitForTimeout(1200);

// braces
await page.mouse.move(275, 250, { steps: 12 });
await page.waitForTimeout(2600);

// heart svg
await page.mouse.move(825, 250, { steps: 25 });
await page.waitForTimeout(2600);

// playground word
await page.click('#word-input');
await page.waitForTimeout(600);
await page.keyboard.type('dotswarm', { delay: 110 });
await page.waitForTimeout(2800);

const video = page.video();
await page.close();
const webm = await video.path();
await browser.close();
await close();

execFileSync('ffmpeg', [
  '-y',
  '-ss', '0.8',
  '-i', webm,
  '-vf',
  'fps=10,scale=720:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=64[p];[b][p]paletteuse=dither=bayer:bayer_scale=5',
  '-loop', '0',
  GIF,
]);
await rm(webm);
console.log('wrote', GIF);
