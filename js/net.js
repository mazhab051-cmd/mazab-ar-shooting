// MAZAB AR SHOOTING - multiplayer networking.
//
// Free, serverless design: the room creator's phone is the game host. Phones connect to it
// directly over WebRTC (peer-to-peer). The free public PeerJS service is only used to introduce
// the phones to each other. For testing in one browser, a BroadcastChannel transport is included
// (add ?net=local to the address).

import { GameServer } from './server.js';
import { NET, makeRoomCode, isRoomCode } from './config.js';

const PROTO = 1;
class Emitter {
  constructor() { this.h = {}; }
  on(e, f) { (this.h[e] ||= []).push(f); return this; }
  off(e, f) { this.h[e] = (this.h[e] || []).filter(x => x !== f); }
  emit(e, ...a) {
    if (e === 'state') this.lastState = a[0]; // so a screen attached later still gets the latest state
    for (const f of this.h[e] || []) { try { f(...a); } catch (err) { console.error(err); } }
  }
}

// ---------------- transports ----------------
// A transport gives: listen(code) -> host endpoint, connect(code) -> connection.
// Both endpoints speak in "connections" with send(obj), close(), and events open/data/close.

class PeerTransport {
  constructor() { this.name = 'peer'; }
  available() { return typeof window !== 'undefined' && !!window.Peer && typeof RTCPeerConnection !== 'undefined'; }
  peerOptions() {
    const o = { debug: 0 };
    // Optional TURN relay for strict mobile networks (see docs/HOSTING.md).
    const ice = window.MAZAB_ICE_SERVERS;
    if (Array.isArray(ice) && ice.length) o.config = { iceServers: ice };
    return o;
  }
  listen(code) {
    return new Promise((resolve, reject) => {
      const peer = new window.Peer(NET.peerPrefix + code, this.peerOptions());
      const ep = new Emitter();
      let opened = false;
      peer.on('open', () => { opened = true; resolve(ep); });
      peer.on('connection', conn => {
        const c = wrapPeerConn(conn);
        conn.on('open', () => ep.emit('connection', c));
      });
      peer.on('disconnected', () => { ep.emit('broker', 'lost'); setTimeout(() => { if (!peer.destroyed) peer.reconnect(); }, 1500); });
      peer.on('error', err => {
        if (!opened) reject(err.type === 'unavailable-id' ? new Error('code-taken') : new Error(err.type || 'peer-error'));
        else ep.emit('broker', err.type);
      });
      ep.close = () => peer.destroy();
    });
  }
  connect(code) {
    return new Promise((resolve, reject) => {
      const peer = new window.Peer(this.peerOptions());
      let done = false;
      const fail = e => { if (!done) { done = true; peer.destroy(); reject(e); } };
      const t = setTimeout(() => fail(new Error('timeout')), 15000);
      peer.on('open', () => {
        const conn = peer.connect(NET.peerPrefix + code, { reliable: true, serialization: 'json' });
        conn.on('open', () => { done = true; clearTimeout(t); const c = wrapPeerConn(conn); c.close = () => { conn.close(); peer.destroy(); }; resolve(c); });
        conn.on('error', () => fail(new Error('connect-failed')));
      });
      peer.on('error', err => fail(new Error(err.type === 'peer-unavailable' ? 'room-not-found' : (err.type || 'peer-error'))));
    });
  }
}
function wrapPeerConn(conn) {
  const c = new Emitter();
  c.send = obj => { try { if (conn.open) conn.send(obj); } catch { /* closed */ } };
  c.close = () => conn.close();
  conn.on('data', d => c.emit('data', d));
  conn.on('close', () => c.emit('close'));
  conn.on('error', () => c.emit('close'));
  return c;
}

