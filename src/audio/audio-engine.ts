/**
 * BOOTH 9 - ElevenLabs Horror Soundscape & Intercom/Radio DSP Audio Engine.
 * Loads real ElevenLabs SFX & spoken voice MP3s from ./audio/ and routes intercom/radio
 * speech through a live WebAudio bandpass + soft-saturation + faint static carrier chain.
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

export class BoothAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private buffers = new Map<string, AudioBuffer>();
  private loadingPromise: Promise<void> | null = null;

  private rainGain: GainNode | null = null;
  private fluorGain: GainNode | null = null;
  private heartGain: GainNode | null = null;
  private loopsStarted = false;
  private activeVoiceSource: AudioBufferSourceNode | null = null;

  muted = false;
  loadedCount = 0;

  async preload(): Promise<void> {
    if (this.loadingPromise) return this.loadingPromise;
    this.loadingPromise = this.loadAllBuffers();
    return this.loadingPromise;
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return null;
      this.ctx = new AC();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : 0.92;
      this.masterGain.connect(this.ctx.destination);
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
    if (this.loopsStarted || !this.ctx || !this.masterGain) return;
    this.loopsStarted = true;

    const makeLoop = (key: string, initVol: number): GainNode | null => {
      const buf = this.buffers.get(key);
      if (!buf || !this.ctx || !this.masterGain) return null;
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = this.ctx.createGain();
      gain.gain.value = initVol;
      src.connect(gain);
      gain.connect(this.masterGain);
      src.start();
      return gain;
    };

    this.rainGain = makeLoop('sfx:rain_booth_loop', 0.34);
    this.fluorGain = makeLoop('sfx:fluor_buzz_loop', 0.14);
    this.heartGain = makeLoop('sfx:heartbeat_dread', 0.0);
  }

  updateAtmosphere(params: {
    dread: number;
    shutterPos: number;
    breakerTripped: boolean;
    fluorFlicker: number;
  }): void {
    if (!this.ctx || !this.loopsStarted) return;
    const now = this.ctx.currentTime;
    if (this.rainGain) {
      // Muffling rain slightly when the heavy steel shutter drops adds huge tactile presence!
      const targetRain = 0.36 - params.shutterPos * 0.14;
      this.rainGain.gain.setTargetAtTime(targetRain, now, 0.12);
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

  playSfx(id: string, volume = 0.75, rate = 1.0): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const buf = this.buffers.get(`sfx:${id}`);
    if (!buf) return;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    const g = this.ctx.createGain();
    g.gain.value = volume;
    src.connect(g);
    g.connect(this.masterGain);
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
  playVoice(id: string, mode: 'dispatch' | 'intercom', distorted = false, rate = 1.0): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const buf = this.buffers.get(`voice:${id}`);
    if (!buf) return;

    // Stop any previous overlapping voice cleanly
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

    // Bandpass telephone/intercom EQ (crisp voice intelligibility + authentic hardware grit!)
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

    // Cached analog speaker overdrive waveshaper (zero per-call Float32Array allocation!)
    const shaper = this.ctx.createWaveShaper();
    shaper.curve = this.getShaperCurve(mode, distorted);

    const outGain = this.ctx.createGain();
    outGain.gain.value = mode === 'dispatch' ? 0.88 : 0.96;

    src.connect(hp);
    hp.connect(lp);
    lp.connect(midPeak);
    midPeak.connect(shaper);
    shaper.connect(outGain);
    outGain.connect(this.masterGain);

    this.activeVoiceSource = src;
    src.addEventListener('ended', () => {
      if (this.activeVoiceSource === src) {
        this.activeVoiceSource = null;
      }
    });
    src.start();
  }
}
