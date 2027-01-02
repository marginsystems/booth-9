import type { CameraStation, SpatialOrigin } from '../sim/types.ts';

/**
 * BOOTH 9 - ElevenLabs Horror Soundscape & Directional Stereo Intercom/Radio DSP Audio Engine.
 * Loads real ElevenLabs SFX & spoken voice MP3s from ./audio/, routes speech through
 * VHF/intercom bandpass + waveshaper DSP with live AnalyserNode VU metering, applies
 * directional stereo panning relative to the player's facing station, muffles exterior
 * storm audio behind the 3-sided steel shutter, and ducks ambience while voices speak.
 */
const AMBIENT_LOOP_FILES = [
  'rain_booth_loop',
  'fluor_buzz_loop',
  'heartbeat_dread',
] as const;

const CORE_SFX_FILES = [
  'switch_click',
  'radio_squelch',
  'car_approach_wet',
  'car_depart_wet',
  'thunder_coastal',
  'shutter_slam',
  'shutter_open',
  'gate_lift',
  'floodlight_clunk',
  'breaker_trip',
  'wet_footsteps_prowl',
  'door_pound_steel',
  'glass_scratch',
  'horror_reveal_sting',
  'breach_jumpscare',
] as const;

const CORE_DISPATCH_VOICES = [
  'disp_intro',
  'disp_breach_warn',
  'disp_dawn',
] as const;

const PERSISTENT_VOICE_SET: ReadonlySet<string> = new Set(CORE_DISPATCH_VOICES);

