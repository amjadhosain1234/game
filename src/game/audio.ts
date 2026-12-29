export class TransitAudio {
  private ctx: AudioContext | null = null;
  private motorOsc: OscillatorNode | null = null;
  private motorGain: GainNode | null = null;
  private muted = false;
  private unlocked = false;

  unlock(): void {
    if (this.unlocked) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AC =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.unlocked = true;

      // Subtle futuristic electric transit motor hum
      const osc = this.ctx.createOscillator();
      const filter = this.ctx.createBiquadFilter();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.value = 68;
      filter.type = 'lowpass';
      filter.frequency.value = 260;
      gain.gain.value = 0;
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.ctx.destination);
      osc.start();
      this.motorOsc = osc;
      this.motorGain = gain;
    } catch {
      // Ignore audio errors on restricted devices
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.motorGain && this.ctx) {
      this.motorGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  updateMotor(speedAbs: number, active: boolean): void {
    if (!this.ctx || !this.motorOsc || !this.motorGain) return;
    const now = this.ctx.currentTime;
    if (this.muted || !active) {
      this.motorGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const norm = Math.min(1, speedAbs / 24);
    this.motorOsc.frequency.setTargetAtTime(58 + norm * 165, now, 0.06);
    this.motorGain.gain.setTargetAtTime(0.014 + norm * 0.032, now, 0.08);
  }

  playDoorHiss(opening: boolean): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    // Soft pneumatic filtered noise burst
    const len = Math.floor(this.ctx.sampleRate * 0.28);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    }
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(opening ? 1400 : 1050, now);
    filter.Q.value = 1.6;
    const gain = this.ctx.createGain();
    gain.gain.setValueAtTime(0.08, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.28);
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    src.start(now);

    // Subtle transit chime
    this.tone(opening ? 587.33 : 440, 0.16, 0.055, 'sine', 0.03);
    this.tone(opening ? 880 : 349.23, 0.2, 0.045, 'sine', 0.11);
  }

  playBoardingChime(progress01: number): void {
    if (this.muted || !this.ctx) return;
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const idx = Math.min(scale.length - 1, Math.floor(progress01 * (scale.length - 1)));
    this.tone(scale[idx], 0.16, 0.06, 'sine', 0);
  }

  playStopComplete(): void {
    if (this.muted || !this.ctx) return;
    this.tone(523.25, 0.2, 0.065, 'triangle', 0);
    this.tone(659.25, 0.22, 0.065, 'triangle', 0.08);
    this.tone(1046.5, 0.36, 0.075, 'triangle', 0.16);
  }

  playCollision(intensity: number): void {
    if (this.muted || !this.ctx) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(125 + intensity * 40, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.22);
    const vol = Math.min(0.18, 0.07 + intensity * 0.1);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 340;
    osc.connect(lp);
    lp.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(now);
    osc.stop(now + 0.25);
  }

  playHorn(): void {
    if (this.muted || !this.ctx) return;
    this.tone(311.13, 0.28, 0.06, 'triangle', 0);
    this.tone(392.0, 0.28, 0.055, 'triangle', 0);
  }

  playVictory(): void {
    if (this.muted || !this.ctx) return;
    [523.25, 659.25, 783.99, 1046.5].forEach((freq, i) => {
      this.tone(freq, 0.45, 0.075, 'triangle', i * 0.11);
    });
  }

  playDefeat(): void {
    if (this.muted || !this.ctx) return;
    [349.23, 311.13, 261.63].forEach((freq, i) => {
      this.tone(freq, 0.35, 0.065, 'sawtooth', i * 0.14);
    });
  }

  private tone(
    freq: number,
    duration: number,
    volume: number,
    type: OscillatorType,
    delay: number,
  ): void {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  dispose(): void {
    try {
      this.motorOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
    this.motorOsc = null;
    this.motorGain = null;
    this.unlocked = false;
  }
}
