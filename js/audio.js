/* ─────────────────────────────────────────────────────────────
   audio.js — Web Audio 합성 엔진음 · 깜빡이 틱 · 경보 · 확인음 (+ 선택적 한국어 안내)
   ───────────────────────────────────────────────────────────── */
export const Snd = {
  ctx: null, master: null, osc: null, osc2: null, gain: null, filter: null, ready: false,
  enabled: true, voiceOn: false,
  init() {
    if (this.ctx || !this.enabled) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      // 엔진: 톱니 + 사각 저음 2개를 로우패스로
      this.osc = this.ctx.createOscillator(); this.osc.type = 'sawtooth'; this.osc.frequency.value = 46;
      this.osc2 = this.ctx.createOscillator(); this.osc2.type = 'square'; this.osc2.frequency.value = 23;
      this.filter = this.ctx.createBiquadFilter(); this.filter.type = 'lowpass'; this.filter.frequency.value = 320; this.filter.Q.value = 1.2;
      this.gain = this.ctx.createGain(); this.gain.gain.value = 0;
      const g2 = this.ctx.createGain(); g2.gain.value = 0.4;
      this.osc.connect(this.filter); this.osc2.connect(g2); g2.connect(this.filter);
      this.filter.connect(this.gain); this.gain.connect(this.master);
      this.osc.start(); this.osc2.start();
      this.ready = true;
    } catch (e) { this.ctx = null; }
  },
  resume() { if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume().catch(() => {}); },
  beep(freq, dur, type, vol) {
    if (!this.enabled) return;
    this.init(); if (!this.ctx) return;
    try {
      const o = this.ctx.createOscillator(), g = this.ctx.createGain();
      o.type = type || 'sine'; o.frequency.value = freq;
      const t = this.ctx.currentTime;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol || 0.12, t + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 0.12));
      o.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + (dur || 0.12) + 0.02);
    } catch (e) {}
  },
  engine(on, kmh, rpm) {
    if (!this.ready || !this.enabled) return;
    try {
      const t = this.ctx.currentTime;
      const g = on ? 0.03 + Math.min(0.05, (rpm || kmh * 60) / 90000 + kmh / 900) : 0;
      this.gain.gain.setTargetAtTime(g, t, 0.08);
      const f = 40 + kmh * 3.0 + (rpm || 0) * 0.006;
      this.osc.frequency.setTargetAtTime(f, t, 0.09);
      this.osc2.frequency.setTargetAtTime(f * 0.5, t, 0.09);
      this.filter.frequency.setTargetAtTime(260 + kmh * 24 + (rpm || 0) * 0.08, t, 0.1);
    } catch (e) {}
  },
  tick() { this.beep(2100, 0.028, 'square', 0.045); },
  chime() { this.beep(880, 0.12, 'sine', 0.11); setTimeout(() => this.beep(1320, 0.16, 'sine', 0.09), 110); },
  buzz() { this.beep(160, 0.22, 'square', 0.13); },
  alarm() { this.beep(1100, 0.1, 'square', 0.13); setTimeout(() => this.beep(1100, 0.1, 'square', 0.13), 150); },
  speak(text) {
    if (!this.voiceOn || !('speechSynthesis' in window)) return;
    try {
      const u = new SpeechSynthesisUtterance(text);
      u.lang = 'ko-KR'; u.rate = 1.06; u.pitch = 1;
      window.speechSynthesis.cancel();
      window.speechSynthesis.speak(u);
    } catch (e) {}
  }
};
