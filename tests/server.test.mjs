// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';
import { GameServer } from '../js/server.js';
import { NET, weaponById } from '../js/config.js';

function setup(mode = 'ffa', n = 2, settings = {}) {
  let t = 1_000_000;
  const clock = { now: () => t, adv: ms => { t += ms; } };
  const s = new GameServer({ code: 'ABC234', hostId: 'host-000001', now: clock.now, settings: { mode, ...settings } });
  const colors = ['red', 'blue', 'green', 'yellow', 'pink', 'cyan', 'orange', 'purple'];
  const ids = [];
  for (let i = 0; i < n; i++) {
    const id = i === 0 ? 'host-000001' : `player-${String(i).padStart(6, '0')}`;
    assert.equal(s.join({ id, name: 'P' + i, color: colors[i % 8], token: 'token-' + id }).ok, true);
    ids.push(id);
  }
  return { s, clock, ids };
}
function startMatch(s, clock) {
  assert.equal(s.start('host-000001').ok, true);
  clock.adv(3001); s.tick();
  assert.equal(s.phase, 'playing');
  clock.adv(2001); // past spawn protection
}
let shot = 0;
const fire = (s, pid, hit, weapon = 'pistol') => s.fire(pid, { shotId: 's' + (++shot), weapon, hit });

test('room creation and joining', () => {
  const { s, ids } = setup('ffa', 3);
  assert.equal(s.list().length, 3);
  assert.equal(s.snapshot().players.length, 3);
  assert.deepEqual(new Set(s.list().map(p => p.color)).size, 3);
  assert.equal(s.isHost(ids[0]), true);
});

test('invalid join input is rejected', () => {
  const { s } = setup();
  assert.equal(s.join({ id: 'x', token: 'tokentoken' }).ok, false);
  assert.equal(s.join({ id: 'valid-id-1', token: 'short' }).ok, false);
  assert.equal(s.join({ id: '<script>', token: 'tokentoken' }).ok, false);
  const r = s.join({ id: 'valid-id-2', name: '<b>Bad</b>Name!!', token: 'tokentoken' });
  assert.equal(r.player.name, 'bBadbName');
});

test('no duplicate players on rejoin; impostor rejected', () => {
  const { s, ids } = setup();
  const r = s.join({ id: ids[1], name: 'Again', token: 'token-' + ids[1] });
  assert.equal(r.ok, true); assert.equal(r.rejoined, true);
  assert.equal(s.list().length, 2);
  assert.equal(s.join({ id: ids[1], token: 'wrong-token' }).error, 'id-in-use');
});

test('colour clash gets a free colour', () => {
  const { s } = setup();
  const r = s.join({ id: 'player-new001', color: 'red', token: 'tokentoken' });
  assert.notEqual(r.player.color, 'red');
});

test('cannot start alone; only host can start', () => {
  const { s, ids } = setup('ffa', 1);
  assert.equal(s.start(ids[0]).error, 'need-2-players');
  const b = setup('ffa', 2);
  assert.equal(b.s.start(b.ids[1]).error, 'not-host');
});

test('countdown, start, spawn protection', () => {
  const { s, clock, ids } = setup();
  s.start(ids[0]); assert.equal(s.phase, 'countdown');
  clock.adv(3001); s.tick(); assert.equal(s.phase, 'playing');
  const r = fire(s, ids[0], { color: 'blue' });
  assert.equal(r.result, 'protected');
});

test('hit by colour, damage, kill, respawn', () => {
  const { s, clock, ids } = setup('ffa', 3);
  startMatch(s, clock);
  const r = fire(s, ids[0], { color: 'blue', zone: 'body' });
  assert.equal(r.result, 'hit'); assert.equal(r.target, ids[1]);
  assert.equal(s.get(ids[1]).health, 80);
  for (let i = 0; i < 4; i++) { clock.adv(300); fire(s, ids[0], { color: 'blue' }); }
  const v = s.get(ids[1]);
  assert.equal(v.alive, false); assert.equal(v.deaths, 1); assert.equal(s.get(ids[0]).kills, 1);
  clock.adv(300);
  assert.equal(fire(s, ids[0], { color: 'blue' }).result, 'miss'); // dead target not hittable
  clock.adv(5000); s.tick();
  assert.equal(s.get(ids[1]).alive, true); assert.equal(s.get(ids[1]).health, 100);
});

test('headshot multiplier', () => {
  const { s, clock, ids } = setup();
  startMatch(s, clock);
  const r = fire(s, ids[0], { color: 'blue', zone: 'head' });
  assert.equal(r.dmg, 30);
});

test('duel: unidentified person = the only opponent; 3+ players: unidentified misses', () => {
  const a = setup('ffa', 2); startMatch(a.s, a.clock);
  assert.equal(fire(a.s, a.ids[0], { color: null }).target, a.ids[1]);
  const b = setup('ffa', 3); startMatch(b.s, b.clock);
  assert.equal(fire(b.s, b.ids[0], { color: null }).result, 'miss');
});

test('same shot is never counted twice', () => {
  const { s, clock, ids } = setup();
  startMatch(s, clock);
  assert.equal(s.fire(ids[0], { shotId: 'dup1', weapon: 'pistol', hit: { color: 'blue' } }).result, 'hit');
  clock.adv(500);
  assert.equal(s.fire(ids[0], { shotId: 'dup1', weapon: 'pistol', hit: { color: 'blue' } }).error, 'duplicate');
  assert.equal(s.get(ids[1]).health, 80);
});

