// MAZAB AR SHOOTING - sound effects and music, synthesised live with the Web Audio API.
// Every sound is generated in code, so the game ships no audio files and needs no licences.

export class Sound {
  constructor() { this.ctx = null; this.sfxVol = 0.8; this.musicVol = 0.5; this.musicOn = false; }

  unlock() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    const c = this.ctx = new AC();
    this.master = c.createGain(); this.master.connect(c.destination);
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    comp.connect(this.master);
    this.sfx = c.createGain(); this.sfx.gain.value = this.sfxVol; this.sfx.connect(comp);
    this.mus = c.createGain(); this.mus.gain.value = this.musicVol * 0.35; this.mus.connect(comp);
    const len = c.sampleRate;
    this.noise = c.createBuffer(1, len, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }
  setSfx(v) { this.sfxVol = v; if (this.sfx) this.sfx.gain.value = v; }
  setMusic(v) { this.musicVol = v; if (this.mus) this.mus.gain.value = v * 0.35; }

  tone({ type = 'sine', f0 = 440, f1 = f0, dur = 0.2, vol = 0.4, at = 0, attack = 0.004, dest }) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + at;
    const o = c.createOscillator(), g = c.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest || this.sfx); o.start(t); o.stop(t + dur + 0.05);
  }
  hiss({ dur = 0.2, vol = 0.3, f0 = 3000, f1 = 300, q = 0.8, at = 0, type = 'lowpass', dest }) {
    const c = this.ctx; if (!c) return;
    const t = c.currentTime + at;
    const s = c.createBufferSource(); s.buffer = this.noise; s.loop = true;
    const f = c.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t); f.frequency.exponentialRampToValueAtTime(Math.max(40, f1), t + dur);
    const g = c.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f); f.connect(g); g.connect(dest || this.sfx); s.start(t, Math.random()); s.stop(t + dur + 0.05);
  }

  play(name) {
    if (!this.ctx) return;
    const T = (o) => this.tone(o), H = (o) => this.hiss(o);
    switch (name) {
      case 'pistol': T({ type: 'square', f0: 1700, f1: 220, dur: 0.16, vol: 0.22 }); H({ dur: 0.08, vol: 0.2, f0: 6000, f1: 1500 }); break;
      case 'rifle': T({ type: 'sawtooth', f0: 1300, f1: 160, dur: 0.12, vol: 0.2 }); H({ dur: 0.07, vol: 0.22, f0: 5000, f1: 900 }); break;
      case 'rapid': T({ type: 'square', f0: 2200, f1: 600, dur: 0.07, vol: 0.14 }); break;
      case 'plasma': T({ type: 'sawtooth', f0: 220, f1: 900, dur: 0.25, vol: 0.25 }); T({ type: 'sine', f0: 90, f1: 40, dur: 0.3, vol: 0.4 }); H({ dur: 0.25, vol: 0.12, f0: 800, f1: 3000, type: 'bandpass', q: 3 }); break;
      case 'sniper': T({ type: 'sawtooth', f0: 3000, f1: 80, dur: 0.45, vol: 0.25 }); H({ dur: 0.35, vol: 0.3, f0: 9000, f1: 400 }); T({ type: 'sine', f0: 70, f1: 30, dur: 0.4, vol: 0.5 }); break;
      case 'cannon': T({ type: 'sine', f0: 120, f1: 30, dur: 0.6, vol: 0.7 }); H({ dur: 0.5, vol: 0.45, f0: 1500, f1: 80 }); T({ type: 'square', f0: 400, f1: 60, dur: 0.3, vol: 0.12 }); break;
      case 'reload': T({ type: 'square', f0: 900, dur: 0.04, vol: 0.12 }); T({ type: 'square', f0: 500, dur: 0.05, vol: 0.12, at: 0.12 }); T({ type: 'sine', f0: 300, f1: 1200, dur: 0.35, vol: 0.12, at: 0.2 }); break;
      case 'reloaded': T({ type: 'square', f0: 1400, dur: 0.05, vol: 0.14 }); break;
      case 'empty': T({ type: 'square', f0: 180, dur: 0.06, vol: 0.12 }); break;
      case 'hit': T({ type: 'triangle', f0: 1800, f1: 2400, dur: 0.08, vol: 0.25 }); break;
      case 'headshot': T({ type: 'triangle', f0: 2200, f1: 3200, dur: 0.1, vol: 0.3 }); T({ type: 'triangle', f0: 3300, dur: 0.12, vol: 0.2, at: 0.06 }); break;
      case 'impact': H({ dur: 0.15, vol: 0.25, f0: 2500, f1: 300 }); break;
      case 'hurt': T({ type: 'sawtooth', f0: 160, f1: 60, dur: 0.25, vol: 0.35 }); H({ dur: 0.2, vol: 0.2, f0: 900, f1: 100 }); break;
      case 'explosion': T({ type: 'sine', f0: 90, f1: 25, dur: 0.9, vol: 0.8 }); H({ dur: 0.9, vol: 0.6, f0: 2500, f1: 60 }); H({ dur: 0.3, vol: 0.3, f0: 8000, f1: 2000, at: 0.02 }); break;
      case 'kill': [0, 0.08, 0.16].forEach((at, i) => T({ type: 'square', f0: [660, 880, 1320][i], dur: 0.12, vol: 0.16, at })); break;
      case 'death': T({ type: 'sawtooth', f0: 400, f1: 40, dur: 1.0, vol: 0.3 }); break;
      case 'respawn': T({ type: 'sine', f0: 300, f1: 1200, dur: 0.5, vol: 0.25 }); break;
      case 'click': T({ type: 'sine', f0: 1200, f1: 900, dur: 0.05, vol: 0.12 }); break;
      case 'back': T({ type: 'sine', f0: 700, f1: 500, dur: 0.06, vol: 0.1 }); break;
      case 'count': T({ type: 'square', f0: 880, dur: 0.12, vol: 0.18 }); break;
      case 'start': [0, 0.1, 0.2, 0.3].forEach((at, i) => T({ type: 'sawtooth', f0: [440, 554, 659, 880][i], dur: 0.22, vol: 0.16, at })); break;
      case 'victory': [0, 0.15, 0.3, 0.5].forEach((at, i) => T({ type: 'square', f0: [523, 659, 784, 1047][i], dur: i === 3 ? 0.6 : 0.18, vol: 0.18, at })); break;
      case 'defeat': [0, 0.2, 0.4].forEach((at, i) => T({ type: 'triangle', f0: [392, 330, 262][i], dur: 0.35, vol: 0.22, at })); break;
      case 'wave': T({ type: 'sawtooth', f0: 200, f1: 600, dur: 0.6, vol: 0.2 }); T({ type: 'sawtooth', f0: 203, f1: 606, dur: 0.6, vol: 0.2 }); break;
      case 'pickup': T({ type: 'sine', f0: 600, f1: 1600, dur: 0.2, vol: 0.25 }); break;
      case 'droneshot': T({ type: 'square', f0: 600, f1: 300, dur: 0.15, vol: 0.1 }); break;
    }
  }

  // Simple original synthwave loop: bass, arpeggio and hats.
  startMusic() {
    if (!this.ctx || this.musicOn) return;
    this.musicOn = true;
    const c = this.ctx, bpm = 104, step = 60 / bpm / 4;
    const bass = [55, 55, 65.4, 49];
    const arp = [0, 7, 12, 15, 12, 7, 3, 7];
    let n = 0, next = c.currentTime + 0.1;
    const sched = () => {
      if (!this.musicOn) return;
      while (next < c.currentTime + 0.3) {
        const bar = Math.floor(n / 16) % 4, s = n % 16, root = bass[bar];
        if (s % 4 === 0) this.tone({ type: 'sawtooth', f0: root, dur: step * 3.5, vol: 0.32, at: next - c.currentTime, attack: 0.01, dest: this.mus });
        if (s % 2 === 0) this.tone({ type: 'square', f0: root * 4 * 2 ** (arp[(s / 2) % 8] / 12), dur: step * 1.6, vol: 0.06, at: next - c.currentTime, dest: this.mus });
        if (s % 4 === 2) this.hiss({ dur: 0.05, vol: 0.08, f0: 9000, f1: 7000, type: 'highpass', at: next - c.currentTime, dest: this.mus });
        if (s === 0 || s === 8) this.tone({ type: 'sine', f0: 110, f1: 40, dur: 0.18, vol: 0.4, at: next - c.currentTime, dest: this.mus });
        next += step; n++;
      }
      this.musT = setTimeout(sched, 100);
    };
    sched();
  }
  stopMusic() { this.musicOn = false; clearTimeout(this.musT); }
}
