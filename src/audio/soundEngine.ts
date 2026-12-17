import { InstrumentId } from '../game/types';

export class MarsSoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private motorOsc1: OscillatorNode | null = null;
  private motorOsc2: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private windFilter: BiquadFilterNode | null = null;
  private windGain: GainNode | null = null;
  private gravelGain: GainNode | null = null;
  private stationHumGain: GainNode | null = null;
  private thrusterNoiseGain: GainNode | null = null;
  private thrusterNoiseFilter: BiquadFilterNode | null = null;
  private thrusterSubOsc: OscillatorNode | null = null;
  private thrusterSubGain: GainNode | null = null;
  private muted = false;
  private initialized = false;
  private lastWarningAt = 0;

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;
      const master = ctx.createGain();
      // Start at 0 and ramp up gently to prevent a Web Audio DC-step startup thud
      master.gain.setValueAtTime(0, ctx.currentTime);
      if (!this.muted) {
        master.gain.linearRampToValueAtTime(0.65, ctx.currentTime + 0.35);
      }
      master.connect(ctx.destination);
      this.masterGain = master;

      // 1. Electric rover motor dual-oscillator servo hum
      const motorGain = ctx.createGain();
      motorGain.gain.value = 0;
      const motorFilter = ctx.createBiquadFilter();
      motorFilter.type = 'lowpass';
      motorFilter.frequency.value = 420;
      motorGain.connect(motorFilter);
      motorFilter.connect(master);

      const osc1 = ctx.createOscillator();
      osc1.type = 'triangle';
      osc1.frequency.value = 62;
      osc1.connect(motorGain);
      osc1.start();

      const osc2 = ctx.createOscillator();
      osc2.type = 'sine';
      osc2.frequency.value = 124;
      osc2.connect(motorGain);
      osc2.start();

      this.motorOsc1 = osc1;
      this.motorOsc2 = osc2;
      this.motorGain = motorGain;

      // 2. Shared noise buffer for wind & regolith gravel crunch (DC-balanced to avoid loop thumps)
      const bufferSize = ctx.sampleRate * 2;
      const noiseBuffer = ctx.createBuffer(1, bufferSize, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let lastOut = 0;
      let sum = 0;
      for (let i = 0; i < bufferSize; i++) {
        const white = Math.random() * 2 - 1;
        // Brown-pinkish noise smoothing
        data[i] = (lastOut + 0.06 * white) / 1.06;
        lastOut = data[i];
        sum += data[i];
      }
      const mean = sum / bufferSize;
      for (let i = 0; i < bufferSize; i++) {
        data[i] -= mean;
      }

      const windSrc = ctx.createBufferSource();
      windSrc.buffer = noiseBuffer;
      windSrc.loop = true;
      const windFilter = ctx.createBiquadFilter();
      windFilter.type = 'bandpass';
      windFilter.frequency.value = 280;
      windFilter.Q.value = 1.4;
      const windGain = ctx.createGain();
      windGain.gain.value = 0;
      windSrc.connect(windFilter);
      windFilter.connect(windGain);
      windGain.connect(master);
      windSrc.start();

      this.windFilter = windFilter;
      this.windGain = windGain;

      // Regolith gravel roll texture
      const gravelSrc = ctx.createBufferSource();
      gravelSrc.buffer = noiseBuffer;
      gravelSrc.loop = true;
      const gravelFilter = ctx.createBiquadFilter();
      gravelFilter.type = 'highpass';
      gravelFilter.frequency.value = 620;
      const gravelGain = ctx.createGain();
      gravelGain.gain.value = 0;
      gravelSrc.connect(gravelFilter);
      gravelFilter.connect(gravelGain);
      gravelGain.connect(master);
      gravelSrc.start();
      this.gravelGain = gravelGain;

      // Station interior subtle power bus hum
      const stationOsc = ctx.createOscillator();
      stationOsc.type = 'sine';
      stationOsc.frequency.value = 54;
      const stationGain = ctx.createGain();
      stationGain.gain.value = 0;
      stationOsc.connect(stationGain);
      stationGain.connect(master);
      stationOsc.start();
      this.stationHumGain = stationGain;

      // Emergency thruster rocket plume (filtered broadband roar + sub-bass mechanical pulse)
      const thrusterSrc = ctx.createBufferSource();
      thrusterSrc.buffer = noiseBuffer;
      thrusterSrc.loop = true;
      const thrusterFilter = ctx.createBiquadFilter();
      thrusterFilter.type = 'lowpass';
      thrusterFilter.frequency.value = 920;
      const thrusterGain = ctx.createGain();
      thrusterGain.gain.value = 0;
      thrusterSrc.connect(thrusterFilter);
      thrusterFilter.connect(thrusterGain);
      thrusterGain.connect(master);
      thrusterSrc.start();
      this.thrusterNoiseFilter = thrusterFilter;
      this.thrusterNoiseGain = thrusterGain;

      const thrusterSubOsc = ctx.createOscillator();
      thrusterSubOsc.type = 'sawtooth';
      thrusterSubOsc.frequency.value = 58;
      const subFilter = ctx.createBiquadFilter();
      subFilter.type = 'lowpass';
      subFilter.frequency.value = 140;
      const thrusterSubGain = ctx.createGain();
      thrusterSubGain.gain.value = 0;
      thrusterSubOsc.connect(subFilter);
      subFilter.connect(thrusterSubGain);
      thrusterSubGain.connect(master);
      thrusterSubOsc.start();
      this.thrusterSubOsc = thrusterSubOsc;
      this.thrusterSubGain = thrusterSubGain;

      this.initialized = true;
    } catch {
      // AudioContext unavailable in restricted environments
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 0.65, this.ctx.currentTime, 0.05);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public updateContinuous(params: {
    active: boolean;
    speedMs: number;
    weatherIntensity: number;
    insideCave: boolean;
    nearStation: boolean;
    thrusterActive?: boolean;
    timeSec: number;
  }): void {
    if (!this.initialized || !this.ctx) return;
    const now = this.ctx.currentTime;

    if (!params.active) {
      this.motorGain?.gain.setTargetAtTime(0, now, 0.06);
      this.gravelGain?.gain.setTargetAtTime(0, now, 0.06);
      this.windGain?.gain.setTargetAtTime(0, now, 0.08);
      this.stationHumGain?.gain.setTargetAtTime(0, now, 0.08);
      this.thrusterNoiseGain?.gain.setTargetAtTime(0, now, 0.05);
      this.thrusterSubGain?.gain.setTargetAtTime(0, now, 0.05);
      return;
    }

    const speedNorm = Math.min(1, Math.abs(params.speedMs) / 9);
    if (this.motorOsc1 && this.motorOsc2 && this.motorGain) {
      this.motorOsc1.frequency.setTargetAtTime(56 + speedNorm * 95, now, 0.08);
      this.motorOsc2.frequency.setTargetAtTime(112 + speedNorm * 195, now, 0.08);
      this.motorGain.gain.setTargetAtTime(speedNorm > 0.03 ? 0.035 + speedNorm * 0.055 : 0, now, 0.08);
    }

    if (this.gravelGain) {
      this.gravelGain.gain.setTargetAtTime(speedNorm > 0.05 ? speedNorm * 0.085 : 0, now, 0.08);
    }

    if (this.windFilter && this.windGain) {
      const caveMuffle = params.insideCave ? 0.25 : 1.0;
      const baseWind = 0.02 + params.weatherIntensity * 0.14;
      const gust = Math.sin(params.timeSec * 0.7) * 45 + Math.cos(params.timeSec * 1.3) * 25;
      this.windFilter.frequency.setTargetAtTime(
        (220 + params.weatherIntensity * 340 + gust) * (params.insideCave ? 0.55 : 1),
        now,
        0.15,
      );
      this.windGain.gain.setTargetAtTime(baseWind * caveMuffle, now, 0.15);
    }

    if (this.stationHumGain) {
      this.stationHumGain.gain.setTargetAtTime(params.nearStation ? 0.024 : 0, now, 0.2);
    }

    if (this.thrusterNoiseGain && this.thrusterNoiseFilter && this.thrusterSubGain && this.thrusterSubOsc) {
      if (params.thrusterActive) {
        const flutter = Math.sin(params.timeSec * 29) * 120;
        this.thrusterNoiseFilter.frequency.setTargetAtTime(980 + flutter, now, 0.04);
        this.thrusterNoiseGain.gain.setTargetAtTime(0.24, now, 0.04);
        this.thrusterSubOsc.frequency.setTargetAtTime(58 + Math.sin(params.timeSec * 18) * 6, now, 0.04);
        this.thrusterSubGain.gain.setTargetAtTime(0.11, now, 0.04);
      } else {
        this.thrusterNoiseGain.gain.setTargetAtTime(0, now, 0.06);
        this.thrusterSubGain.gain.setTargetAtTime(0, now, 0.06);
      }
    }
  }

  public playInstrumentSound(instrument: InstrumentId): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;

    if (instrument === 'camera') {
      // Crisp optical shutter click
      this.playTone(960, 0.045, 'square', 0.08, now);
      this.playTone(480, 0.05, 'triangle', 0.07, now + 0.04);
      return;
    }

    if (instrument === 'gpr') {
      // Subsurface sonar ping
      this.playTone(720, 0.28, 'sine', 0.11, now, 280);
      this.playTone(540, 0.22, 'sine', 0.06, now + 0.22, 220);
      return;
    }

    if (instrument === 'drill') {
      // Robotic arm whine + mechanical percussion pulse
      this.playTone(180, 0.35, 'sawtooth', 0.06, now, 260);
      for (let i = 0; i < 6; i++) {
        this.playTone(95 + (i % 2) * 22, 0.09, 'sawtooth', 0.09, now + 0.32 + i * 0.11, 65);
      }
      return;
    }

    if (instrument === 'microscope') {
      // Precision optical focus tones
      this.playTone(520, 0.12, 'sine', 0.07, now, 680);
      this.playTone(880, 0.16, 'sine', 0.07, now + 0.14);
      return;
    }

    // Spectrometer / Chemical / Atmospheric scientific sweep
    this.playTone(440, 0.14, 'triangle', 0.07, now, 660);
    this.playTone(660, 0.18, 'sine', 0.06, now + 0.15, 880);
  }

  public playServoChime(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(260, 0.18, 'triangle', 0.06, now, 340);
  }

  public playDiscoveryFanfare(major = false): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    const notes = major ? [392, 493.88, 587.33, 783.99, 987.77] : [440, 554.37, 659.25];
    notes.forEach((freq, idx) => {
      this.playTone(freq, 0.32, 'sine', 0.09, now + idx * 0.11);
    });
  }

  public playWarningBeep(): void {
    if (!this.ctx || !this.masterGain || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this.lastWarningAt < 8000) return;
    this.lastWarningAt = nowMs;
    const now = this.ctx.currentTime;
    this.playTone(840, 0.1, 'square', 0.05, now);
    this.playTone(620, 0.14, 'square', 0.05, now + 0.14);
  }

  private playTone(
    freq: number,
    duration: number,
    type: OscillatorType,
    volume: number,
    startTime: number,
    endFreq?: number,
  ): void {
    if (!this.ctx || !this.masterGain) return;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, startTime);
    if (endFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), startTime + duration);
    }
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.linearRampToValueAtTime(volume, startTime + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + duration);
    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(startTime);
    osc.stop(startTime + duration + 0.02);
  }

  public playCollectSound(): void {
    this.unlock();
    if (!this.ctx || !this.masterGain || this.muted) return;
    const now = this.ctx.currentTime;
    this.playTone(587.33, 0.11, 'sine', 0.09, now);
    this.playTone(880, 0.18, 'triangle', 0.08, now + 0.07);
  }

  public dispose(): void {
    try {
      this.motorOsc1?.stop();
      this.motorOsc2?.stop();
      this.thrusterSubOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.initialized = false;
  }
}