// Same-browser transport (tabs talk through BroadcastChannel). Used for tests and demos.
class LocalTransport {
  constructor() { this.name = 'local'; this.drop = 0; }
  available() { return typeof BroadcastChannel !== 'undefined'; }
  listen(code) {
    const bc = new BroadcastChannel('mazab-' + code);
    const ep = new Emitter();
    const conns = new Map();
    const me = 'host';
    return new Promise((resolve, reject) => {
      // Refuse if another tab already hosts this code.
      let taken = false;
      const probe = e => { if (e.data?.t === 'host-here') taken = true; };
      bc.addEventListener('message', probe);
      bc.postMessage({ t: 'who-hosts' });
      setTimeout(() => {
        bc.removeEventListener('message', probe);
        if (taken) { bc.close(); return reject(new Error('code-taken')); }
        bc.onmessage = e => {
          const m = e.data;
          if (m.t === 'who-hosts') bc.postMessage({ t: 'host-here' });
          else if (m.t === 'open' && m.to === me) {
            const c = new Emitter();
            c.send = d => { if (Math.random() >= this.drop) bc.postMessage({ t: 'msg', to: m.from, from: me, d }); };
            c.close = () => { bc.postMessage({ t: 'bye', to: m.from, from: me }); conns.delete(m.from); c.emit('close'); };
            conns.set(m.from, c);
            bc.postMessage({ t: 'opened', to: m.from, from: me });
            ep.emit('connection', c);
          } else if (m.t === 'msg' && m.to === me) { if (Math.random() >= this.drop) conns.get(m.from)?.emit('data', m.d); }
          else if (m.t === 'bye' && m.to === me) { const c = conns.get(m.from); conns.delete(m.from); c?.emit('close'); }
        };
        ep.close = () => { for (const [id] of conns) bc.postMessage({ t: 'bye', to: id, from: me }); bc.close(); };
        resolve(ep);
      }, 150);
    });
  }
  connect(code) {
    const bc = new BroadcastChannel('mazab-' + code);
    const me = 'c' + Math.random().toString(36).slice(2, 10);
    return new Promise((resolve, reject) => {
      const c = new Emitter();
      const t = setTimeout(() => { bc.close(); reject(new Error('room-not-found')); }, 2000);
      bc.onmessage = e => {
        const m = e.data;
        if (m.to !== me) return;
        if (m.t === 'opened') { clearTimeout(t); resolve(c); }
        else if (m.t === 'msg') { if (Math.random() >= this.drop) c.emit('data', m.d); }
        else if (m.t === 'bye') { c.emit('close'); bc.close(); }
      };
      c.send = d => { if (Math.random() >= this.drop) bc.postMessage({ t: 'msg', to: 'host', from: me, d }); };
      c.close = () => { bc.postMessage({ t: 'bye', to: 'host', from: me }); bc.close(); };
      bc.postMessage({ t: 'open', to: 'host', from: me });
    });
  }
}

export function pickTransport() {
  const q = new URLSearchParams(location.search).get('net');
  const local = new LocalTransport();
  if (q === 'local') return local;
  const peer = new PeerTransport();
  return peer.available() ? peer : local;
}

// ---------------- rooms ----------------
// Both HostRoom and ClientRoom expose the same API to the game:
//   events: 'state'(snapshot) 'event'(ev) 'ammo'(a) 'status'({state, rtt}) 'closed'(reason) 'error'(msg)
//   methods: ready(v) setColor(c) setTeam(pid, team) settings(s) start() fire(shot) reload(w) toLobby() leave()

export class HostRoom extends Emitter {
  static async create(transport, me, settings) {
    for (let i = 0; i < 5; i++) {
      const code = makeRoomCode();
      try {
        const ep = await transport.listen(code);
        return new HostRoom(transport, ep, code, me, settings);
      } catch (e) { if (e.message !== 'code-taken') throw e; }
    }
    throw new Error('could-not-create-room');
  }
  constructor(transport, ep, code, me, settings) {
    super();
    this.isHost = true;
    this.transport = transport;
    this.code = code;
    this.me = me;
    this.ep = ep;
    this.server = new GameServer({ code, hostId: me.id, settings });
    this.server.join({ id: me.id, name: me.name, color: me.color, token: me.token });
    this.conns = new Map(); // conn -> {pid, strikes}
    this.byPid = new Map(); // pid -> conn
    this.lastSnap = 0;
    ep.on('connection', c => this.accept(c));
    ep.on('broker', s => this.emit('status', { state: s === 'lost' ? 'broker-lost' : 'ok', rtt: 0 }));
    this.loop = setInterval(() => this.step(), 50);
    queueMicrotask(() => { this.emit('status', { state: 'ok', rtt: 0 }); this.emit('state', this.server.snapshot()); });
  }
  get pid() { return this.me.id; }

  accept(c) {
    const info = { pid: null, strikes: 0 };
    this.conns.set(c, info);
    const kill = setTimeout(() => { if (!info.pid) c.close(); }, 8000);
    c.on('data', m => this.onMsg(c, info, m, kill));
    c.on('close', () => {
      this.conns.delete(c);
      if (info.pid && this.byPid.get(info.pid) === c) this.byPid.delete(info.pid);
      // Player stays in the room as "disconnected" until they come back or time out.
    });
  }

