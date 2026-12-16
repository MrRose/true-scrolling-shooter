// Synthesized sound effects with the Web Audio API: no audio files needed.
export class Sfx {
  constructor() {
    this.ctx = null;
    this.lastShot = 0;
  }

  // Browsers only allow audio after a user gesture, so call this from a tap.
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      const len = this.ctx.sampleRate;
      this.noise = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this.noise.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;

      // Continuous tape-rewind sound, silent until setRewind() turns it up.
      const src = this.ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      this.rewindFilter = this.ctx.createBiquadFilter();
      this.rewindFilter.type = 'bandpass';
      this.rewindFilter.Q.value = 4;
      this.rewindGain = this.ctx.createGain();
      this.rewindGain.gain.value = 0;
      const wobble = this.ctx.createOscillator();
      wobble.type = 'sawtooth';
      wobble.frequency.value = 90;
      this.wobbleGain = this.ctx.createGain();
      this.wobbleGain.gain.value = 0;
      this.wobble = wobble;
      src.connect(this.rewindFilter).connect(this.rewindGain).connect(this.master);
      wobble.connect(this.wobbleGain).connect(this.master);
      src.start();
      wobble.start();
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  tone(type, f0, f1, dur, vol, delay = 0) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime + delay;
    const o = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  burst(dur, vol, freq) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const s = this.ctx.createBufferSource();
    s.buffer = this.noise;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(freq, t);
    f.frequency.exponentialRampToValueAtTime(80, t + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.master);
    s.start(t, Math.random() * 0.5);
    s.stop(t + dur + 0.02);
  }

  shoot() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (now - this.lastShot < 0.07) return;
    this.lastShot = now;
    this.tone('square', 1400, 500, 0.05, 0.035);
  }

  // Shot bouncing off armor.
  clink() { this.tone('triangle', 2200, 1500, 0.05, 0.04); }

  hit() { this.tone('triangle', 600, 300, 0.04, 0.05); }

  explode(big = false) {
    this.burst(big ? 1.2 : 0.45, big ? 0.9 : 0.4, big ? 2500 : 1800);
    this.tone('sine', big ? 120 : 180, 30, big ? 0.9 : 0.35, big ? 0.5 : 0.25);
  }

  playerHit() {
    this.tone('sawtooth', 300, 40, 0.5, 0.25);
    this.burst(0.6, 0.6, 1200);
  }

  powerup() {
    [523, 659, 784, 1046].forEach((f, i) => this.tone('square', f, f, 0.09, 0.06, i * 0.06));
  }

  // amount 0..1: how fast time is rewinding.
  setRewind(amount) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.rewindGain.gain.setTargetAtTime(amount * 0.35, t, 0.03);
    this.rewindFilter.frequency.setTargetAtTime(500 + amount * 2500, t, 0.03);
    this.wobbleGain.gain.setTargetAtTime(amount * 0.03, t, 0.03);
    this.wobble.frequency.setTargetAtTime(60 + amount * 160, t, 0.03);
  }

  warning() {
    for (let i = 0; i < 3; i++) this.tone('sawtooth', 440, 220, 0.35, 0.12, i * 0.45);
  }
}
