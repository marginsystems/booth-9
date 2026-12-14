#!/usr/bin/env node
/**
 * Generates bespoke horror foley (ElevenLabs Sound Generation) AND full voice acting
 * (ElevenLabs TTS) for BOOTH 9 into public/audio/.
 * Reads ELEVENLABS_API_KEY from process.env (never hardcoded or committed).
 */
import fs from 'node:fs';
import path from 'node:path';

const API_KEY = process.env.ELEVENLABS_API_KEY;
if (!API_KEY) {
  console.error('Missing ELEVENLABS_API_KEY environment variable.');
  process.exit(1);
}

const OUT_DIR = path.resolve('public/audio');
const VOICE_DIR = path.join(OUT_DIR, 'voices');
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(VOICE_DIR, { recursive: true });

// 1. Bespoke Horror Soundscape & Tactile Hardware Foley (ElevenLabs Sound Generation)
const SFX = [
  {
    file: 'rain_booth_loop.mp3',
    duration_seconds: 12.0,
    prompt_influence: 0.55,
    text: 'Heavy steady midnight rain drumming on a tin metal tollbooth roof and pattering against cold glass windows, distant ocean coastal wind, moody atmospheric horror night ambience, no music, seamless loop',
  },
  {
    file: 'thunder_coastal.mp3',
    duration_seconds: 5.5,
    prompt_influence: 0.55,
    text: 'Deep ominous rolling midnight coastal thunder crack followed by low rumbling echo over wet highway and rain, atmospheric horror sound effect, no music',
  },
  {
    file: 'fluor_buzz_loop.mp3',
    duration_seconds: 6.0,
    prompt_influence: 0.55,
    text: 'Old sickly fluorescent ceiling tube humming and quietly buzzing with faint 60hz electrical ballast drone inside a small quiet metal booth, seamless ambient loop',
  },
  {
    file: 'car_approach_wet.mp3',
    duration_seconds: 3.6,
    prompt_influence: 0.55,
    text: 'Single car slowly approaching on rain-soaked wet asphalt highway at night, tires hissing over wet puddles and slowing to a stop with soft brake squeak and low muffled engine idle',
  },
  {
    file: 'car_depart_wet.mp3',
    duration_seconds: 2.8,
    prompt_influence: 0.55,
    text: 'Car accelerating slowly away down a rain-soaked wet highway at night, wet tire spray and fading muffler hum',
  },
  {
    file: 'shutter_slam.mp3',
    duration_seconds: 1.8,
    prompt_influence: 0.6,
    text: 'Heavy corrugated steel security shutter violently slamming downward along iron tracks with loud industrial metallic crash and heavy reverberating clank',
  },
  {
    file: 'shutter_open.mp3',
    duration_seconds: 2.2,
    prompt_influence: 0.55,
    text: 'Heavy metal tollbooth steel shutter rattling and rolling back upward on rusted iron chains and tracks, industrial mechanical foley',
  },
  {
    file: 'gate_lift.mp3',
    duration_seconds: 1.6,
    prompt_influence: 0.55,
    text: 'Tollbooth hydraulic barrier arm motor whining and lifting upward with a crisp metallic latch click and short toll green tone chime',
  },
  {
    file: 'floodlight_clunk.mp3',
    duration_seconds: 1.4,
    prompt_influence: 0.55,
    text: 'Heavy industrial toggle switch snapping loudly followed by a high-wattage halogen floodlight relay clunk and sharp electrical capacitor hum powering on',
  },
  {
    file: 'switch_click.mp3',
    duration_seconds: 0.6,
    prompt_influence: 0.6,
    text: 'Crisp tactile heavy metal rocker switch click on a retro 1980s control panel, dry close foley',
  },
  {
    file: 'radio_squelch.mp3',
    duration_seconds: 0.8,
    prompt_influence: 0.6,
    text: 'Short vintage police VHF radio static squelch chirp and crisp push-to-talk mic beep, dry authentic radio foley',
  },
  {
    file: 'breaker_trip.mp3',
    duration_seconds: 2.2,
    prompt_influence: 0.6,
    text: 'Heavy industrial electrical breaker box sparking and tripping with a loud metallic snap followed by dying fluorescent transformer hum dropping into cold silence',
  },
  {
    file: 'wet_footsteps_prowl.mp3',
    duration_seconds: 3.5,
    prompt_influence: 0.55,
    text: 'Slow heavy ominous wet boots splashing deliberately across rain-soaked concrete pavement outside a metal booth in the dark, terrifying horror stalker foley',
  },
  {
    file: 'door_pound_steel.mp3',
    duration_seconds: 2.6,
    prompt_influence: 0.6,
    text: 'Three violent frantic heavy fists pounding and slamming against a hollow rusted steel security door at night, metallic rattling terror horror foley',
  },
  {
    file: 'glass_scratch.mp3',
    duration_seconds: 2.5,
    prompt_influence: 0.6,
    text: 'Long dry fingernails slowly scraping and dragging down a cold wet glass window pane in near silence, spine-chilling horror sound effect',
  },
  {
    file: 'horror_reveal_sting.mp3',
    duration_seconds: 2.4,
    prompt_influence: 0.6,
    text: 'Sudden bone-chilling horror movie shock sting, sharp dissonant screeching strings and deep ominous sub-bass hit when spotting a terrifying figure hidden in a car backseat',
  },
  {
    file: 'breach_jumpscare.mp3',
    duration_seconds: 2.4,
    prompt_influence: 0.65,
    text: 'Terrifying horror movie jumpscare attack, violent glass shatter slam layered with raw guttural inhuman demonic screech and massive distorted sub-bass boom',
  },
  {
    file: 'heartbeat_dread.mp3',
    duration_seconds: 4.0,
    prompt_influence: 0.55,
    text: 'Deep panicked muffled human heartbeat pounding fast with tense low horror pulse, clean seamless loop',
  },
];

