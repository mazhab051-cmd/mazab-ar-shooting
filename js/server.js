// MAZAB AR SHOOTING - authoritative game host.
// One player's device (the room creator) runs this. Every other phone only *asks*
// ("I fired", "I reloaded"); this class decides damage, health, kills, scores and the winner.
// Pure logic, no DOM and no network, so it can be unit-tested in Node.

import { DEFAULT_SETTINGS, SETTING_LIMITS, NET, TAG_COLORS, TEAMS, weaponById, WEAPONS, cleanName, colorById } from './config.js';

const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const SPAWN_PROTECT_MS = 2000;
const COUNTDOWN_MS = 3000;

export class GameServer {
  constructor({ code, hostId, now = () => Date.now(), settings = {} } = {}) {
    this.code = code;
    this.hostId = hostId;
    this.now = now;
    this.settings = { ...DEFAULT_SETTINGS };
    this.applySettings(settings);
    this.players = new Map();
    this.phase = 'lobby';
    this.events = [];
    this.startedAt = 0;
    this.countdownEnd = 0;
    this.endsAt = 0;
    this.results = null;
    this.matchNo = 0;
    this.teamScores = { A: 0, B: 0 };
    this.rate = new Map(); // pid -> {sec, n}
  }

  // ---------- helpers ----------
  emit(type, data = {}) { this.events.push({ type, t: this.now(), ...data }); }
  takeEvents() { const e = this.events; this.events = []; return e; }
  get(pid) { return this.players.get(pid); }
  isHost(pid) { return pid === this.hostId; }
  list() { return [...this.players.values()]; }

  // Per-player message rate limit. Returns false when a player floods the host.
  allow(pid) {
    const sec = Math.floor(this.now() / 1000);
    const r = this.rate.get(pid) || { sec, n: 0 };
    if (r.sec !== sec) { r.sec = sec; r.n = 0; }
    r.n++;
    this.rate.set(pid, r);
    return r.n <= NET.maxMsgPerSec;
  }

  applySettings(s = {}) {
    const out = this.settings;
    if (s.mode === 'ffa' || s.mode === 'tdm') out.mode = s.mode;
    for (const k of ['timeLimit', 'scoreLimit', 'maxHealth', 'respawnMs']) {
      if (s[k] !== undefined && Number.isFinite(+s[k])) out[k] = Math.round(clamp(+s[k], ...SETTING_LIMITS[k]));
    }
    if (typeof s.friendlyFire === 'boolean') out.friendlyFire = s.friendlyFire;
    return out;
  }

  freeColor(want, pid) {
    const taken = new Set(this.list().filter(p => p.id !== pid).map(p => p.color));
    if (colorById(want) && !taken.has(want)) return want;
    const free = TAG_COLORS.find(c => !taken.has(c.id));
    return free ? free.id : (colorById(want) ? want : TAG_COLORS[0].id); // all 8 used: colours repeat
  }

  smallerTeam(exceptPid) {
    const n = { A: 0, B: 0 };
    for (const p of this.list()) if (p.id !== exceptPid && p.team) n[p.team]++;
    return n.A <= n.B ? 'A' : 'B';
  }

  freshAmmo() { return Object.fromEntries(WEAPONS.map(w => [w.id, w.mag])); }

  // ---------- room membership ----------
  join({ id, name, color, token } = {}) {
    if (typeof id !== 'string' || !/^[\w-]{6,64}$/.test(id)) return { ok: false, error: 'bad-id' };
    if (typeof token !== 'string' || token.length < 8 || token.length > 128) return { ok: false, error: 'bad-token' };
    const existing = this.players.get(id);
    if (existing) {
      // Same player coming back (reconnect, refreshed page, second tab): never a duplicate.
      if (existing.token !== token) return { ok: false, error: 'id-in-use' };
      existing.connected = true;
      existing.lastSeen = this.now();
      existing.name = cleanName(name ?? existing.name);
      this.emit('rejoin', { pid: id });
      return { ok: true, player: existing, rejoined: true };
    }
    const p = {
      id, token, name: cleanName(name), color: this.freeColor(color, id),
      team: this.settings.mode === 'tdm' ? this.smallerTeam(id) : null,
      ready: false, connected: true, lastSeen: this.now(), joinedAt: this.now(),
      health: this.settings.maxHealth, alive: true, respawnAt: 0, protectUntil: 0,
      kills: 0, deaths: 0, score: 0, shots: 0, hits: 0, headshots: 0, damage: 0,
      weapon: 'pistol', ammo: this.freshAmmo(), reloadUntil: {}, lastFire: {}, shotIds: [], shotSet: new Set()
    };
    if (this.phase === 'playing') p.protectUntil = this.now() + SPAWN_PROTECT_MS;
    this.players.set(id, p);
    this.emit('join', { pid: id, name: p.name });
    return { ok: true, player: p, rejoined: false };
  }

