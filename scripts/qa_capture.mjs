import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const PLAYWRIGHT_MOD = process.env.PLAYWRIGHT_PATH || '/tmp/owa-qa/node_modules/playwright-core';
const { chromium } = require(PLAYWRIGHT_MOD);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'qa_shots');
fs.mkdirSync(OUT, { recursive: true });

// Always typecheck and build dist/ before previewing (pass --no-build to skip)
const TSC_BIN = path.join(ROOT, 'node_modules', 'typescript', 'bin', 'tsc');
const VITE_BIN = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');
if (!process.argv.includes('--no-build')) {
  execFileSync(process.execPath, [TSC_BIN, '-p', 'tsconfig.json'], { cwd: ROOT, stdio: 'inherit' });
  execFileSync(process.execPath, [VITE_BIN, 'build'], { cwd: ROOT, stdio: 'inherit' });
}

// Spawn Vite CLI directly via current Node binary so SIGTERM reliably terminates preview (zero leaked port 5209!)
const server = spawn(process.execPath, [VITE_BIN, 'preview', '--port', '5209', '--strictPort'], {
  cwd: ROOT,
  env: process.env,
  stdio: 'pipe',
});

async function waitForServer(url, proc, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (proc.exitCode !== null) {
      throw new Error(`Preview server exited prematurely with code ${proc.exitCode}`);
    }
    try {
      const r = await fetch(url);
      if (r.ok && proc.exitCode === null) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 200));
  }
  throw new Error('Preview server timed out');
}

const SHOTS = [
  'title',
  'tutorial',
  'rules_manual',
  'veh_0', // Clara wagon (MakeHuman woman)
  'veh_1', // Dale pickup (MakeHuman man)
  'veh_2', // Maya sedan + 3 Hollow Walker backseat stowaways
  'veh_3', // Lou taxi + sleeping passenger
  'veh_4', // Officer Miller police cruiser (corrupted pale MakeHuman)
  'veh_5', // White cargo van (Doctor Visitor)
  'veh_6', // Med-4 ambulance (corrupted pale MakeHuman)
  'veh_7', // Toby hatch (MakeHuman man)
  'veh_8', // Final Visitor sedan (Doctor + Hollow Walker)
  'thermal_stowaways',
  'cold_cop_mirror',
  'cam2_rear_cctv',
  'rear_prowler',
  'shutter_breach',
  'jumpscare',
  'cover',
];

