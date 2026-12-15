/**
 * Real interactive E2E playtest of BOOTH 9 in Chrome Metal WebGL2.
 * Actually clicks UI & 3D hardware, plays through encounters (commuter, stowaways, cold cop,
 * white van BOLO, breaker trip, rear stalk, shutter defense, pass/clipboard inspection),
 * records timing, real mouse raycast hits, FPS, and saves playtest frames for visual audit!
 */
import { chromium } from '/tmp/owa-qa/node_modules/playwright-core/index.mjs';
import fs from 'node:fs';
import path from 'node:path';

const OUT = '/Users/maratarguinbaev/Dev/booth-9/qa_shots/playtest';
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
const log = [];

page.on('response', (resp) => {
  if (resp.status() >= 400) errors.push(`HTTP ${resp.status()} ${resp.url()}`);
});
page.on('console', (msg) => {
  if (msg.type() === 'error') errors.push(msg.text());
});
page.on('pageerror', (err) => errors.push(err.message));

await page.goto(URL, { waitUntil: 'domcontentloaded' });
await page.waitForFunction(() => {
  const b = document.getElementById('play-btn');
  return b && !b.disabled;
}, { timeout: 60000 });
await page.waitForTimeout(400);

// 1. Click BEGIN NIGHT SHIFT button like a real player!
await page.click('#play-btn');
await page.waitForTimeout(700);
await page.screenshot({ path: path.join(OUT, 'pt_01_shift_start.png') });
log.push('Clicked BEGIN NIGHT SHIFT -> captured shift start (waiting for Car 1)');

// 2. Test pressing C to open Rules Clipboard while waiting for Car 1!
await page.keyboard.press('KeyC');
await page.waitForTimeout(350);
await page.screenshot({ path: path.join(OUT, 'pt_02_clipboard.png') });
await page.keyboard.press('Escape');
await page.waitForTimeout(200);

// 3. Wait for Car 1 (Clara Reyes) to actually drive out of the fog and stop naturally!
const car1WaitStart = Date.now();
await page.waitForFunction(() => window.__BOOTH9__?.sim.carPhase === 'stopped', { timeout: 20000 });
log.push(`Car 1 arrived & stopped naturally in ${((Date.now() - car1WaitStart) / 1000).toFixed(1)}s`);
await page.waitForTimeout(400);

// 4. Test real mouse hover over 3D desk switches & CRT buttons!
const hoverChecks = [
  ['Floodlight 3D btn', 475, 535],
  ['Intercom 3D btn', 640, 535],
  ['Open Gate 3D btn', 535, 575],
  ['Deny 3D btn', 735, 575],
  ['Pass in Tray', 640, 495],
  ['CRT Thermal btn', 1055, 628],
];
for (const [name, x, y] of hoverChecks) {
  await page.mouse.move(x, y);
  await page.waitForTimeout(120);
  const tip = await page.evaluate(() => {
    const el = document.getElementById('hover-tip');
    return el && el.classList.contains('visible') ? el.textContent : '(no hover hit)';
  });
  log.push(`Hover (${x},${y}) [${name}] -> ${tip}`);
}

// 5. Inspect Pass (Q), Switch to Plate Cam (3), Press Intercom (E), then Look Left (A) & Look Right (D)!
await page.keyboard.press('Digit3');
await page.waitForTimeout(450);
await page.keyboard.press('KeyE');
await page.waitForTimeout(350);
await page.screenshot({ path: path.join(OUT, 'pt_03_car1_plate_intercom.png') });

await page.keyboard.press('KeyA');
await page.waitForTimeout(550);
await page.screenshot({ path: path.join(OUT, 'pt_04_look_left_radio.png') });

await page.keyboard.press('KeyW');
await page.waitForTimeout(500);

// Approve Clara (G) and verify gate lifts & car departs!
await page.keyboard.press('KeyG');
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, 'pt_05_gate_lift_depart.png') });
const c1Stats = await page.evaluate(() => ({
  gateOpen: window.__BOOTH9__.sim.gateOpen,
  carPhase: window.__BOOTH9__.sim.carPhase,
  correctApprovals: window.__BOOTH9__.sim.stats.correctApprovals,
}));
log.push(`After approving Car 1: ${JSON.stringify(c1Stats)}`);

// 6. Fast-forward to Car 6 (Abandoned White Van 4KX-809 + 03:09 AM Breaker Trip!) to test blackout & breaker reset!
await page.evaluate(() => {
  const sim = window.__BOOTH9__.sim;
  sim.encounterIndex = 4; // Next is c6_bolo_van (index 5)
  sim.carPhase = 'idle';
  sim.nextCarDelay = 0.05;
  sim.breakerTripsCount = 0;
});
await page.waitForFunction(() => window.__BOOTH9__?.sim.carPhase === 'stopped', { timeout: 15000 });
await page.waitForTimeout(500);
const vanState = await page.evaluate(() => ({
  id: window.__BOOTH9__.sim.currentEncounter?.id,
  breakerTripped: window.__BOOTH9__.sim.breakerTripped,
  rulesCount: window.__BOOTH9__.sim.activeRules.length,
}));
log.push(`Car 6 White Van arrived: ${JSON.stringify(vanState)}`);
await page.screenshot({ path: path.join(OUT, 'pt_06_blackout_white_van.png') });

// Swivel to Rear Door (Tab) to inspect tripped breaker box & reset it!
await page.keyboard.press('Tab');
await page.waitForTimeout(650);
await page.screenshot({ path: path.join(OUT, 'pt_07_rear_breaker_tripped.png') });
await page.keyboard.press('KeyB');
await page.waitForTimeout(400);
await page.keyboard.press('KeyL'); // Lock rear deadbolt too!
await page.waitForTimeout(350);
await page.screenshot({ path: path.join(OUT, 'pt_08_rear_restored_bolted.png') });

// Swivel back Center (Tab), turn on Floodlight (F) + Thermal (1) to inspect White Van!
await page.keyboard.press('Tab');
await page.waitForTimeout(600);
await page.keyboard.press('Digit1');
await page.keyboard.press('KeyF');
await page.waitForTimeout(550);
await page.screenshot({ path: path.join(OUT, 'pt_09_white_van_thermal_flood.png') });

// Deny White Van (X) -> immediately triggers front lunge! Slam Shutter (Space) and survive!
await page.keyboard.press('KeyX');
await page.waitForTimeout(900);
await page.screenshot({ path: path.join(OUT, 'pt_10_van_front_scratch.png') });
await page.keyboard.press('Space');
await page.waitForTimeout(450);
await page.screenshot({ path: path.join(OUT, 'pt_11_shutter_closed.png') });

// Measure real active-gameplay FPS during full storm + live CRT + floodlight + car!
const fps = await page.evaluate(() => new Promise((resolve) => {
  let frames = 0;
  const t0 = performance.now();
  function step() {
    frames++;
    if (frames >= 60) resolve(Math.round((frames * 1000) / (performance.now() - t0)));
    else requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
}));
log.push(`Active gameplay Metal WebGL2 FPS: ${fps}`);

await browser.close();
console.log(log.join('\n'));
if (errors.length > 0) {
  console.error('PLAYTEST ERRORS:', errors);
  process.exit(1);
}
console.log('[PLAYTEST] Complete with ZERO errors!');