  leave(pid, reason = 'left') {
    const p = this.players.get(pid);
    if (!p) return false;
    this.players.delete(pid);
    this.rate.delete(pid);
    this.emit('leave', { pid, name: p.name, reason });
    if (this.phase === 'playing' && this.list().length < 2) this.end('not-enough-players');
    return true;
  }

  heartbeat(pid) {
    const p = this.players.get(pid);
    if (!p) return false;
    if (!p.connected) { p.connected = true; this.emit('rejoin', { pid }); }
    p.lastSeen = this.now();
    return true;
  }

  setReady(pid, ready) {
    const p = this.players.get(pid);
    if (!p || this.phase !== 'lobby') return false;
    p.ready = !!ready;
    return true;
  }

  setColor(pid, color) {
    const p = this.players.get(pid);
    if (!p || this.phase === 'playing' || !colorById(color)) return false;
    p.color = this.freeColor(color, pid);
    return p.color === color;
  }

  setTeam(byPid, pid, team) {
    const p = this.players.get(pid);
    if (!p || this.phase !== 'lobby' || this.settings.mode !== 'tdm') return false;
    if (byPid !== pid && !this.isHost(byPid)) return false;
    if (!TEAMS.some(t => t.id === team)) return false;
    p.team = team;
    return true;
  }

  updateSettings(byPid, s) {
    if (!this.isHost(byPid) || this.phase !== 'lobby') return false;
    const before = this.settings.mode;
    this.applySettings(s);
    if (this.settings.mode !== before) {
      for (const p of this.list()) p.team = null;
      if (this.settings.mode === 'tdm') for (const p of this.list()) p.team = this.smallerTeam(p.id);
    }
    for (const p of this.list()) p.health = this.settings.maxHealth;
    return true;
  }

  start(byPid) {
    if (!this.isHost(byPid)) return { ok: false, error: 'not-host' };
    if (this.phase !== 'lobby') return { ok: false, error: 'not-lobby' };
    const active = this.list().filter(p => p.connected);
    if (active.length < 2) return { ok: false, error: 'need-2-players' };
    if (this.settings.mode === 'tdm') {
      const n = { A: 0, B: 0 };
      for (const p of active) { if (!p.team) p.team = this.smallerTeam(p.id); n[p.team]++; }
      if (!n.A || !n.B) return { ok: false, error: 'need-both-teams' };
    }
    this.matchNo++;
    this.matchId = `${this.code}-${this.matchNo}-${this.now()}`;
    this.teamScores = { A: 0, B: 0 };
    this.results = null;
    for (const p of this.list()) {
      Object.assign(p, { health: this.settings.maxHealth, alive: true, respawnAt: 0, kills: 0, deaths: 0, score: 0, shots: 0, hits: 0, headshots: 0, damage: 0, ammo: this.freshAmmo(), reloadUntil: {}, lastFire: {}, shotIds: [], shotSet: new Set() });
    }
    this.phase = 'countdown';
    this.countdownEnd = this.now() + COUNTDOWN_MS;
    this.emit('countdown', { endsAt: this.countdownEnd, matchId: this.matchId });
    return { ok: true };
  }

  // ---------- combat ----------
  reload(pid, weapon) {
    const p = this.players.get(pid);
    const w = weaponById(weapon);
    if (!p || !p.alive || this.phase !== 'playing' || w.id !== weapon) return false;
    if (p.reloadUntil[w.id] && this.now() < p.reloadUntil[w.id]) return false;
    if (p.ammo[w.id] >= w.mag) return false;
    p.reloadUntil[w.id] = this.now() + w.reloadMs;
    return true;
  }