// 2. Spoken ElevenLabs Voice Acting (Dispatch + All 9 Night-Shift Visitors!)
const VOICES = {
  dispatch: 'XrExE9yKIg1WjnnlVkGX', // Matilda - crisp coastal highway patrol dispatch
  clara: 'EXAVITQu4vr4xnSDxMaL',    // Sarah - exhausted night nurse
  dale: 'JBFqnCBsd6RMkjVDRZzb',     // George - gruff coastal fisherman
  maya: 'Xb7hH8MSUJpSbSDYk0k2',     // Alice - terrified woman with backseat stowaways
  lou: 'CwhRBWXzGAHq8TQ4Fs17',      // Roger - warm casual night cabbie
  miller: 'IKne3meq5aSn9XLyUdCD',   // Charlie - cold eerie mimic cop
  vanman: 'N2lVS1w4EtoT3dr4eOWO',   // Callum - husky unnaturally polite van mimic
  medic: 'SOYHLrjzK2X1ezoPC6cr',    // Harry - urgent strained ambulance voice
  toby: 'TX3LPaxmHKxFdv7VOQHJ',     // Liam - panicked local kid fleeing Mile 45
  final: 'SAz9YHcvj6GT2YYXdXww',    // River - hollow uncanny Booth 9 mimic
};

