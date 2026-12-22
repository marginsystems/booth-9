import type { CameraStation, SpatialOrigin } from '../sim/types.ts';

/**
 * BOOTH 9 - ElevenLabs Horror Soundscape & Directional Stereo Intercom/Radio DSP Audio Engine.
 * Loads real ElevenLabs SFX & spoken voice MP3s from ./audio/, routes speech through
 * VHF/intercom bandpass + waveshaper DSP with live AnalyserNode VU metering, applies
 * directional stereo panning relative to the player's facing station, muffles exterior
 * storm audio behind the 3-sided steel shutter, and ducks ambience while voices speak.
 */
const SFX_FILES = [
  'rain_booth_loop',
  'thunder_coastal',
  'fluor_buzz_loop',
  'car_approach_wet',
  'car_depart_wet',
  'shutter_slam',
  'shutter_open',
  'gate_lift',
  'floodlight_clunk',
  'switch_click',
  'radio_squelch',
  'breaker_trip',
  'wet_footsteps_prowl',
  'door_pound_steel',
  'glass_scratch',
  'horror_reveal_sting',
  'breach_jumpscare',
  'heartbeat_dread',
] as const;

const VOICE_FILES = [
  'disp_intro',
  'disp_bolo_van',
  'disp_bolo_cop',
  'disp_breach_warn',
  'disp_dawn',
  'c1_greet', 'c1_ask',
  'c2_greet', 'c2_ask',
  'c3_greet', 'c3_ask',
  'c4_greet', 'c4_ask',
  'c5_greet', 'c5_ask',
  'c6_greet', 'c6_ask',
  'c7_greet', 'c7_ask',
  'c8_greet', 'c8_ask',
  'c9_greet', 'c9_ask',
] as const;

export type AudioBusName = 'voice' | 'sfx' | 'ambience';

export interface AudioMixerVolumes {
  voice: number;
  sfx: number;
  ambience: number;
}

const AUDIO_STORAGE_KEY = 'booth9.audio';
const MUTE_STORAGE_KEY = 'booth9.muted';

const STATION_YAWS: Record<CameraStation, number> = {
  center: 0.0,
  left: 0.62,
  right: -0.60,
  rear: Math.PI,
};

const SOURCE_VECTORS: Record<SpatialOrigin, readonly [number, number]> = {
  center: [0, 0],
  front: [0, -1],
  rear: [0, 1],
  left: [-1, 0],
  right: [1, 0],
};

/**
 * Computes headphone stereo pan (`-0.85..+0.85`) for a world sound source relative to the
 * player's current facing booth station (`center` looks along -Z, `+X` is right).
 */
export function computeStereoPan(source: SpatialOrigin, station: CameraStation): number {
  if (source === 'center') return 0;
  const [sx, sz] = SOURCE_VECTORS[source];
  const yaw = STATION_YAWS[station];
  // Three.js camera right vector for Y-rotation `yaw` is (+cos(yaw), -sin(yaw))
  const rightX = Math.cos(yaw);
  const rightZ = -Math.sin(yaw);
  const dot = sx * rightX + sz * rightZ;
  return Math.max(-0.85, Math.min(0.85, Number((dot * 0.85).toFixed(3))));
}

function clampUnit(v: number): number {
  if (!Number.isFinite(v)) return 1;
  return Math.max(0, Math.min(1, v));
}

