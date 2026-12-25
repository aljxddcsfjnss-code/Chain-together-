class SoundEngine {
  private ctx: AudioContext | null = null;
  private muted = false;
  private volume = 0.7;
  private lastStepTime = 0;
  private lastChainCreak = 0;
  private windNode: GainNode | null = null;

  public unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    try {
      this.ctx = new AudioCtx();
      this.startAmbientWind();
    } catch {
      this.ctx = null;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.windNode && this.ctx) {
      this.windNode.gain.setTargetAtTime(muted ? 0 : 0.028 * this.volume, this.ctx.currentTime, 0.08);
    }
  }

  public setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.windNode && this.ctx && !this.muted) {
      this.windNode.gain.setTargetAtTime(0.028 * this.volume, this.ctx.currentTime, 0.08);
    }
  }

  private startAmbientWind(): void {
    if (!this.ctx) return;
    const bufferSize = this.ctx.sampleRate * 2;
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = last * 1.8;
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    noise.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 340;
    filter.Q.value = 0.7;

    const gain = this.ctx.createGain();
    gain.gain.value = this.muted ? 0 : 0.028 * this.volume;

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(this.ctx.destination);
    noise.start();
    this.windNode = gain;
  }

  private tone(
    freqStart: number,
    freqEnd: number,
    duration: number,
    type: OscillatorType,
    peakGain: number,
    delay = 0,
  ): void {
    if (this.muted || !this.ctx || this.ctx.state !== 'running') return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freqStart, t0);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), t0 + duration);
    gain.gain.setValueAtTime(0.0001, t0);
    gain.gain.linearRampToValueAtTime(peakGain * this.volume, t0 + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t0 + duration);
    osc.connect(gain);
    gain.connect(this.ctx.destination);
    osc.start(t0);
    osc.stop(t0 + duration + 0.02);
  }

  public playStep(): void {
    const now = performance.now();
    if (now - this.lastStepTime < 210) return;
    this.lastStepTime = now;
    const pitch = 1 + (Math.random() - 0.5) * 0.16;
    this.tone(115 * pitch, 65 * pitch, 0.055, 'triangle', 0.08);
  }

  public playJump(): void {
    const p = 0.94 + Math.random() * 0.12;
    this.tone(180 * p, 420 * p, 0.14, 'sine', 0.16);
    this.tone(240 * p, 520 * p, 0.1, 'triangle', 0.08, 0.02);
  }

  public playLand(intensity: number): void {
    const w = Math.max(0.2, Math.min(1, intensity));
    this.tone(110, 42, 0.14, 'triangle', 0.22 * w);
  }

  public playBounce(): void {
    this.tone(190, 680, 0.24, 'sine', 0.24);
    this.tone(280, 880, 0.18, 'triangle', 0.1, 0.04);
  }

  public playChainTension(tension: number): void {
    const now = performance.now();
    if (tension < 0.72 || now - this.lastChainCreak < 260) return;
    this.lastChainCreak = now;
    const p = 680 + tension * 340 + (Math.random() - 0.5) * 60;
    this.tone(p, p * 0.85, 0.06, 'sawtooth', 0.035 * tension);
  }

  public playAnchor(engaged: boolean): void {
    if (engaged) {
      this.tone(260, 140, 0.09, 'square', 0.08);
    } else {
      this.tone(200, 320, 0.07, 'triangle', 0.06);
    }
  }

  public playCrystal(): void {
    this.tone(660, 880, 0.14, 'sine', 0.14);
    this.tone(990, 1320, 0.22, 'triangle', 0.1, 0.06);
  }

  public playCheckpoint(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((n, i) => {
      this.tone(n, n * 1.005, 0.34, 'triangle', 0.12, i * 0.08);
    });
  }

  public playHit(): void {
    this.tone(190, 52, 0.19, 'sawtooth', 0.22);
    this.tone(540, 180, 0.11, 'square', 0.08);
  }

  public playVictory(): void {
    const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    chord.forEach((n, i) => {
      this.tone(n, n, 0.72, 'triangle', 0.14, i * 0.09);
    });
  }

  public playUiClick(): void {
    this.tone(520, 660, 0.05, 'sine', 0.06);
  }
}

export const soundEngine = new SoundEngine();