const LINES = [
  // Dispatch Radio Briefings
  { file: 'disp_intro.mp3', voice: 'dispatch', stability: 0.65, text: 'Booth Nine, copy? Coastal fog advisory is active. Route One North is closed past Mile Fifty-Two for a rockslide. Local Harbor Cove passes and active emergency vehicles only. Check plates on Cam Three, and if anything feels wrong, drop the shutter.' },
  { file: 'disp_bolo_van.mp3', voice: 'dispatch', stability: 0.55, text: 'All stations, BOLO update. A white ninety-two cargo van, plate prefix four-K-X, was found abandoned near Lighthouse Point two hours ago. Keys were still on the dash. Nobody should be driving that van.' },
  { file: 'disp_bolo_cop.mp3', voice: 'dispatch', stability: 0.48, text: 'Booth Nine, be advised: no patrol units are assigned to Route One tonight. Every county cruiser is down in Port Haven. Repeat, zero police units on the coastal highway.' },
  { file: 'disp_breach_warn.mp3', voice: 'dispatch', stability: 0.35, text: 'Booth Nine! Our sensor shows you just cleared an unregistered vehicle! Lock your back door right now!' },
  { file: 'disp_dawn.mp3', voice: 'dispatch', stability: 0.70, text: 'Booth Nine, it is oh-five-hundred. Fog is lifting and morning relief is pulling onto the ramp. You made it through the night. Good work.' },

  // Car 1: Clara Reyes (SAFE - tired nurse, Harbor Cove resident)
  { file: 'c1_greet.mp3', voice: 'clara', stability: 0.55, text: 'Hey... sorry, rough double shift at St. Jude. Just heading home to Harbor Cove. Here is my resident pass.' },
  { file: 'c1_ask.mp3', voice: 'clara', stability: 0.55, text: 'Just me, yeah. Coffee went cold an hour ago. Can you lift the gate? I am barely keeping my eyes open.' },

  // Car 2: Dale Mercer (SAFE - gruff fisherman with cold ice chest red herring!)
  { file: 'c2_greet.mp3', voice: 'dale', stability: 0.62, text: 'Evening, kid. Awful soup out here tonight. Heading down to Harbor Cove docks before first tide.' },
  { file: 'c2_ask.mp3', voice: 'dale', stability: 0.60, text: 'What, the bed? Just sixty pounds of crushed ice and halibut. Cold as hell back there, nothing else. Let me roll through.' },

  // Car 3: Maya Lin (ANOMALY - Backseat Stowaways! 3 white-hot figures hidden behind her!)
  { file: 'c3_greet.mp3', voice: 'maya', stability: 0.30, text: 'Hi... please, just take my pass and open the gate. I am just going to Harbor Cove. Please hurry.' },
  { file: 'c3_ask.mp3', voice: 'maya', stability: 0.25, text: 'No! Nobody is in the back! It is just me... please do not shine that light in here, just open the gate!' },

  // Car 4: Lou Bianchi (SAFE - night taxi openly carrying 1 passenger)
  { file: 'c4_greet.mp3', voice: 'lou', stability: 0.68, text: 'How you holding up in there, pal? Got a fare sleeping in the back seat, dropping him off by Harbor Cove marina.' },
  { file: 'c4_ask.mp3', voice: 'lou', stability: 0.66, text: 'Yeah, two of us total. Poor guy missed the last ferry. Plate is clean, pass is valid, wave us on whenever you are ready.' },

  // Car 5: "Officer Miller" (ANOMALY - Cold Thermal + Fake Cop + Mirror Tilt + Stalks Rear Door!)
  { file: 'c5_greet.mp3', voice: 'miller', stability: 0.85, text: 'Officer Miller, County Patrol. Pursuing a suspect northbound past Mile Fifty-Two. Raise the barrier immediately.' },
  { file: 'c5_ask.mp3', voice: 'miller', stability: 0.88, text: 'Do not look in the side mirror, Booth Nine. Just raise the gate. Open the door, Booth Nine.' },

  // Car 6: Abandoned White Van 4KX-809 (ANOMALY - Matches BOLO plate + huge folded mass in back!)
  { file: 'c6_greet.mp3', voice: 'vanman', stability: 0.78, text: 'Good evening. Lovely rain tonight, is it not? Just passing through to Harbor Cove with a quiet delivery.' },
  { file: 'c6_ask.mp3', voice: 'vanman', stability: 0.72, text: 'Abandoned? Oh, no, no... I found it warming up by the lighthouse. And my passenger in the back does not like waiting.' },

  // Car 7: Silent Ambulance (ANOMALY - Expired 1989 pass + 5 dead-cold bodies + prowler!)
  { file: 'c7_greet.mp3', voice: 'medic', stability: 0.42, text: 'Med Four, priority transfer! Siren shorted out in the storm. Open the lane right now, we are losing him!' },
  { file: 'c7_ask.mp3', voice: 'medic', stability: 0.32, text: 'Why are you looking at the thermal screen? They are supposed to be cold... open the glass, let us warm up inside.' },

  // Car 8: Toby Park (SAFE - genuinely terrified kid fleeing something on Mile 45!)
  { file: 'c8_greet.mp3', voice: 'toby', stability: 0.28, text: 'Oh thank God someone is here! Something tall was standing right in the middle of the road back at Mile Forty-Five! Please let me into Harbor Cove!' },
  { file: 'c8_ask.mp3', voice: 'toby', stability: 0.26, text: 'I swear I am alone! Check the camera, check my pass, my hands are shaking so bad, please just let me past!' },

  // Car 9: Final Visitor (ANOMALY - Headlights off, no plate, mimics Booth 9 & attacks both doors!)
  { file: 'c9_greet.mp3', voice: 'final', stability: 0.22, text: 'Booth Nine... copy? Route One is closed. We are already past the gate. Step outside into the rain.' },
  { file: 'c9_ask.mp3', voice: 'final', stability: 0.18, text: 'Your shutter will not hold forever. Check Cam Two. We are right behind the glass.' },
];

