import { clamp } from './rules.js';

// The soundtrack and vehicle sounds are synthesized locally after a user gesture.
// No audio downloads, autoplay surprises, or third-party services are required.
export class GameAudio {
  constructor(settings) {
    this.settings = settings; this.started = false; this.station = 0; this.tick = 0; this.lastBeat = 0;
    this.stations = ['항구의 주파수', '가마 라디오 88.4', '라디오 끔'];
  }
  start() {
    if (this.started) { if (this.context?.state === 'suspended') this.context.resume(); return; }
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext) return;
      const ctx = this.context = new AudioContext();
      this.master = ctx.createGain(); this.master.gain.value = this.settings.volume * .36; this.master.connect(ctx.destination);
      this.music = ctx.createGain(); this.music.gain.value = this.settings.music * .15; this.music.connect(ctx.destination);
      this.engine = ctx.createOscillator(); this.engine.type = 'sawtooth';
      this.engineFilter = ctx.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 210;
      this.engineGain = ctx.createGain(); this.engineGain.gain.value = .12;
      this.engine.connect(this.engineFilter); this.engineFilter.connect(this.engineGain); this.engineGain.connect(this.master); this.engine.start();
      this.sub = ctx.createOscillator(); this.sub.type = 'triangle'; this.sub.frequency.value = 38;
      this.subGain = ctx.createGain(); this.subGain.gain.value = .16; this.sub.connect(this.subGain); this.subGain.connect(this.master); this.sub.start();
      this.siren = ctx.createOscillator(); this.siren.type = 'sine'; this.sirenGain = ctx.createGain(); this.sirenGain.gain.value = 0;
      this.sirenPan = ctx.createStereoPanner(); this.siren.connect(this.sirenGain); this.sirenGain.connect(this.sirenPan); this.sirenPan.connect(this.master); this.siren.start();
      this.started = true;
    } catch { this.started = false; }
  }
  setSettings(settings) {
    this.settings = settings;
    if (this.started) {
      this.master.gain.setTargetAtTime(settings.volume * .36, this.context.currentTime, .1);
      this.music.gain.setTargetAtTime(this.station === 2 ? 0 : settings.music * .15, this.context.currentTime, .1);
    }
  }
  nextStation() {
    this.station = (this.station + 1) % this.stations.length; this.setSettings(this.settings); return this.stations[this.station];
  }
  tone(frequency, duration = .15, gain = .12, type = 'sine', bus = this.master) {
    if (!this.started) return;
    const c = this.context, now = c.currentTime;
    const o = c.createOscillator(), g = c.createGain(); o.type = type; o.frequency.value = frequency;
    g.gain.setValueAtTime(0, now); g.gain.linearRampToValueAtTime(gain, now + .01); g.gain.exponentialRampToValueAtTime(.001, now + duration);
    o.connect(g); g.connect(bus); o.start(now); o.stop(now + duration + .03);
    o.onended = () => { o.disconnect(); g.disconnect(); };
  }
  effect(type) {
    this.start(); if (!this.started) return;
    if (type === 'checkpoint') { this.tone(659, .15); setTimeout(() => this.tone(880, .24), 75); }
    if (type === 'success') { for (const [i, f] of [440, 554, 659, 880].entries()) setTimeout(() => this.tone(f, .45, .2), i * 110); }
    if (type === 'impact') this.tone(52, .23, .4, 'sawtooth');
    if (type === 'horn') { this.tone(310, .4, .28, 'sawtooth'); this.tone(392, .4, .13, 'triangle'); }
    if (type === 'click') this.tone(760, .07, .06);
    if (type === 'fail') { this.tone(220, .4, .2); setTimeout(() => this.tone(164, .55, .2), 180); }
  }
  chord(frequencies) {
    this.start(); if (!this.started) return;
    frequencies.forEach((f, i) => setTimeout(() => this.tone(f, i ? 1.1 : 1.3, i ? .1 : .14, 'triangle'), i * 30));
  }
  update(speed, throttle, wanted, time, paused = false) {
    if (!this.started) return;
    const c = this.context, now = c.currentTime;
    const gear = Math.max(1, Math.min(6, Math.floor(Math.abs(speed) / 10) + 1));
    const rpm = (Math.abs(speed) % 10) / 10;
    const freq = 32 + rpm * 56 + (throttle ? 10 : 0);
    this.engine.frequency.setTargetAtTime(freq, now, .15);
    this.engineFilter.frequency.setTargetAtTime(180 + Math.abs(speed) * 13 + (throttle ? 130 : 0), now, .15);
    this.engineGain.gain.setTargetAtTime(paused ? .025 : .10 + Math.abs(speed) * .003, now, .12);
    this.sub.frequency.setTargetAtTime(freq * .52, now, .15);
    this.siren.frequency.setTargetAtTime(630 + Math.sin(time * 4.6) * 290, now, .05);
    this.sirenGain.gain.setTargetAtTime(wanted && !paused ? .045 : 0, now, .2);
    this.sirenPan.pan.setTargetAtTime(Math.sin(time * .4) * .7, now, .1);
    if (this.station !== 2 && !paused && now - this.lastBeat > (this.station === 0 ? .245 : .30)) {
      this.lastBeat = now; const step = this.tick++ % 32;
      const bass = this.station === 0 ? [65.41, 65.41, 77.78, 58.27] : [55, 65.41, 73.42, 82.41];
      if (step % 4 === 0) this.tone(bass[Math.floor(step / 8)], .38, .58, 'triangle', this.music);
      if (step % 8 === 0) this.tone(49, .16, .8, 'sine', this.music);
      if (step % 8 === 4) this.tone(183, .06, .22, 'triangle', this.music);
      if (step % 2 === 0) this.tone(2400 + step * 27, .025, .038, 'square', this.music);
      if ([3, 10, 17, 23, 29].includes(step)) this.tone([261.63, 311.13, 392, 466.16][Math.floor(step / 8)], .5, .10, 'sine', this.music);
    }
    return gear;
  }
  dispose() {
    if (this.context) { this.context.close(); this.context = null; }
    this.started = false;
  }
}