  onMsg(c, info, m, kill) {
    if (!m || typeof m !== 'object' || typeof m.type !== 'string') return;
    const s = this.server;
    if (!info.pid) {
      if (m.type !== 'hello') return;
      if (m.proto !== PROTO) { c.send({ type: 'reject', error: 'version' }); return; }
      const r = s.join({ id: m.id, name: m.name, color: m.color, token: m.token });
      if (!r.ok) { c.send({ type: 'reject', error: r.error }); setTimeout(() => c.close(), 300); return; }
      clearTimeout(kill);
      info.pid = m.id;
      const old = this.byPid.get(m.id);
      if (old && old !== c) { old.send({ type: 'closed', reason: 'replaced' }); this.conns.delete(old); setTimeout(() => old.close(), 200); }
      this.byPid.set(m.id, c);
      c.send({ type: 'welcome', pid: m.id, snap: s.snapshot(), ammo: s.ammoFor(m.id) });
      this.broadcastState();
      return;
    }
    const pid = info.pid;
    if (!s.allow(pid)) { if (++info.strikes > 200) { c.send({ type: 'closed', reason: 'flood' }); c.close(); } return; }
    s.heartbeat(pid);
    this.handle(pid, m, c);
  }

  // Shared by remote players (via network) and the host's own player (direct call).
  handle(pid, m, c) {
    const s = this.server;
    let res = null;
    switch (m.type) {
      case 'hb': c?.send({ type: 'pong', t: m.t }); return;
      case 'ready': s.setReady(pid, m.v); break;
      case 'color': s.setColor(pid, m.c); break;
      case 'team': s.setTeam(pid, m.pid, m.team); break;
      case 'settings': s.updateSettings(pid, m.s || {}); break;
      case 'start': res = s.start(pid); if (!res.ok) this.sendTo(pid, { type: 'error', error: res.error }); break;
      case 'fire': res = s.fire(pid, m); this.sendTo(pid, { type: 'fired', shotId: m.shotId, res: { ok: res.ok, error: res.error, result: res.result, target: res.target, dmg: res.dmg, why: res.why } }); this.sendAmmo(pid); break;
      case 'reload': s.reload(pid, m.weapon); this.sendAmmo(pid); break;
      case 'lobby': s.backToLobby(pid); break;
      case 'leave': s.leave(pid, 'left'); this.byPid.get(pid)?.close(); break;
      default: return;
    }
    // Events (hit, kill…) are batched every 50 ms by step(); the full state at most 5 times a
    // second. 15 players firing never makes the host send one packet per shot to everyone.
    this.dirty = true;
    if (pid === this.me.id) this.flush(); // host's own actions show instantly on the host screen
  }

  sendTo(pid, msg) {
    if (pid === this.me.id) { this.deliverLocal(msg); return; }
    this.byPid.get(pid)?.send(msg);
  }
  deliverLocal(msg) {
    if (msg.type === 'fired') this.emit('fired', msg);
    else if (msg.type === 'ammo') this.emit('ammo', msg.a);
    else if (msg.type === 'error') this.emit('error', msg.error);
  }
  sendAmmo(pid) { this.sendTo(pid, { type: 'ammo', a: this.server.ammoFor(pid) }); }

  broadcast(msg) { for (const [c, i] of this.conns) if (i.pid) c.send(msg); }
  // Sends the room state. Periodic sends are skipped when nothing changed (saves the host's
  // upload bandwidth with many players); any change, and at least one send a second, goes out.
  broadcastState(periodic = false) {
    const snap = this.server.snapshot();
    const json = JSON.stringify(snap);
    if (periodic && json === this.lastJson && Date.now() - this.lastSnap < 1000) return;
    this.lastJson = json;
    this.lastSnap = Date.now();
    this.broadcast({ type: 'state', snap });
    this.emit('state', snap);
  }
  flush() {
    const ev = this.server.takeEvents();
    if (!ev.length) return;
    this.broadcast({ type: 'ev', ev });
    for (const e of ev) this.emit('event', e);
    // Ammo refills after reload/respawn
    for (const e of ev) if (e.type === 'respawn') this.sendAmmo(e.pid);
  }
  step() {
    this.server.tick();
    this.flush();
    const since = Date.now() - this.lastSnap;
    if (this.dirty && since >= NET.snapshotMs) { this.dirty = false; this.broadcastState(); }
    else if (since >= NET.snapshotMs) this.broadcastState(true);
    if (!this._ammoT || Date.now() - this._ammoT > 500) { this._ammoT = Date.now(); for (const p of this.server.list()) this.sendAmmo(p.id); }
  }

  // ---- API for the host's own player ----
  ready(v) { this.handle(this.pid, { type: 'ready', v }); }
  setColor(c) { this.handle(this.pid, { type: 'color', c }); }
  setTeam(pid, team) { this.handle(this.pid, { type: 'team', pid, team }); }
  settings(s) { this.handle(this.pid, { type: 'settings', s }); }
  start() { this.handle(this.pid, { type: 'start' }); }
  fire(shot) { this.handle(this.pid, { type: 'fire', ...shot }); }
  reload(weapon) { this.handle(this.pid, { type: 'reload', weapon }); }
  toLobby() { this.handle(this.pid, { type: 'lobby' }); }
  leave() {
    clearInterval(this.loop);
    this.broadcast({ type: 'closed', reason: 'host-left' });
    setTimeout(() => { try { this.ep.close(); } catch { /* */ } }, 300);
    this.emit('closed', 'left');
  }
}