async function genSfx(spec) {
  const target = path.join(OUT_DIR, spec.file);
  if (fs.existsSync(target) && fs.statSync(target).size > 3000) {
    console.log(`[skip sfx] ${spec.file}`);
    return;
  }
  const res = await fetch('https://api.elevenlabs.io/v1/sound-generation?output_format=mp3_44100_96', {
    method: 'POST',
    headers: { 'xi-api-key': API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      text: spec.text,
      duration_seconds: spec.duration_seconds,
      prompt_influence: spec.prompt_influence,
    }),
  });
  if (!res.ok) {
    throw new Error(`SFX ${spec.file} failed (${res.status}): ${(await res.text()).slice(0, 240)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(target, buf);
  console.log(`[ok sfx] ${spec.file} (${(buf.length / 1024).toFixed(1)} KB)`);
}

async function genVoice(spec) {
  const target = path.join(VOICE_DIR, spec.file);
  if (fs.existsSync(target) && fs.statSync(target).size > 2000) {
    console.log(`[skip tts] ${spec.file}`);
    return;
  }
  const voiceId = VOICES[spec.voice];
  const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${voiceId}?output_format=mp3_44100_64`, {
    method: 'POST',
    headers: { 'xi-api-key': API_KEY, 'content-type': 'application/json' },
    body: JSON.stringify({
      text: spec.text,
      model_id: 'eleven_turbo_v2_5',
      voice_settings: {
        stability: spec.stability,
        similarity_boost: 0.78,
        style: 0.25,
        use_speaker_boost: true,
      },
    }),
  });
  if (!res.ok) {
    throw new Error(`TTS ${spec.file} failed (${res.status}): ${(await res.text()).slice(0, 240)}`);
  }
  const buf = Buffer.from(await res.arrayBuffer());
  fs.writeFileSync(target, buf);
  console.log(`[ok tts] ${spec.file} (${(buf.length / 1024).toFixed(1)} KB)`);
}

const jobs = [
  ...SFX.map((s) => () => genSfx(s)),
  ...LINES.map((l) => () => genVoice(l)),
];

let next = 0;
async function worker() {
  while (next < jobs.length) {
    const fn = jobs[next++];
    await fn();
  }
}

await Promise.all([worker(), worker(), worker()]);

let total = 0;
for (const s of SFX) total += fs.statSync(path.join(OUT_DIR, s.file)).size;
for (const l of LINES) total += fs.statSync(path.join(VOICE_DIR, l.file)).size;
console.log(`\n[Audio] All ${SFX.length} SFX + ${LINES.length} ElevenLabs voice clips ready (${(total / 1024 / 1024).toFixed(2)} MB total)!`);