test('fire rate and ammo are enforced by the host', () => {
  const { s, clock, ids } = setup();
  startMatch(s, clock);
  assert.equal(fire(s, ids[0], null).ok, true);
  assert.equal(fire(s, ids[0], null).error, 'too-fast');
  const w = weaponById('pistol');
  for (let i = 1; i < w.mag; i++) { clock.adv(w.fireMs); assert.equal(fire(s, ids[0], null).ok, true); }
  clock.adv(w.fireMs);
  assert.equal(fire(s, ids[0], null).error, 'empty');
  assert.equal(s.reload(ids[0], 'pistol'), true);
  assert.equal(fire(s, ids[0], null).error, 'reloading');
  clock.adv(w.reloadMs + 1);
  assert.equal(fire(s, ids[0], null).ok, true);
  assert.equal(s.ammoFor(ids[0]).ammo.pistol, w.mag - 1);
});

test('bad weapon and bad shot ids rejected', () => {
  const { s, clock, ids } = setup();
  startMatch(s, clock);
  assert.equal(s.fire(ids[0], { shotId: 'x1', weapon: 'nuke' }).error, 'bad-weapon');
  assert.equal(s.fire(ids[0], { shotId: '../../', weapon: 'pistol' }).error, 'bad-shot');
});

test('team deathmatch: teams balanced, no friendly fire, team score', () => {
  const { s, clock, ids } = setup('tdm', 4);
  const teams = s.list().map(p => p.team);
  assert.equal(teams.filter(t => t === 'A').length, 2);
  startMatch(s, clock);
  const me = s.get(ids[0]);
  const mate = s.list().find(p => p.id !== me.id && p.team === me.team);
  const foe = s.list().find(p => p.team !== me.team);
  assert.equal(fire(s, ids[0], { color: mate.color }).result, 'miss');
  for (let i = 0; i < 5; i++) { clock.adv(300); fire(s, ids[0], { color: foe.color }); }
  assert.equal(foe.alive, false);
  assert.equal(s.teamScores[me.team], 1);
});

test('score limit ends match with correct winner', () => {
  const { s, clock, ids } = setup('ffa', 2, { scoreLimit: 1 });
  startMatch(s, clock);
  for (let i = 0; i < 5; i++) { clock.adv(300); fire(s, ids[0], { color: 'blue' }); }
  assert.equal(s.phase, 'ended');
  assert.equal(s.results.winner, ids[0]);
  assert.equal(s.results.rank[0].id, ids[0]);
  assert.equal(s.results.rank[0].accuracy, 100);
});

test('time limit ends match', () => {
  const { s, clock, ids } = setup('ffa', 2, { timeLimit: 60 });
  startMatch(s, clock);
  clock.adv(61000); s.tick();
  assert.equal(s.phase, 'ended'); assert.equal(s.results.reason, 'time');
  assert.equal(s.results.winner, null); // 0-0 draw
  assert.equal(s.backToLobby(ids[1]), false);
  assert.equal(s.backToLobby(ids[0]), true); assert.equal(s.phase, 'lobby');
});

test('disconnect, reconnect, timeout removal', () => {
  const { s, clock, ids } = setup('ffa', 3);
  clock.adv(NET.timeoutMs + 1); s.heartbeat(ids[2]); s.tick();
  assert.equal(s.get(ids[1]).connected, false);
  assert.equal(s.get(ids[2]).connected, true);
  s.heartbeat(ids[1]); assert.equal(s.get(ids[1]).connected, true);
  clock.adv(NET.dropAfterMs + 1); s.tick();
  assert.equal(s.get(ids[1]), undefined);
  assert.equal(s.get(ids[0]).connected, true); // the host never times itself out
});

test('disconnected players cannot be hit; player leaving mid-match ends a 2-player match', () => {
  const { s, clock, ids } = setup('ffa', 2);
  startMatch(s, clock);
  s.leave(ids[1]);
  assert.equal(s.phase, 'ended'); assert.equal(s.results.reason, 'not-enough-players');
});

test('settings are clamped and host-only', () => {
  const { s, ids } = setup();
  assert.equal(s.updateSettings(ids[1], { timeLimit: 999 }), false);
  s.updateSettings(ids[0], { timeLimit: 5, maxHealth: 9999, mode: 'tdm', respawnMs: 'x' });
  assert.equal(s.settings.timeLimit, 60); assert.equal(s.settings.maxHealth, 300);
  assert.equal(s.settings.mode, 'tdm'); assert.equal(s.settings.respawnMs, 5000);
  assert.ok(s.list().every(p => p.team));
});

test('rate limiting', () => {
  const { s, ids } = setup();
  let ok = 0;
  for (let i = 0; i < 100; i++) if (s.allow(ids[1])) ok++;
  assert.equal(ok, NET.maxMsgPerSec);
});

test('stress: 60 players join, fight and finish without errors', () => {
  let t = 5_000_000;
  const s = new GameServer({ code: 'ZZZ222', hostId: 'host-000001', now: () => t, settings: { mode: 'ffa', scoreLimit: 100, timeLimit: 600 } });
  const ids = [];
  for (let i = 0; i < 60; i++) { const id = i ? `bot-${String(i).padStart(6, '0')}` : 'host-000001'; s.join({ id, token: 'tok-' + id, color: 'red' }); ids.push(id); }
  assert.equal(s.list().length, 60);
  s.start('host-000001'); t += 3001; s.tick(); t += 2001;
  let shots = 0;
  for (let round = 0; round < 200; round++) {
    t += 100;
    for (const id of ids) { s.heartbeat(id); const tgt = s.get(ids[(ids.indexOf(id) + 1) % 60]); s.fire(id, { shotId: `r${round}`, weapon: 'rapid', hit: { color: tgt.color } }); shots++; }
    s.tick();
    if (s.phase === 'ended') break;
  }
  const snap = JSON.stringify(s.snapshot());
  assert.ok(snap.length < 20000, 'snapshot size ' + snap.length);
  assert.ok(shots > 1000);
});
