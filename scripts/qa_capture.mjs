import { createRequire } from 'node:module';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
  'suit_commuter', // Wave 5: 3.1 MB sculpted coupe.glb + 2K KTX2 Suit driver + rain wipers
  'veh_suv', // Wave 5: sculpted Grand Cherokee SRT8 suv.glb + rain-beaded metallic paint
  'fog_approach', // Wave 5: AAA optical headlights, dual-beam ground throw & grounded moody forest cliffside
  'rear_decoy', // Wave 4: proactive Hollow Walker creeping on CAM-02 while decoy stalls
  'thermal_stowaways',
  'stowaways_dark', // Wave 7: stowaways hidden deep in backseat shadow with floodlight OFF
  'floodlight_reveal', // Wave 7: stowaways visibly peek up under floodlight with zero limb clipping
  'cold_cop_mirror',
  'cam2_rear_cctv',
  'rear_clean', // Wave 10: Lit TAB rear booth view (clock, medical box, fire alarm, extinguisher, shelf, armored door, Mag-Lock & Breaker)
  'rear_prowler',
  'shutter_breach',
  'shutter_3sided_left', // Wave 7: 3-sided armored blast shutter sealing left + front glass
  'front_breach_open', // Wave 7: front Hollow Walker claws pinned cleanly outside open front glass
  'side_knocker', // Wave 7: Dead-Air side-window knocker outside left side glass
  'stream_hud', // Wave 8: Minimal Stream HUD, Nightmare badge, 3D Intercom VU LEDs & BOLO sticky note
  'autopsy_report', // Wave 8: Post-shift Black Box Autopsy report, letter grade & shareable shift code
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
  await page.waitForFunction(() => Boolean(window.__BOOTH9__?.bounceStats?.pageCount > 0), { timeout: 15000 }).catch(() => {});
  await page.waitForTimeout(700);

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

  // Verify precomputed bounce-light worker completed cleanly
  if (!info.bounceStats || !(info.bounceStats.pageCount > 0)) {
    errors.push(`bounce_light_not_ready: ${JSON.stringify(info.bounceStats)}`);
  }

  // Stress-benchmark Deny -> Monster Breach frame times (front lunge + rear stalk + CRT switch + jumpscare)
  // Verifies zero GLSL shader-compile freeze spikes when denying vehicles and monsters spawn!
  const breachBench = await page.evaluate(async () => {
    const collectFrames = async (durationMs, onTick) => {
      const deltas = [];
      let last = performance.now();
      const start = last;
      await new Promise((resolve) => {
        function step(now) {
          const dt = now - last;
          last = now;
          deltas.push(dt);
          if (onTick) onTick(now - start);
          if (now - start >= durationMs) resolve();
          else requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      });
      deltas.sort((a, b) => a - b);
      const pick = (q) => Number((deltas[Math.min(deltas.length - 1, Math.floor(deltas.length * q))] ?? 0).toFixed(2));
      return {
        frames: deltas.length,
        p50: pick(0.5),
        p95: pick(0.95),
        p99: pick(0.99),
        maxMs: Number((deltas[deltas.length - 1] ?? 0).toFixed(2)),
      };
    };

    const sim = window.__BOOTH9__.sim;

    // 1) Front Lunge Breach: Deny Maya -> scratching_front -> lunging_front -> slam Shutter -> retreat
    window.__BOOTH9__.stageShot('veh_2');
    await new Promise((r) => setTimeout(r, 120));
    let frontDenied = false;
    let frontShuttered = false;
    const front = await collectFrames(2400, (elapsed) => {
      if (!frontDenied && elapsed > 120) {
        frontDenied = true;
        sim.denyVehicle();
      }
      if (frontDenied && !frontShuttered && elapsed > 900) {
        frontShuttered = true;
        sim.toggleShutter(true);
      }
      if (elapsed > 500 && elapsed < 700) {
        sim.setCrtChannel('rear');
      } else if (elapsed > 700 && elapsed < 900) {
        sim.setCrtChannel('thermal');
      }
    });

    // 2) Rear Stalk Breach: Deny Cold Cop -> exiting_car -> stalking_rear -> CAM-02 -> Rear Deadbolt
    window.__BOOTH9__.stageShot('veh_4');
    await new Promise((r) => setTimeout(r, 120));
    let rearDenied = false;
    let rearCam = false;
    let rearBolted = false;
    const rear = await collectFrames(2400, (elapsed) => {
      if (!rearDenied && elapsed > 120) {
        rearDenied = true;
        sim.denyVehicle();
      }
      if (rearDenied && !rearCam && elapsed > 450) {
        rearCam = true;
        sim.setCrtChannel('rear');
        sim.step(3.0); // Advance straight into stalking_rear
      }
      if (rearCam && !rearBolted && elapsed > 1100) {
        rearBolted = true;
        sim.setStation('rear');
        sim.toggleRearDeadbolt(true);
      }
    });

    // 3) Live Jumpscare transition on already-loaded encounter (real breach -> jumpscare flow, zero car re-clone)
    let scared = false;
    const jumpscare = await collectFrames(900, (elapsed) => {
      if (!scared && elapsed > 150) {
        scared = true;
        sim.mode = 'jumpscare';
        sim.jumpscareOrigin = 'rear';
        sim.jumpscareTimer = 1.35;
        sim.scareIntensity = 0.92;
        sim.dread = 1.0;
      }
    });

    return { front, rear, jumpscare };
  });
  console.log('BREACH_FRAME_BENCH:', JSON.stringify(breachBench));
  for (const [label, stats] of Object.entries(breachBench)) {
    if (stats.p50 > 24) {
      errors.push(`breach_bench_${label}_low_fps: p50=${stats.p50}ms`);
    }
    if (stats.maxMs > 140) {
      errors.push(`breach_bench_${label}_freeze_spike: maxMs=${stats.maxMs}ms`);
    }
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