  finishReloads(p) {
    for (const [wid, until] of Object.entries(p.reloadUntil)) {
      if (until && this.now() >= until) { p.ammo[wid] = weaponById(wid).mag; p.reloadUntil[wid] = 0; }
    }
  }

  // Which player did this shot hit? The shooter's phone reports what its camera saw:
  // a person at the crosshair and (if visible) the colour of their top.
  resolveTarget(shooter, hit) {
    let cands = this.list().filter(p => p.id !== shooter.id && p.alive && p.connected);
    if (this.settings.mode === 'tdm' && !this.settings.friendlyFire) cands = cands.filter(p => p.team !== shooter.team);
    if (!cands.length) return { target: null, why: 'no-targets' };
    if (hit.color) {
      const byColor = cands.filter(p => p.color === hit.color);
      if (byColor.length === 1) return { target: byColor[0], why: 'color' };
      if (byColor.length > 1) return { target: byColor[0], why: 'color-shared' };
      // The colour belongs to someone who can't be hit right now (down, team-mate, offline): a miss,
      // never a hit on somebody else. Only an unknown colour (camera misread) may fall through.
      if (this.list().some(p => p.color === hit.color)) return { target: null, why: 'color-not-in-play' };
    }
    if (cands.length === 1) return { target: cands[0], why: 'only-opponent' };
    return { target: null, why: hit.color ? 'color-not-in-play' : 'unidentified' };
  }

  fire(pid, msg = {}) {
    const p = this.players.get(pid);
    if (!p) return { ok: false, error: 'no-player' };
    if (this.phase !== 'playing') return { ok: false, error: 'not-playing' };
    if (!p.alive) return { ok: false, error: 'dead' };
    const { shotId, weapon, hit } = msg;
    if (typeof shotId !== 'string' || !/^[\w-]{1,40}$/.test(shotId)) return { ok: false, error: 'bad-shot' };
    if (p.shotSet.has(shotId)) return { ok: false, error: 'duplicate' };
    const w = weaponById(weapon);
    if (w.id !== weapon) return { ok: false, error: 'bad-weapon' };
    const now = this.now();
    this.finishReloads(p);
    if (p.reloadUntil[w.id] && now < p.reloadUntil[w.id]) return { ok: false, error: 'reloading' };
    // Allow 15% network jitter on fire rate.
    if (p.lastFire[w.id] && now - p.lastFire[w.id] < w.fireMs * 0.85) return { ok: false, error: 'too-fast' };
    if (p.ammo[w.id] <= 0) return { ok: false, error: 'empty' };

    p.shotSet.add(shotId); p.shotIds.push(shotId);
    if (p.shotIds.length > 300) p.shotSet.delete(p.shotIds.shift());
    p.lastFire[w.id] = now;
    p.ammo[w.id]--;
    p.weapon = w.id;
    p.shots++;

    if (!hit || typeof hit !== 'object') return { ok: true, result: 'miss' };
    const zone = hit.zone === 'head' ? 'head' : 'body';
    const color = colorById(hit.color) ? hit.color : null;
    const { target, why } = this.resolveTarget(p, { color });
    if (!target) { this.emit('miss', { pid, why }); return { ok: true, result: 'miss', why }; }
    if (now < target.protectUntil) return { ok: true, result: 'protected', target: target.id };

    const dmg = Math.round(w.damage * (zone === 'head' ? w.head : 1));
    target.health = Math.max(0, target.health - dmg);
    p.hits++; p.damage += dmg; if (zone === 'head') p.headshots++;
    this.emit('hit', { pid, target: target.id, dmg, zone, health: target.health, weapon: w.id, why });
    if (target.health <= 0) this.kill(p, target, w.id);
    return { ok: true, result: target.alive ? 'hit' : 'kill', target: target.id, dmg, why };
  }

  kill(killer, victim, weapon) {
    victim.alive = false;
    victim.deaths++;
    victim.respawnAt = this.now() + this.settings.respawnMs;
    killer.kills++;
    killer.score++;
    if (this.settings.mode === 'tdm' && killer.team && killer.team !== victim.team) this.teamScores[killer.team]++;
    this.emit('kill', { pid: killer.id, target: victim.id, weapon, respawnAt: victim.respawnAt });
    const lim = this.settings.scoreLimit;
    if (this.settings.mode === 'tdm' ? (this.teamScores.A >= lim || this.teamScores.B >= lim) : killer.score >= lim) this.end('score-limit');
  }

