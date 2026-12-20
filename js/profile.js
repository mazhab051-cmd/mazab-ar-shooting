// MAZAB AR SHOOTING - guest profile, settings and progression.
// Saved in this browser (localStorage). Rewards are applied once per match id, so a reload,
// a reconnect or a repeated "match ended" message can never give rewards twice or lose them.

import { XP, levelFromXp, WEAPONS, TAG_COLORS, cleanName } from './config.js';

// ?slot=name keeps a separate profile (lets two players share one test browser).
const SLOT = typeof location !== 'undefined' ? (new URLSearchParams(location.search).get('slot') || '').replace(/\W/g, '').slice(0, 12) : '';
const KEY = 'mazab-ar-profile-v1' + (SLOT ? '-' + SLOT : '');
const mem = {}; // fallback when storage is blocked (private mode)
const store = {
  get(k) { try { return localStorage.getItem(k); } catch { return mem[k] ?? null; } },
  set(k, v) { try { localStorage.setItem(k, v); return true; } catch { mem[k] = v; return false; } }
};
const rid = n => {
  const a = new Uint8Array(n);
  (globalThis.crypto || {}).getRandomValues?.(a) ?? a.forEach((_, i) => { a[i] = Math.random() * 256; });
  return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
};

const DEFAULTS = () => ({
  v: 1,
  id: 'p-' + rid(8),
  token: rid(16),
  name: 'Guest' + Math.floor(1000 + Math.random() * 9000),
  color: TAG_COLORS[Math.floor(Math.random() * TAG_COLORS.length)].id,
  xp: 0,
  stats: { matches: 0, wins: 0, losses: 0, kills: 0, deaths: 0, shots: 0, hits: 0, headshots: 0, bestWave: 0, drones: 0, practiceBest: 0 },
  claimed: [], // match ids already rewarded
  rewards: [], // reward history (latest first)
  settings: { quality: 'auto', music: 0.5, sfx: 0.8, haptics: true, safeFlash: false, sensitivity: 1, invertY: false, leftHand: false },
  loadout: 'pistol',
  created: Date.now()
});

export class Profile {
  constructor() {
    this.saved = true;
    let data = null;
    try { data = JSON.parse(store.get(KEY) || 'null'); } catch { data = null; }
    const d = DEFAULTS();
    if (!data || typeof data !== 'object') data = d;
    // merge so older saves gain new fields without losing anything
    this.d = { ...d, ...data, stats: { ...d.stats, ...(data.stats || {}) }, settings: { ...d.settings, ...(data.settings || {}) } };
    if (!Array.isArray(this.d.claimed)) this.d.claimed = [];
    if (!Array.isArray(this.d.rewards)) this.d.rewards = [];
    this.save();
  }
  save() { this.d.updated = Date.now(); this.saved = store.set(KEY, JSON.stringify(this.d)); return this.saved; }
  get id() { return this.d.id; }
  get token() { return this.d.token; }
  get name() { return this.d.name; }
  set name(n) { this.d.name = cleanName(n); this.save(); }
  get color() { return this.d.color; }
  set color(c) { if (TAG_COLORS.some(t => t.id === c)) { this.d.color = c; this.save(); } }
  get settings() { return this.d.settings; }
  setSetting(k, v) { this.d.settings[k] = v; this.save(); }
  get level() { return levelFromXp(this.d.xp); }
  unlocked(wid) { const w = WEAPONS.find(x => x.id === wid); return !!w && this.level >= w.unlock; }
  get weapons() { return WEAPONS.filter(w => this.unlocked(w.id)); }
  me() { return { id: this.d.id, token: this.d.token, name: this.d.name, color: this.d.color }; }

  // Apply a finished match once. kind: 'online' | 'survival' | 'practice'
  reward(matchId, kind, r) {
    if (!matchId || this.d.claimed.includes(matchId)) return null;
    const st = this.d.stats;
    const before = this.level;
    let xp = 0;
    const add = (k, n = 1) => { st[k] = (st[k] || 0) + n; };
    if (kind === 'online') {
      add('matches'); add('kills', r.kills); add('deaths', r.deaths); add('shots', r.shots); add('hits', r.hits); add('headshots', r.headshots || 0);
      if (r.won) add('wins'); else if (!r.draw) add('losses');
      xp = XP.match + r.kills * XP.kill + r.hits * XP.hit + (r.won ? XP.win : 0);
    } else if (kind === 'survival') {
      add('shots', r.shots); add('hits', r.hits); add('drones', r.drones);
      st.bestWave = Math.max(st.bestWave, r.wave);
      xp = r.wave * XP.wave + r.drones * XP.drone;
    } else {
      add('shots', r.shots); add('hits', r.hits);
      st.practiceBest = Math.max(st.practiceBest, r.score || 0);
      xp = Math.round((r.hits || 0) * 3);
    }
    this.d.xp += xp;
    const after = this.level;
    const unlocks = WEAPONS.filter(w => w.unlock > before && w.unlock <= after).map(w => w.name);
    const rec = { matchId, kind, xp, at: Date.now(), levelUp: after > before ? after : 0, unlocks };
    this.d.claimed.push(matchId);
    if (this.d.claimed.length > 500) this.d.claimed.splice(0, this.d.claimed.length - 500);
    this.d.rewards.unshift(rec);
    this.d.rewards.length = Math.min(this.d.rewards.length, 30);
    this.save();
    return rec;
  }

  // Backup code the player can copy and paste on another device.
  exportCode() { return btoa(unescape(encodeURIComponent(JSON.stringify(this.d)))); }
  importCode(code) {
    try {
      const d = JSON.parse(decodeURIComponent(escape(atob(String(code).trim()))));
      if (!d || typeof d.id !== 'string' || typeof d.xp !== 'number') return false;
      this.d = { ...DEFAULTS(), ...d };
      this.save();
      return true;
    } catch { return false; }
  }
}