export class ClientRoom extends Emitter {
  static async join(transport, code, me) {
    code = String(code || '').toUpperCase().trim();
    if (!isRoomCode(code)) throw new Error('bad-code');
    const room = new ClientRoom(transport, code, me);
    await room.connect(true);
    return room;
  }
  constructor(transport, code, me) {
    super();
    this.isHost = false;
    this.transport = transport;
    this.code = code;
    this.me = me;
    this.conn = null;
    this.lastHeard = 0;
    this.rtt = 0;
    this.closed = false;
    this.state = 'connecting';
    this.pending = new Map(); // shotId -> msg, resent after a reconnect
  }
  get pid() { return this.me.id; }

  connect(first) {
    return new Promise((resolve, reject) => {
      let settled = false, conn0 = null;
      const fail = e => { if (!settled) { settled = true; try { conn0?.close(); } catch { /* */ } reject(e); } };
      this.transport.connect(this.code).then(conn => {
        conn0 = conn;
        this.conn = conn;
        conn.on('data', m => {
          this.lastHeard = Date.now();
          if (m.type === 'welcome') {
            settled = true;
            this.setState('ok');
            this.emit('state', m.snap);
            if (m.ammo) this.emit('ammo', m.ammo);
            for (const msg of this.pending.values()) conn.send(msg); // unacknowledged shots survive a reconnect
            resolve(this);
          } else if (m.type === 'reject') fail(new Error(m.error));
          else this.onMsg(m);
        });
        conn.on('close', () => { if (this.conn === conn) this.lost(); });
        conn.send({ type: 'hello', proto: PROTO, id: this.me.id, name: this.me.name, color: this.me.color, token: this.me.token });
        setTimeout(() => fail(new Error('no-welcome')), 8000);
      }, fail);
      if (first) this.startTimers();
    });
  }

  startTimers() {
    clearInterval(this.hb);
    this.hb = setInterval(() => {
      if (this.closed) return clearInterval(this.hb);
      if (this.state === 'ok') {
        this.conn?.send({ type: 'hb', t: Date.now() });
        if (Date.now() - this.lastHeard > NET.timeoutMs) this.lost();
      }
    }, NET.heartbeatMs);
  }

  setState(s) { this.state = s; this.emit('status', { state: s, rtt: this.rtt }); }

  async lost() {
    if (this.closed || this.state === 'reconnecting') return;
    this.setState('reconnecting');
    try { this.conn?.close(); } catch { /* */ }
    const until = Date.now() + 30000;
    while (!this.closed && Date.now() < until) {
      try { await this.connect(false); return; } catch (e) {
        if (['id-in-use', 'version'].includes(e.message)) break;
        await new Promise(r => setTimeout(r, 2000));
      }
    }
    if (!this.closed) { this.closed = true; clearInterval(this.hb); this.setState('lost'); this.emit('closed', 'connection-lost'); }
  }

  onMsg(m) {
    switch (m.type) {
      case 'state': this.emit('state', m.snap); break;
      case 'ev': for (const e of m.ev || []) this.emit('event', e); break;
      case 'ammo': this.emit('ammo', m.a); break;
      case 'fired': this.pending.delete(m.shotId); this.emit('fired', m); break;
      case 'pong': this.rtt = Date.now() - m.t; this.emit('status', { state: 'ok', rtt: this.rtt }); break;
      case 'error': this.emit('error', m.error); break;
      case 'closed': this.closed = true; clearInterval(this.hb); this.emit('closed', m.reason); break;
    }
  }
  send(m) { if (this.state === 'ok') this.conn?.send(m); }
  ready(v) { this.send({ type: 'ready', v }); }
  setColor(c) { this.send({ type: 'color', c }); }
  setTeam(pid, team) { this.send({ type: 'team', pid, team }); }
  settings(s) { this.send({ type: 'settings', s }); }
  start() { this.send({ type: 'start' }); }
  fire(shot) {
    const msg = { type: 'fire', ...shot };
    this.pending.set(shot.shotId, msg);
    if (this.pending.size > 50) this.pending.delete(this.pending.keys().next().value);
    this.send(msg);
  }
  reload(weapon) { this.send({ type: 'reload', weapon }); }
  toLobby() { this.send({ type: 'lobby' }); }
  leave() { this.closed = true; clearInterval(this.hb); this.conn?.send({ type: 'leave' }); setTimeout(() => { try { this.conn?.close(); } catch { /* */ } }, 200); this.emit('closed', 'left'); }
}