/** Bounded fetch + decodeAudioData concurrency to prevent boot RAM spikes and CPU contention. */
export const MAX_AUDIO_DECODE_CONCURRENCY = 3;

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
  // In a sandboxed frame even `typeof localStorage` throws, so every use stays inside a try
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
  private pendingLoads = new Map<string, Promise<AudioBuffer | null>>();
  private retainedEncounterVoices = new Set<string>();
  private evictAfterPlayback = new Set<string>();
  private loadingPromise: Promise<void> | null = null;
  private ambientReadyPromise: Promise<void> | null = null;
  private decodeInFlight = 0;
  private readonly decodeWaiters: Array<() => void> = [];
  private disposed = false;

  private rainGain: GainNode | null = null;
  private fluorGain: GainNode | null = null;
  private heartGain: GainNode | null = null;
  private loopsStarted = false;
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private activeVoiceId: string | null = null;
  private voiceRequestToken = 0;

  private volumes: AudioMixerVolumes = loadStoredVolumes();
  muted = loadStoredMute();
  loadedCount = 0;

  async preload(): Promise<void> {
    if (this.disposed) return;
    if (this.loadingPromise) return this.loadingPromise;
    const ctx = this.ensureContext();
    if (!ctx) return;
    this.loadingPromise = this.loadCoreBuffers();
    return this.loadingPromise;
  }

  hasVoiceBuffered(id: string): boolean {
    return this.buffers.has(`voice:${id}`);
  }

  hasSfxBuffered(id: string): boolean {
    return this.buffers.has(`sfx:${id}`);
  }

  async prefetchEncounterVoices(ids: ReadonlyArray<string>): Promise<void> {
    if (this.disposed || ids.length === 0) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    const unique: string[] = [];
    for (const id of ids) {
      if (!id || unique.includes(id)) continue;
      unique.push(id);
      if (!PERSISTENT_VOICE_SET.has(id)) {
        this.retainedEncounterVoices.add(id);
        this.evictAfterPlayback.delete(id);
      }
    }
    await Promise.all(unique.map((id) => this.loadVoiceBuffer(id)));
  }

  evictVoices(ids: ReadonlyArray<string>): void {
    for (const id of ids) {
      if (!id || PERSISTENT_VOICE_SET.has(id)) continue;
      this.retainedEncounterVoices.delete(id);
      if (this.activeVoiceId === id) {
        this.evictAfterPlayback.add(id);
      } else {
        this.evictAfterPlayback.delete(id);
        this.buffers.delete(`voice:${id}`);
      }
    }
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.voiceRequestToken++;
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch {
        // ignore
      }
      this.activeVoiceSource = null;
      this.activeVoiceId = null;
    }
    this.buffers.clear();
    this.pendingLoads.clear();
    this.retainedEncounterVoices.clear();
    this.evictAfterPlayback.clear();
    if (this.ctx) {
      const ctx = this.ctx;
      this.ctx = null;
      if (typeof ctx.close === 'function') {
        void ctx.close().catch(() => {});
      }
    }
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
    try {
      localStorage.setItem(AUDIO_STORAGE_KEY, JSON.stringify(this.volumes));
    } catch {
      // Ignore quota/private-mode storage errors
    }
  }

  private ensureContext(): AudioContext | null {
    if (this.disposed || typeof window === 'undefined') return null;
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
    if (this.disposed) return;
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      await ctx.resume().catch(() => {});
    }
    void this.preload();
    if (this.ambientReadyPromise) {
      await this.ambientReadyPromise;
    }
    this.startAmbientLoops();
  }

  setMuted(next: boolean): void {
    this.muted = next;
    try {
      localStorage.setItem(MUTE_STORAGE_KEY, next ? '1' : '0');
    } catch {
      // Storage can be blocked; mute still applies for this visit
    }
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(next ? 0 : 0.92, this.ctx.currentTime, 0.04);
    }
  }

  private async runDecodeBounded<T>(job: () => Promise<T>): Promise<T> {
    if (this.decodeInFlight < MAX_AUDIO_DECODE_CONCURRENCY) {
      this.decodeInFlight++;
    } else {
      await new Promise<void>((resolve) => {
        this.decodeWaiters.push(resolve);
      });
    }
    try {
      return await job();
    } finally {
      const next = this.decodeWaiters.shift();
      if (next) next();
      else this.decodeInFlight--;
    }
  }

  private loadBuffer(
    key: string,
    url: string,
    shouldRetain: () => boolean,
  ): Promise<AudioBuffer | null> {
    const existing = this.buffers.get(key);
    if (existing) return Promise.resolve(existing);
    const pending = this.pendingLoads.get(key);
    if (pending) return pending;

    const ctx = this.ensureContext();
    if (!ctx || this.disposed) return Promise.resolve(null);

    const task = this.runDecodeBounded(async (): Promise<AudioBuffer | null> => {
      if (this.disposed || !this.ctx) return null;
      try {
        const res = await fetch(url);
        if (!res.ok || this.disposed) return null;
        const arr = await res.arrayBuffer();
        if (this.disposed || !this.ctx) return null;
        const buf = await this.ctx.decodeAudioData(arr);
        if (!this.disposed && shouldRetain()) {
          this.buffers.set(key, buf);
          this.loadedCount++;
        }
        return buf;
      } catch {
        // Graceful fallback in headless/offline environments
        return null;
      }
    }).finally(() => {
      this.pendingLoads.delete(key);
    });

    this.pendingLoads.set(key, task);
    return task;
  }

  private loadVoiceBuffer(id: string): Promise<AudioBuffer | null> {
    const key = `voice:${id}`;
    return this.loadBuffer(
      key,
      `./audio/voices/${id}.mp3`,
      () => PERSISTENT_VOICE_SET.has(id) || this.retainedEncounterVoices.has(id),
    );
  }

  private async loadCoreBuffers(): Promise<void> {
    const ambientTasks = AMBIENT_LOOP_FILES.map((k) =>
      this.loadBuffer(`sfx:${k}`, `./audio/${k}.mp3`, () => true),
    );
    this.ambientReadyPromise = Promise.all(ambientTasks).then(() => undefined);

    const coreTasks: Array<Promise<AudioBuffer | null>> = [
      ...CORE_DISPATCH_VOICES.map((k) => this.loadVoiceBuffer(k)),
      ...CORE_SFX_FILES.map((k) => this.loadBuffer(`sfx:${k}`, `./audio/${k}.mp3`, () => true)),
    ];
    await Promise.all([this.ambientReadyPromise, ...coreTasks]);
  }

  private startAmbientLoops(): void {
    if (
      this.disposed ||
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
   * Streams and decodes on demand if prefetching for this encounter has not finished yet.
   */
  playVoice(
    id: string,
    mode: 'dispatch' | 'intercom',
    distorted = false,
    rate = 1.0,
    pan = 0,
  ): void {
    if (this.disposed || !this.ctx || !this.voiceBus || this.muted) return;
    const reqToken = ++this.voiceRequestToken;

    const existing = this.buffers.get(`voice:${id}`);
    if (existing) {
      this.startVoiceBuffer(id, existing, mode, distorted, rate, pan);
      return;
    }
    void this.playVoiceAfterLoad(id, reqToken, mode, distorted, rate, pan);
  }

  private async playVoiceAfterLoad(
    id: string,
    reqToken: number,
    mode: 'dispatch' | 'intercom',
    distorted: boolean,
    rate: number,
    pan: number,
  ): Promise<void> {
    const loaded = await this.loadVoiceBuffer(id);
    if (!loaded || this.disposed || this.muted || this.voiceRequestToken !== reqToken) return;
    this.startVoiceBuffer(id, loaded, mode, distorted, rate, pan);
  }

  private stopActiveVoice(): void {
    const prevId = this.activeVoiceId;
    if (this.activeVoiceSource) {
      const prevSrc = this.activeVoiceSource;
      this.activeVoiceSource = null;
      this.activeVoiceId = null;
      try {
        prevSrc.stop();
      } catch {
        // ignore
      }
    }
    if (prevId) {
      this.finalizeDeferredEviction(prevId);
    }
  }

  private finalizeDeferredEviction(id: string): void {
    if (!this.evictAfterPlayback.has(id)) return;
    this.evictAfterPlayback.delete(id);
    if (!PERSISTENT_VOICE_SET.has(id) && !this.retainedEncounterVoices.has(id)) {
      this.buffers.delete(`voice:${id}`);
    }
  }

  private startVoiceBuffer(
    id: string,
    buf: AudioBuffer,
    mode: 'dispatch' | 'intercom',
    distorted: boolean,
    rate: number,
    pan: number,
  ): void {
    if (this.disposed || !this.ctx || !this.voiceBus || this.muted) return;
    this.stopActiveVoice();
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
    this.activeVoiceId = id;
    src.addEventListener('ended', () => {
      if (this.activeVoiceSource === src) {
        this.activeVoiceSource = null;
        this.activeVoiceId = null;
      }
      this.finalizeDeferredEviction(id);
    });
    src.start();
  }
}