let browser;
try {
  await waitForServer('http://localhost:5209/', server);

  const chromeBin = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = await chromium.launch({
    ...(fs.existsSync(chromeBin) ? { executablePath: chromeBin } : {}),
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=metal',
      '--ignore-gpu-blocklist',
      '--mute-audio',
      '--window-size=1280,720',
    ],
  });

  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();

  const errors = [];
  page.on('console', (msg) => {
    if (msg.type() === 'error') errors.push(`console: ${msg.text()}`);
  });
  page.on('pageerror', (err) => errors.push(`pageerror: ${err.message}`));

  await page.goto('http://localhost:5209/', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => Boolean(window.__BOOTH9__), { timeout: 25000 });
  await page.waitForTimeout(900);

  const info = await page.evaluate(() => {
    const c = document.getElementById('viewport');
    const gl = c && c.getContext ? c.getContext('webgl2') : null;
    const dbg = gl ? gl.getExtension('WEBGL_debug_renderer_info') : null;
    return {
      gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown',
      bounceStats: window.__BOOTH9__?.bounceStats,
    };
  });
  console.log('RUNTIME_INFO:', JSON.stringify(info));

  // Measure real active FPS!
  const fps = await page.evaluate(async () => {
    let frames = 0;
    const t0 = performance.now();
    await new Promise((res) => {
      function f() {
        frames++;
        if (performance.now() - t0 >= 1200) res();
        else requestAnimationFrame(f);
      }
      requestAnimationFrame(f);
    });
    return Math.round((frames / (performance.now() - t0)) * 1000);
  });
  console.log('ACTIVE_FPS:', fps);

  // Capture all 19 visual QA screenshots (every vehicle + tutorial + rules + horror!)
  for (const name of SHOTS) {
    await page.evaluate((preset) => {
      window.__BOOTH9__.stageShot(preset);
    }, name);
    await page.waitForTimeout(420);
    await page.screenshot({ path: path.join(OUT, `${name}.png`), type: 'png' });
    console.log(`Captured ${name}.png`);
  }

  // Also test full Interactive Guided Tutorial E2E flow with REAL UI clicks & keyboard keys!
  await page.evaluate(() => {
    window.__BOOTH9__.stageShot('title');
  });
  await page.waitForTimeout(250);
  await page.click('#play-btn');
  await page.waitForTimeout(350);

  const tut1 = await page.evaluate(() => window.__BOOTH9__.sim.tutorialStep);
  await page.keyboard.press('KeyC'); // Open rules
  await page.waitForTimeout(200);
  await page.keyboard.press('KeyC'); // Close rules -> advances to check_pass
  await page.waitForTimeout(200);
  const tut2 = await page.evaluate(() => window.__BOOTH9__.sim.tutorialStep);

  // Fast-forward car stop cleanly so we test real pass/plate/flir/flood/intercom/gate keys
  await page.evaluate(() => {
    const sim = window.__BOOTH9__.sim;
    for (let i = 0; i < 260; i++) sim.step(0.05);
  });
  await page.waitForTimeout(200);
  await page.keyboard.press('KeyQ'); // Open pass
  await page.waitForTimeout(150);
  await page.keyboard.press('KeyQ'); // Close pass -> check_plate
  const tut3 = await page.evaluate(() => window.__BOOTH9__.sim.tutorialStep);

  await page.keyboard.press('Digit3'); // Plate cam -> check_thermal
  const tut4 = await page.evaluate(() => window.__BOOTH9__.sim.tutorialStep);

  await page.keyboard.press('Digit1'); // Thermal FLIR -> check_flood_mirror
  const tut5 = await page.evaluate(() => window.__BOOTH9__.sim.tutorialStep);

  await page.keyboard.press('KeyF'); // Floodlight
  await page.keyboard.press('KeyF'); // Turn off
  await page.keyboard.press('KeyD'); // Glance right at Side Mirror -> ask_intercom
  await page.keyboard.press('KeyW'); // Return center
  const tut6 = await page.evaluate(() => window.__BOOTH9__.sim.tutorialStep);

  await page.keyboard.press('KeyE'); // Intercom -> make_decision
  const tut7 = await page.evaluate(() => window.__BOOTH9__.sim.tutorialStep);

  await page.keyboard.press('KeyG'); // Open Gate -> complete!
  const tutDone = await page.evaluate(() => ({
    step: window.__BOOTH9__.sim.tutorialStep,
    approved: window.__BOOTH9__.sim.stats.correctApprovals,
  }));

  const actualTut = { tut1, tut2, tut3, tut4, tut5, tut6, tut7, tutDone };
  console.log('TUTORIAL_E2E:', JSON.stringify(actualTut));
  const expectedTut = {
    tut1: 'open_rules',
    tut2: 'check_pass',
    tut3: 'check_plate',
    tut4: 'check_thermal',
    tut5: 'check_flood_mirror',
    tut6: 'ask_intercom',
    tut7: 'make_decision',
    tutDoneStep: 'complete',
    tutDoneApproved: 1,
  };
  if (
    tut1 !== expectedTut.tut1 ||
    tut2 !== expectedTut.tut2 ||
    tut3 !== expectedTut.tut3 ||
    tut4 !== expectedTut.tut4 ||
    tut5 !== expectedTut.tut5 ||
    tut6 !== expectedTut.tut6 ||
    tut7 !== expectedTut.tut7 ||
    tutDone.step !== expectedTut.tutDoneStep ||
    tutDone.approved !== expectedTut.tutDoneApproved
  ) {
    errors.push(`tutorial_e2e_mismatch: got ${JSON.stringify(actualTut)}`);
  }

  console.log('ERRORS_COUNT:', errors.length);
  if (errors.length > 0) {
    console.error('ERRORS:', errors);
    process.exitCode = 1;
  }
} finally {
  if (browser) await browser.close();
  server.kill('SIGTERM');
}