function loadStoredVolumes(): AudioMixerVolumes {
  const defaults: AudioMixerVolumes = { voice: 1.0, sfx: 0.85, ambience: 0.78 };
  if (typeof localStorage === 'undefined') return defaults;
  try {
    const raw = localStorage.getItem(AUDIO_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<AudioMixerVolumes>;
    return {
      voice: parsed.voice !== undefined ? clampUnit(parsed.voice) : defaults.voice,
      sfx: parsed.sfx !== undefined ? clampUnit(parsed.sfx) : defaults.sfx,
      ambience: parsed.ambience !== undefined ? clampUnit(parsed.ambience) : defaults.ambience,
    };
  } catch {
    return defaults;
  }
}

function loadStoredMute(): boolean {
  if (typeof localStorage === 'undefined') return false;
  try {
    return localStorage.getItem(MUTE_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

export class BoothAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private voiceBus: GainNode | null = null;
  private sfxBus: GainNode | null = null;
  private ambienceBus: GainNode | null = null;
  private ambienceDuckGain: GainNode | null = null;
  private rainMuffleFilter: BiquadFilterNode | null = null;
  private exteriorSfxMuffle: BiquadFilterNode | null = null;
  private voiceAnalyser: AnalyserNode | null = null;
  private readonly voiceSamples = new Uint8Array(128);

  private buffers = new Map<string, AudioBuffer>();
  private loadingPromise: Promise<void> | null = null;

  private rainGain: GainNode | null = null;
  private fluorGain: GainNode | null = null;
  private heartGain: GainNode | null = null;
  private loopsStarted = false;
  private activeVoiceSource: AudioBufferSourceNode | null = null;

  private volumes: AudioMixerVolumes = loadStoredVolumes();
  muted = loadStoredMute();
  loadedCount = 0;

  async preload(): Promise<void> {
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = this.loadAllBuffers();
    return this.loadingPromise;
  }

  getVolumes(): AudioMixerVolumes {
    return { ...this.volumes };
  }

  setBusVolume(bus: AudioBusName, value: number): void {
    const clamped = clampUnit(value);
    this.volumes[bus] = clamped;
    if (this.ctx) {
      const now = this.ctx.currentTime;
      const target =
        bus === 'voice' ? this.voiceBus : bus === 'sfx' ? this.sfxBus : this.ambienceBus;
      target?.gain.setTargetAtTime(clamped, now, 0.03);
    }
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(this.volumes));
      } catch {
        // Ignore quota/private-mode storage errors
      }
    }
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.92;
      this.masterGain.connect(this.ctx.destination);

      this.voiceBus = this.ctx.createGain();
      this.voiceBus.gain.value = this.volumes.voice;
      this.voiceAnalyser = this.ctx.createAnalyser();
      this.voiceAnalyser.fftSize = 256;
      this.voiceAnalyser.smoothingTimeConstant = 0.72;
      this.voiceBus.connect(this.voiceAnalyser);
      this.voiceAnalyser.connect(this.masterGain);

      this.sfxBus = this.ctx.createGain();
      this.sfxBus.gain.value = this.volumes.sfx;
      this.sfxBus.connect(this.masterGain);

      this.exteriorSfxMuffle = this.ctx.createBiquadFilter();
      this.exteriorSfxMuffle.type = 'lowpass';
      this.exteriorSfxMuffle.frequency.value = 18000;
      this.exteriorSfxMuffle.Q.value = 0.7;
      this.exteriorSfxMuffle.connect(this.sfxBus);

      this.ambienceBus = this.ctx.createGain();
      this.ambienceBus.gain.value = this.volumes.ambience;
      this.ambienceBus.connect(this.masterGain);

      this.ambienceDuckGain = this.ctx.createGain();
      this.ambienceDuckGain.gain.value = 1.0;
      this.ambienceDuckGain.connect(this.ambienceBus);

      this.rainMuffleFilter = this.ctx.createBiquadFilter();
      this.rainMuffleFilter.type = 'lowpass';
      this.rainMuffleFilter.frequency.value = 18000;
      this.rainMuffleFilter.Q.value = 0.7;
      this.rainMuffleFilter.connect(this.ambienceDuckGain);
    }
    return this.ctx;
  }

  async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    await this.preload();
    this.startAmbientLoops();
  }

  setMuted(next: boolean): void {
    this.muted = next;
    if (typeof localStorage !== 'undefined') {
      try {
        localStorage.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // Storage can be blocked; mute still applies for this visit
      }
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(next ? 0 : 0.92, this.ctx.currentTime, 0.04);
    }
  }

  private async loadAllBuffers(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;

    const entries: Array<[string, string]> = [
      ...SFX_FILES.map((k): [string, string] => [`sfx:${k}`, `./audio/${k}.mp3`]),
      ...VOICE_FILES.map((k): [string, string] => [`voice:${k}`, `./audio/voices/${k}.mp3`]),
    ];

    await Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await ctx.decodeAudioData(arr);
          this.buffers.set(key, buf);
          this.loadedCount++;
        } catch {
          // Graceful fallback in headless/offline environments
        }
      }),
    );
  }

  private startAmbientLoops(): void {
    if (
      this.loopsStarted ||
      !this.ctx ||
      !this.rainMuffleFilter ||
      !this.ambienceDuckGain ||
      !this.sfxBus
    ) {
      return;
    }
    this.loopsStarted = true;

    const makeLoop = (key: string, initVol: number, dest: AudioNode): GainNode | null => {
      const buf = this.buffers.get(key);
      if (!buf || !this.ctx) return null;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = initVol;
      src.connect(gain);
      gain.connect(dest);
      src.start();
      return gain;
    };

    this.rainGain = makeLoop('sfx:rain_booth_loop', 0.34, this.rainMuffleFilter);
    this.fluorGain = makeLoop('sfx:fluor_buzz_loop', 0.14, this.ambienceDuckGain);
    this.heartGain = makeLoop('sfx:heartbeat_dread', 0.0, this.sfxBus);
  }

  updateAtmosphere(params: {
    dread: number;
    shutterPos: number;
    breakerTripped: boolean;
    fluorFlicker: number;
  }): void {
    if (!this.ctx || !this.loopsStarted) return;
    const now = this.ctx.currentTime;
    const shut = Math.max(0, Math.min(1, params.shutterPos));

    if (this.rainGain) {
      const targetRain = 0.36 - shut * 0.15;
      this.rainGain.gain.setTargetAtTime(targetRain, now, 0.12);
    }
    if (this.rainMuffleFilter) {
      // Slamming the 3-sided steel blast shutter audibly muffles rain/storm outside!
      const targetHz = 18000 * Math.pow(620 / 18000, shut);
      this.rainMuffleFilter.frequency.setTargetAtTime(targetHz, now, 0.08);
    }
    if (this.exteriorSfxMuffle) {
      const extHz = 18000 * Math.pow(980 / 18000, shut);
      this.exteriorSfxMuffle.frequency.setTargetAtTime(extHz, now, 0.08);
    }
    if (this.ambienceDuckGain) {
      // Automatically duck rain & hum while ElevenLabs voices speak so stream audio stays crisp
      const targetDuck = this.activeVoiceSource ? 0.62 : 1.0;
      this.ambienceDuckGain.gain.setTargetAtTime(targetDuck, now, 0.14);
    }
    if (this.fluorGain) {
      const targetFluor = params.breakerTripped ? 0.0 : 0.12 + (1 - params.fluorFlicker) * 0.16;
      this.fluorGain.gain.setTargetAtTime(targetFluor, now, 0.06);
    }
    if (this.heartGain) {
      const targetHeart = Math.max(0, (params.dread - 0.30) * 0.72);
      this.heartGain.gain.setTargetAtTime(targetHeart, now, 0.22);
    }
  }

  /**
   * Returns normalized live voice amplitude (`0..1`) from the voice AnalyserNode for the 3D
   * booth intercom VU LED bar (zero per-frame heap allocations).
   */
  getVoiceLevel(): number {
    if (!this.voiceAnalyser || !this.activeVoiceSource || this.muted) return 0;
    this.voiceAnalyser.getByteTimeDomainData(this.voiceSamples);
    let sumSq = 0;
    for (let i = 0; i < this.voiceSamples.length; i++) {
      const sample = (this.voiceSamples[i] - 128) / 128;
      sumSq += sample * sample;
    }
    const rms = Math.sqrt(sumSq / this.voiceSamples.length);
    return Math.min(1, rms * 4.4);
  }

  playSfx(
    id: string,
    volume = 0.75,
    rate = 1.0,
    options?: { pan?: number; exterior?: boolean },
  ): void {
    if (!this.ctx || !this.sfxBus || this.muted) return;
    const buf = this.buffers.get(`sfx:${id}`);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);

    const dest: AudioNode =
      options?.exterior && this.exteriorSfxMuffle ? this.exteriorSfxMuffle : this.sfxBus;
    const pan = options?.pan ?? 0;
    if (Math.abs(pan) > 0.01 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      g.connect(panner);
      panner.connect(dest);
    } else {
      g.connect(dest);
    }
    src.start();
  }

  private readonly shaperCurves = new Map<string, Float32Array<ArrayBuffer>>();

  private getShaperCurve(mode: 'dispatch' | 'intercom', distorted: boolean): Float32Array<ArrayBuffer> {
    const key = `${mode}:${distorted ? 1 : 0}`;
    const existing = this.shaperCurves.get(key);
    if (existing) return existing;
    const curve = new Float32Array(new ArrayBuffer(256 * 4));
    const k = distorted ? 22 : mode === 'dispatch' ? 9 : 4.5;
    for (let i = 0; i < 256; i++) {
      const x = (i * 2) / 256 - 1;
      curve[i] = ((3 + k) * x * 20 * (Math.PI / 180)) / (Math.PI + k * Math.abs(x));
    }
    this.shaperCurves.set(key, curve);
    return curve;
  }

  /**
   * Plays an ElevenLabs spoken line routed through authentic VHF dispatch radio or
   * weather-beaten tollbooth speaker intercom DSP (bandpass + soft clip + optional mimic pitch creep!).
   */
  playVoice(
    id: string,
    mode: 'dispatch' | 'intercom',
    distorted = false,
    rate = 1.0,
    pan = 0,
  ): void {
    if (!this.ctx || !this.voiceBus || this.muted) return;
    const buf = this.buffers.get(`voice:${id}`);
    if (!buf) return;

    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch {
        // ignore
      }
      this.activeVoiceSource = null;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = distorted ? Math.min(0.91, rate * 0.91) : rate;

    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = mode === 'dispatch' ? 420 : 280;

    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = mode === 'dispatch' ? 2850 : 3400;

    const midPeak = this.ctx.createBiquadFilter();
    midPeak.type = 'peaking';
    midPeak.frequency.value = mode === 'dispatch' ? 1450 : 1250;
    midPeak.Q.value = 1.6;
    midPeak.gain.value = mode === 'dispatch' ? 5.5 : 3.2;

    const shaper = this.ctx.createWaveShaper();
    shaper.curve = this.getShaperCurve(mode, distorted);

    const outGain = this.ctx.createGain();
    outGain.gain.value = mode === 'dispatch' ? 0.88 : 0.96;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(midPeak);
    midPeak.connect(shaper);
    shaper.connect(outGain);
    if (Math.abs(pan) > 0.01 && typeof this.ctx.createStereoPanner === 'function') {
      const panner = this.ctx.createStereoPanner();
      panner.pan.value = Math.max(-0.85, Math.min(0.85, pan));
      outGain.connect(panner);
      panner.connect(this.voiceBus);
    } else {
      outGain.connect(this.voiceBus);
    }

    this.activeVoiceSource = src;
    src.addEventListener('ended', () => {
      if (this.activeVoiceSource === src) {
        this.activeVoiceSource = null;
      }
    });
    src.start();
  }
}
