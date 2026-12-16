/**
 * Interactive E2E playtest of BOOTH 9 in muted Chrome Metal WebGL2.
 * Spawns its own Vite preview server, plays through Car #1, Car #6 White Van blackout
 * (1.6s hold-to-reset breaker + Rear Mag-Lock), Floodlight + Thermal FLIR inspection,
 * and 3-sided Blast Shutter defense, then verifies FPS and zero console/page errors.
 */
import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { stripVTControlCharacters } from 'node:util';

const require = createRequire(import.meta.url);
function loadPlaywright() {
  const candidates = [
    process.env.PLAYWRIGHT_PATH,
    'playwright-core',
    '/tmp/owa-qa/node_modules/playwright-core',
  ].filter(Boolean);
  for (const mod of candidates) {
    try {
      return require(mod);
    } catch {
      // try next candidate
    }
  }
  throw new Error('playwright-core not found; set PLAYWRIGHT_PATH or install playwright-core');
}
const { chromium } = loadPlaywright();

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'qa_shots', 'playtest');
fs.mkdirSync(OUT, { recursive: true });

const PORT = process.env.PLAYTEST_PORT || '5210';
const URL = process.env.QA_URL || `http://127.0.0.1:${PORT}/`;
const VITE_BIN = path.join(ROOT, 'node_modules', 'vite', 'bin', 'vite.js');

if (!process.env.QA_URL && !process.argv.includes('--no-build')) {
  execFileSync(process.execPath, [VITE_BIN, 'build'], { cwd: ROOT, stdio: 'inherit' });
}

let serverOutput = '';
let serverSpawnError = null;
let serverListening = false;
const server = process.env.QA_URL
  ? null
  : spawn(process.execPath, [VITE_BIN, 'preview', '--host', '127.0.0.1', '--port', PORT, '--strictPort'], {
      cwd: ROOT,
      env: process.env,
      stdio: 'pipe',
    });

if (server) {
  const appendOutput = (chunk) => {
    serverOutput = (serverOutput + String(chunk)).slice(-4096);
  };
  server.stderr?.on('data', appendOutput);
  server.stdout?.on('data', (chunk) => {
    appendOutput(chunk);
    const clean = stripVTControlCharacters(serverOutput);
    if (clean.includes(`http://127.0.0.1:${PORT}/`)) {
      serverListening = true;
    }
  });
  server.on('error', (err) => {
    serverSpawnError = err;
  });
}

