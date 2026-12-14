import { chromium } from '/tmp/owa-qa/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const OUT = '/Users/maratarguinbaev/Dev/booth-9/qa_shots';
fs.mkdirSync(OUT, { recursive: true });

const URL = process.env.QA_URL || 'http://127.0.0.1:5209/';

const browser = await chromium.launch({
  executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  headless: true,
  args: [
    '--use-gl=angle',
    '--use-angle=metal',
    '--enable-webgl',
    '--ignore-gpu-blocklist',
    '--window-size=1280,720',
  ],
});

const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1 });
const errors = [];
let audio200 = 0;

page.on('response', (resp) => {
  if (resp.url().includes('/audio/') && resp.url().endsWith('.mp3') && resp.status() === 200) {
    audio200++;
  }
  if (resp.status() >= 400) {
    console.error(`[http.${resp.status()}]`, resp.url());
    errors.push(`HTTP ${resp.status()} ${resp.url()}`);
  }
});
page.on('requestfailed', (req) => {
  console.error('[req.failed]', req.url(), req.failure()?.errorText);
});
page.on('console', (msg) => {
  if (msg.type() === 'error') {
    console.error(`[console.error]`, msg.text());
    errors.push(msg.text());
  }
});
page.on('pageerror', (err) => {
  console.error('[pageerror]', err.message);
  errors.push(err.message);
});

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => {
  const b = document.getElementById('play-btn');
  return b && !b.disabled;
}, { timeout: 60000 });

await page.waitForTimeout(800);

// Measure Chrome Metal WebGL2 FPS
const fps = await page.evaluate(() => new Promise((resolve) => {
  let frames = 0;
  const t0 = performance.now();
  function step() {
    frames++;
    if (frames >= 45) resolve(Math.round((frames * 1000) / (performance.now() - t0)));
    else requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}));
console.log(`[QA] Measured Chrome Metal WebGL2 FPS: ${fps}`);

const shots = [
  ['01_title.png', 'title', 400],
  ['02_commuter_window.png', 'commuter', 550],
  ['03_thermal_stowaways.png', 'thermal_stowaways', 550],
  ['04_floodlight_reveal.png', 'floodlight_reveal', 550],
  ['05_cold_cop_mirror.png', 'cold_cop_mirror', 550],
  ['05b_cam2_rear_cctv.png', 'cam2_rear_cctv', 550],
  ['06_rear_prowler.png', 'rear_prowler', 550],
  ['07_shutter_breach.png', 'shutter_breach', 70],
  ['08_pass_inspect.png', 'pass_inspect', 400],
  ['09_jumpscare.png', 'jumpscare', 180],
  ['10_gameover_report.png', 'gameover', 400],
  ['cover_raw.png', 'cover', 600],
];

for (const [file, preset, waitMs] of shots) {
  await page.evaluate((p) => window.__BOOTH9__.stageShot(p), preset);
  await page.waitForTimeout(waitMs);
  await page.screenshot({ path: path.join(OUT, file) });
  console.log(`[QA] Saved ${file}`);
}

await browser.close();
console.log(`[QA] Audio HTTP 200 responses seen: ${audio200}`);
if (errors.length > 0) {
  console.error('[QA] Errors detected:', errors);
  process.exit(1);
}
console.log('[QA] All 11 BOOTH 9 shots captured cleanly with ZERO errors!');