  // ---------- time ----------
  tick() {
    const now = this.now();
    if (this.phase === 'countdown' && now >= this.countdownEnd) {
      this.phase = 'playing';
      this.startedAt = now;
      this.endsAt = now + this.settings.timeLimit * 1000;
      for (const p of this.list()) p.protectUntil = now + SPAWN_PROTECT_MS;
      this.emit('start', { endsAt: this.endsAt });
    }
    for (const p of this.list()) {
      if (p.id !== this.hostId) {
        if (p.connected && now - p.lastSeen > NET.timeoutMs) { p.connected = false; this.emit('disconnect', { pid: p.id }); }
        if (!p.connected && now - p.lastSeen > NET.dropAfterMs) { this.leave(p.id, 'timeout'); continue; }
      }
      if (this.phase === 'playing') {
        this.finishReloads(p);
        if (!p.alive && now >= p.respawnAt) {
          p.alive = true; p.health = this.settings.maxHealth; p.protectUntil = now + SPAWN_PROTECT_MS;
          this.emit('respawn', { pid: p.id });
        }
      }
    }
    if (this.phase === 'playing' && now >= this.endsAt) this.end('time');
  }

  end(reason) {
    if (this.phase === 'ended') return this.results;
    const now = this.now();
    this.phase = 'ended';
    const rank = this.list().map(p => ({
      id: p.id, name: p.name, color: p.color, team: p.team, kills: p.kills, deaths: p.deaths, score: p.score,
      shots: p.shots, hits: p.hits, headshots: p.headshots, damage: p.damage,
      accuracy: p.shots ? Math.round((p.hits / p.shots) * 100) : 0
    })).sort((a, b) => b.score - a.score || b.kills - a.kills || a.deaths - b.deaths || b.accuracy - a.accuracy);
    let winner = null, winTeam = null;
    if (this.settings.mode === 'tdm') {
      const { A, B } = this.teamScores;
      winTeam = A === B ? null : (A > B ? 'A' : 'B');
    } else if (rank.length && (rank.length < 2 || rank[0].score > rank[1].score)) winner = rank[0].id;
    this.results = {
      matchId: this.matchId, mode: this.settings.mode, reason, rank, winner, winTeam,
      teamScores: { ...this.teamScores }, duration: Math.round((now - (this.startedAt || now)) / 1000)
    };
    this.emit('end', { results: this.results });
    return this.results;
  }

  backToLobby(byPid) {
    if (!this.isHost(byPid) || this.phase !== 'ended') return false;
    this.phase = 'lobby';
    for (const p of this.list()) { p.ready = false; p.health = this.settings.maxHealth; p.alive = true; }
    this.emit('lobby');
    return true;
  }

  // ---------- what every phone is told ----------
  snapshot() {
    const now = this.now();
    return {
      code: this.code, hostId: this.hostId, phase: this.phase, settings: { ...this.settings },
      teamScores: { ...this.teamScores }, matchId: this.matchId || null,
      timeLeft: this.phase === 'playing' ? Math.max(0, Math.ceil((this.endsAt - now) / 1000)) : null,
      countdown: this.phase === 'countdown' ? Math.max(0, Math.ceil((this.countdownEnd - now) / 1000)) : null,
      results: this.results,
      players: this.list().map(p => ({
        id: p.id, name: p.name, color: p.color, team: p.team, ready: p.ready, connected: p.connected,
        health: p.health, alive: p.alive, respawnIn: p.alive ? 0 : Math.max(0, Math.ceil((p.respawnAt - now) / 1000)),
        protected: now < p.protectUntil, kills: p.kills, deaths: p.deaths, score: p.score, weapon: p.weapon,
        shots: p.shots, hits: p.hits
      }))
    };
  }

  // Private ammo state for one player (sent only to them).
  ammoFor(pid) {
    const p = this.players.get(pid);
    if (!p) return null;
    this.finishReloads(p);
    const now = this.now();
    return { ammo: { ...p.ammo }, reloading: Object.fromEntries(Object.entries(p.reloadUntil).filter(([, u]) => u > now).map(([k, u]) => [k, u - now])) };
  }
}