async function waitForServer(url, proc, timeoutMs = 10000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (serverSpawnError) {
      throw new Error(`Preview server failed to spawn: ${serverSpawnError.message}`);
    }
    if (proc && proc.exitCode !== null) {
      const detail = serverOutput.trim();
      throw new Error(
        `Preview server exited prematurely with code ${proc.exitCode}${detail ? `\n${detail}` : ''}`,
      );
    }
    if (!proc || serverListening) {
      try {
        const r = await fetch(url);
        if (r.ok && (!proc || proc.exitCode === null)) return;
      } catch {
        // retry
      }
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  const detail = serverOutput.trim();
  throw new Error(`Preview server timed out${detail ? `\n${detail}` : ''}`);
}

let browser;
try {
  if (server) {
    await waitForServer(URL, server);
  }

  const chromeBin = process.env.CHROME_BIN || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
  browser = await chromium.launch({
    ...(fs.existsSync(chromeBin) ? { executablePath: chromeBin } : {}),
    headless: true,
    args: [
      '--use-gl=angle',
      '--use-angle=metal',
      '--enable-webgl',
      '--ignore-gpu-blocklist',
      '--mute-audio',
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
    return Boolean(b && !b.disabled);
  }, { timeout: 60000 });
  await page.waitForTimeout(400);

  await page.click('#play-btn');
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(OUT, 'pt_01_shift_start.png') });
  log.push('Clicked BEGIN NIGHT SHIFT -> captured shift start');

  await page.keyboard.press('KeyC');
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT, 'pt_02_clipboard.png') });
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);

  const car1WaitStart = Date.now();
  await page.waitForFunction(() => window.__BOOTH9__?.sim.carPhase === 'stopped', { timeout: 20000 });
  log.push(`Car 1 arrived & stopped naturally in ${((Date.now() - car1WaitStart) / 1000).toFixed(1)}s`);
  await page.waitForTimeout(400);

  const hoverChecks = [
    ['Floodlight 3D btn', 498, 565],
    ['Intercom 3D btn', 640, 565],
    ['Shutter 3D btn', 762, 565],
    ['Open Gate 3D btn', 540, 622],
    ['Deny 3D btn', 735, 622],
    ['Pass in Tray', 486, 466],
    ['CRT Thermal btn', 1126, 658],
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

  await page.keyboard.press('KeyG');
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, 'pt_05_gate_lift_depart.png') });
  const c1Stats = await page.evaluate(() => ({
    gateOpen: window.__BOOTH9__.sim.gateOpen,
    carPhase: window.__BOOTH9__.sim.carPhase,
    correctApprovals: window.__BOOTH9__.sim.stats.correctApprovals,
  }));
  log.push(`After approving Car 1: ${JSON.stringify(c1Stats)}`);

  // Fast-forward to Car 6 (Abandoned White Van 4KX + Breaker Trip)
  await page.evaluate(() => {
    const sim = window.__BOOTH9__.sim;
    sim.encounterIndex = 4;
    sim.carPhase = 'idle';
    sim.nextCarDelay = 0.05;
    sim.breakerTripsCount = 0;
  });
  await page.waitForFunction(() => window.__BOOTH9__?.sim.carPhase === 'stopped', { timeout: 15000 });
  await page.waitForTimeout(500);
  const vanState = await page.evaluate(() => ({
    id: window.__BOOTH9__.sim.currentEncounter?.id,
    breakerTripped: window.__BOOTH9__.sim.breakerTripped,
    rulesCount: window.__BOOTH9__.sim.structuredRules.length,
  }));
  log.push(`Car 6 White Van arrived: ${JSON.stringify(vanState)}`);
  await page.screenshot({ path: path.join(OUT, 'pt_06_blackout_white_van.png') });

  // Swivel to Rear Door (Tab), hold [B] for 1.8s to reset breaker, then engage Rear Mag-Lock [L]
  await page.keyboard.press('Tab');
  await page.waitForTimeout(650);
  await page.screenshot({ path: path.join(OUT, 'pt_07_rear_breaker_tripped.png') });
  await page.keyboard.down('KeyB');
  await page.waitForTimeout(1850);
  await page.keyboard.up('KeyB');
  await page.waitForTimeout(200);
  await page.keyboard.press('KeyL');
  await page.waitForTimeout(350);
  await page.screenshot({ path: path.join(OUT, 'pt_08_rear_restored_bolted.png') });

  // Swivel back Center (Tab), release Mag-Lock [L], inspect with Floodlight (F) + Thermal (1)
  await page.keyboard.press('KeyL');
  await page.keyboard.press('Tab');
  await page.waitForTimeout(600);
  await page.keyboard.press('Digit1');
  await page.keyboard.press('KeyF');
  await page.waitForTimeout(550);
  await page.screenshot({ path: path.join(OUT, 'pt_09_white_van_thermal_flood.png') });

  // Deny White Van (X) -> front breach -> slam 3-Sided Blast Shutter (Space)
  await page.keyboard.press('KeyX');
  await page.waitForTimeout(900);
  await page.screenshot({ path: path.join(OUT, 'pt_10_van_front_scratch.png') });
  await page.keyboard.press('Space');
  await page.waitForTimeout(450);
  await page.screenshot({ path: path.join(OUT, 'pt_11_shutter_closed.png') });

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

  console.log(log.join('\n'));
  if (errors.length > 0) {
    console.error('PLAYTEST ERRORS:', errors);
    process.exitCode = 1;
  } else {
    console.log('[PLAYTEST] Complete with ZERO errors!');
  }
} finally {
  if (browser) await browser.close();
  if (server) server.kill('SIGTERM');
}
