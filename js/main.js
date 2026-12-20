// MAZAB AR SHOOTING - game controller: screens, lobby, matches, input and HUD.

import { VERSION, WEAPONS, weaponById, TAG_COLORS, colorById, TEAMS, MODES, xpForLevel, levelFromXp, isRoomCode } from './config.js';
import { Profile } from './profile.js';
import { Sound } from './audio.js';
import { Stage, THREE, buildDrone } from './render.js';
import { Camera, Aim, PersonDetector, personAtCrosshair, checkSupport, suggestQuality } from './ar.js';
import { HostRoom, ClientRoom, pickTransport } from './net.js';
import { SoloGame } from './solo.js';

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const fmtTime = s => `${Math.floor(s / 60)}:${String(Math.max(0, s) % 60).padStart(2, '0')}`;
const now = () => performance.now();
const TEST = new URLSearchParams(location.search).has('test');
if (TEST) window.__MAZAB_TEST = true;

// ---------------- core objects ----------------
const profile = new Profile();
const sound = new Sound();
const video = $('cam');
const camera = new Camera(video);
const aim = new Aim(THREE);
const detector = new PersonDetector();
let stage;
const G = {
  screen: 'boot', history: [], room: null, snap: null, solo: null, mode: null, inGame: false,
  weapon: 'pistol', ammo: {}, reloadUntil: {}, lastFire: {}, pending: new Map(), shotN: 0,
  firing: false, camOk: false, sensors: false, lastSeenPhase: null, results: null, quality: 'high',
  persons: [], detT: 0, frameTimes: [], demo: []
};

// ---------------- UI helpers ----------------
function show(id, push = true) {
  if (G.screen && G.screen !== id && push && !['boot', 'game', 'results'].includes(G.screen)) G.history.push(G.screen);
  document.querySelectorAll('.screen').forEach(s => s.classList.toggle('on', s.id === id));
  G.screen = id;
  if (id === 'menu') renderMenu();
  if (id === 'profile') renderProfile();
  if (id === 'settings') renderSettings();
}
function back() { sound.play('back'); show(G.history.pop() || 'menu', false); }
function toast(msg, err = false) {
  const d = document.createElement('div');
  d.className = 'toast' + (err ? ' err' : ''); d.textContent = msg;
  $('toasts').appendChild(d);
  setTimeout(() => d.remove(), 3200);
}
function modal(html, buttons = [{ label: 'OK' }]) {
  return new Promise(res => {
    const b = $('modalBody');
    b.innerHTML = html + buttons.map((x, i) => `<button class="btn ${x.cls || ''}" data-i="${i}">${esc(x.label)}</button>`).join('');
    $('modal').classList.add('on');
    b.querySelectorAll('button[data-i]').forEach(btn => btn.onclick = () => { $('modal').classList.remove('on'); sound.play('click'); res(+btn.dataset.i); });
  });
}
function haptic(ms) { if (profile.settings.haptics) try { navigator.vibrate?.(ms); } catch { /* */ } }
function errText(e) {
  const m = e?.message || String(e);
  return ({
    'room-not-found': 'No room with that code. Check the code, and make sure the host still has the game open.',
    'bad-code': 'Room codes have 6 letters and numbers.', 'timeout': 'The connection took too long. Check your internet and try again.',
    'id-in-use': 'This profile is already in the room on another device.', 'version': 'The host is running a different version of the game.',
    'network': 'Could not reach the matchmaking service. Check your internet connection.', 'server-error': 'The free matchmaking service is busy. Try again in a minute.',
    'browser-incompatible': 'This browser does not support peer-to-peer multiplayer.', 'need-2-players': 'At least 2 players are needed to start.',
    'need-both-teams': 'Both teams need at least one player.', 'could-not-create-room': 'Could not create a room. Try again.',
    'connect-failed': 'Could not connect to the host. You may be on a network that blocks peer-to-peer games (see Troubleshooting).'
  })[m] || ('Something went wrong: ' + m);
}

// ---------------- boot ----------------
function bootStep(p, msg) { $('bootBar').style.width = Math.round(p * 100) + '%'; $('bootMsg').textContent = msg; }

async function boot() {
  try {
    bootStep(0.15, 'Checking your device…');
    const q = profile.settings.quality;
    G.quality = q === 'auto' ? suggestQuality() : q;
    bootStep(0.4, 'Building the arena…');
    stage = new Stage($('gl'), { quality: G.quality, video });
    stage.leftHand = !!profile.settings.leftHand;
    stage.setBackground('arena');
    stage.setWeapon(profile.d.loadout && profile.unlocked(profile.d.loadout) ? profile.d.loadout : 'pistol');
    stage.view.visible = false;
    spawnDemo();
    bootStep(0.75, 'Tuning sound…');
    applySettings();
    $('verTag').textContent = `REAL-WORLD AR LASER TAG · v${VERSION}`;
    bootStep(1, 'Ready');
    requestAnimationFrame(loop);
    await new Promise(r => setTimeout(r, 250));
    show('menu', false);
    const code = new URLSearchParams(location.search).get('room');
    if (code && isRoomCode(code.toUpperCase())) { $('jCode').value = code.toUpperCase(); show('join'); toast('Invite found: tap Join to enter the room'); }
    window.__MAZAB = { G, stage, profile, sound, aim, detector, camera, joinRoom, createRoom, startSolo, tryFire, selectWeapon };
  } catch (e) {
    console.error(e);
    bootStep(1, 'This device could not start the 3D engine: ' + (e.message || e));
  }
}

// Attract mode: drones circle the arena behind the menu.
function spawnDemo() {
  for (const [i, c] of [['0', '#ff3355'], ['1', '#2fe0ff'], ['2', '#ff4fd8']].entries()) {
    const d = buildDrone(c[1], 1); d.userData.a = i * 2.1; d.userData.r = 5 + i * 1.5; stage.scene.add(d); G.demo.push(d);
  }
}
function clearDemo() { G.demo.forEach(d => stage.scene.remove(d)); G.demo = []; }

// ---------------- menu / profile / settings ----------------
function renderMenu() {
  $('mName').textContent = profile.name;
  $('mDot').style.color = colorById(profile.color)?.hex;
  $('mLvl').textContent = 'LV ' + profile.level;
}
function colorButtons(el, current, taken, onPick) {
  el.innerHTML = TAG_COLORS.map(c => `<button type="button" style="background:${c.hex};color:${c.hex}" aria-label="${c.name}" aria-pressed="${c.id === current}" ${taken.has(c.id) && c.id !== current ? 'disabled title="Taken"' : ''} data-c="${c.id}"></button>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => { sound.play('click'); onPick(b.dataset.c); });
}
function renderProfile() {
  const d = profile.d, st = d.stats, lv = profile.level;
  $('pName').value = profile.name;
  $('pLvl').textContent = 'LEVEL ' + lv;
  const a = xpForLevel(lv), b = xpForLevel(lv + 1);
  $('pXp').textContent = `${d.xp} XP · ${b - d.xp} to next level`;
  $('pXpBar').style.width = Math.round((d.xp - a) / (b - a) * 100) + '%';
  $('pId').textContent = 'Player ID ' + d.id + (profile.saved ? '' : ' · storage blocked: progress lasts only this session');
  colorButtons($('pColors'), profile.color, new Set(), c => { profile.color = c; renderProfile(); });
  const acc = st.shots ? Math.round(st.hits / st.shots * 100) : 0;
  $('pStats').innerHTML = [['Matches', st.matches], ['Wins', st.wins], ['Losses', st.losses], ['Eliminations', st.kills], ['Deaths', st.deaths], ['Accuracy', acc + '%'], ['Headshots', st.headshots], ['Best wave', st.bestWave], ['Drones', st.drones]]
    .map(([k, v]) => `<div class="stat"><b>${esc(v)}</b><span>${k}</span></div>`).join('');
  $('pWeps').innerHTML = WEAPONS.map(w => `<div class="${profile.unlocked(w.id) ? '' : 'locked'}"><span style="color:${profile.unlocked(w.id) ? w.color : ''}">${esc(w.name)}</span><span>${profile.unlocked(w.id) ? 'Unlocked' : 'Level ' + w.unlock}</span></div>`).join('');
  $('pRewards').innerHTML = d.rewards.length ? d.rewards.slice(0, 8).map(r => `<div><span>${esc(MODES[r.kind]?.name || (r.kind === 'online' ? 'Online match' : r.kind))}${r.levelUp ? ' · level ' + r.levelUp : ''}</span><span style="color:var(--green)">+${r.xp} XP</span></div>`).join('') : '<div class="locked">Play a match to earn rewards.</div>';
}
async function renderSettings() {
  const s = profile.settings;
  $('sQuality').value = s.quality; $('sMusic').value = s.music; $('sSfx').value = s.sfx; $('sSens').value = s.sensitivity;
  $('sHaptics').checked = s.haptics; $('sSafe').checked = s.safeFlash; $('sInvert').checked = s.invertY; $('sLeft').checked = s.leftHand;
  $('sVer').textContent = `Version ${VERSION} · network: ${pickTransport().name === 'peer' ? 'peer-to-peer (PeerJS)' : 'same-browser test mode'} · graphics now: ${G.quality}`;
  const list = await checkSupport();
  $('compat').innerHTML = list.map(c => `<div><span style="color:${c.ok ? 'var(--green)' : c.need ? 'var(--red)' : 'var(--yellow)'}">${c.ok ? '✓' : c.need ? '✕' : '!'}</span><span>${esc(c.name)}${c.note ? `<small>${esc(c.note)}</small>` : ''}</span></div>`).join('');
}
function applySettings() {
  const s = profile.settings;
  sound.setMusic(+s.music); sound.setSfx(+s.sfx);
  aim.sens = +s.sensitivity; aim.invertY = !!s.invertY;
  $('app').classList.toggle('left-hand', !!s.leftHand);
  if (stage) { stage.leftHand = !!s.leftHand; stage.placeGun(); }
}
function bindSettings() {
  const on = (id, key, get = el => el.value) => $(id).addEventListener('change', () => { profile.setSetting(key, get($(id))); applySettings(); });
  on('sMusic', 'music', e => +e.value); on('sSfx', 'sfx', e => +e.value); on('sSens', 'sensitivity', e => +e.value);
  on('sHaptics', 'haptics', e => e.checked); on('sSafe', 'safeFlash', e => e.checked); on('sInvert', 'invertY', e => e.checked); on('sLeft', 'leftHand', e => e.checked);
  $('sMusic').addEventListener('input', e => sound.setMusic(+e.target.value));
  $('sSfx').addEventListener('input', e => sound.setSfx(+e.target.value));
  $('sQuality').addEventListener('change', e => {
    profile.setSetting('quality', e.target.value);
    G.quality = e.target.value === 'auto' ? suggestQuality() : e.target.value;
    stage.setQuality(G.quality); toast('Graphics: ' + G.quality);
  });
  $('pName').addEventListener('change', e => { profile.name = e.target.value; e.target.value = profile.name; });
}

// ---------------- camera & sensors ----------------
async function prepareCamera({ needDetector = false } = {}) {
  // Motion permission first: iPhone only shows its prompt straight after a tap.
  if (!G.sensors) G.sensors = await aim.enableSensors();
  let ok = G.camOk;
  if (!ok) {
    try { await camera.start('environment'); ok = G.camOk = true; }
    catch (e) {
      ok = false;
      const msg = e.kind === 'denied' ? 'Camera permission was refused. Allow camera access for this site in your browser settings, then try again.'
        : e.kind === 'missing' ? 'No camera was found on this device.'
        : e.kind === 'busy' ? 'The camera is being used by another app. Close it and try again.'
        : e.kind === 'unsupported' ? (window.isSecureContext ? 'This browser cannot open the camera.' : 'The camera only works when the game is opened over https://.')
        : 'The camera could not start: ' + e.message;
      toast(msg, true);
    }
  }
  if (needDetector && ok) {
    try { await detector.load((m, p) => { $('lCamMsg').textContent = m; }); }
    catch (e) { toast('The player detector could not load. Check your internet connection.', true); return { ok, det: false }; }
  }
  return { ok, det: detector.ready };
}
function stopCamera() { camera.stop(); G.camOk = false; }

// ---------------- weapons, ammo & firing ----------------
function initAmmo() { G.ammo = Object.fromEntries(WEAPONS.map(w => [w.id, w.mag])); G.reloadUntil = {}; G.lastFire = {}; G.pending.clear(); }
function renderWeapons() {
  $('weps').innerHTML = WEAPONS.map((w, i) => `<button class="wep" style="--c:${w.color}" data-w="${w.id}" aria-pressed="${w.id === G.weapon}" ${profile.unlocked(w.id) ? '' : 'disabled'} title="${esc(w.name)}">${w.short}<span style="font-size:9px;color:var(--dim)">${profile.unlocked(w.id) ? i + 1 : 'LV ' + w.unlock}</span></button>`).join('');
  $('weps').querySelectorAll('.wep').forEach(b => b.onclick = () => selectWeapon(b.dataset.w));
  renderAmmo();
}
function selectWeapon(id) {
  if (!profile.unlocked(id) || id === G.weapon) return;
  G.weapon = id; profile.d.loadout = id; profile.save();
  stage.setWeapon(id); sound.play('reloaded');
  document.querySelectorAll('.wep').forEach(b => b.setAttribute('aria-pressed', b.dataset.w === id));
  renderAmmo();
}
function renderAmmo() {
  const w = weaponById(G.weapon);
  $('ammoNow').textContent = G.ammo[w.id] ?? w.mag; $('ammoMax').textContent = w.mag;
  const rl = G.reloadUntil[w.id] && now() < G.reloadUntil[w.id];
  $('reloadTxt').textContent = rl ? 'RELOADING' : (G.ammo[w.id] === 0 ? 'EMPTY' : '');
}
function reload() {
  const w = weaponById(G.weapon);
  if ((G.reloadUntil[w.id] && now() < G.reloadUntil[w.id]) || G.ammo[w.id] >= w.mag) return;
  G.reloadUntil[w.id] = now() + w.reloadMs;
  sound.play('reload');
  G.room?.reload(w.id);
  setTimeout(() => { if (G.reloadUntil[w.id] && now() >= G.reloadUntil[w.id] - 5) { G.ammo[w.id] = w.mag; G.reloadUntil[w.id] = 0; sound.play('reloaded'); renderAmmo(); } }, w.reloadMs);
  renderAmmo();
}
function canFire() {
  if (!G.inGame) return false;
  if (G.solo) return !G.solo.over;
  const me = myPlayer();
  return G.snap?.phase === 'playing' && me?.alive;
}
// Rough distance to a person from how tall they look in the camera (1.7 m tall, ~62° view).
const personDist = (bbox) => Math.max(1, Math.min(30, 1.7 / (1.2 * (bbox[3] / (video.videoHeight || 720)))));

async function tryFire() {
  if (!canFire()) return;
  const w = weaponById(G.weapon), t = now();
  if (G.reloadUntil[w.id] && t < G.reloadUntil[w.id]) return;
  if (G.lastFire[w.id] && t - G.lastFire[w.id] < w.fireMs) return;
  if ((G.ammo[w.id] ?? 0) <= 0) { sound.play('empty'); reload(); return; }
  G.lastFire[w.id] = t;
  G.ammo[w.id]--;
  sound.play(w.sound); haptic(w.id === 'cannon' ? 40 : 12);
  if (G.solo) { G.solo.fire(w); }
  else {
    // Real-world hit: what does the camera see under the crosshair right now?
    let persons = G.persons;
    if (detector.ready && now() - G.detT > 350) { persons = await detector.detect(video); G.persons = persons; G.detT = now(); }
    const hit = G.camOk ? personAtCrosshair(persons, video, w) : null;
    let end;
    if (hit) end = stage.personImpact(personDist(hit.bbox), w.color);
    else { const { o, d } = stage.aimRay(); end = o.addScaledVector(d, 25); }
    if (w.kind === 'bolt') { stage.beam(stage.muzzleWorld(), end, new THREE.Color(w.color), 0.03, 0.18); if (hit) stage.explosion(end, w.color, 0.35); }
    stage.shoot(w, end, { safeFlash: profile.settings.safeFlash });
    const shotId = `${profile.id.slice(2, 8)}-${++G.shotN}-${Math.floor(Math.random() * 1e5)}`;
    G.pending.set(shotId, w.id);
    G.room.fire({ shotId, weapon: w.id, hit: hit ? { color: hit.color, zone: hit.zone } : null });
  }
  if (G.ammo[w.id] === 0) setTimeout(reload, 250);
  renderAmmo();
}

function onFired(m) {
  G.pending.delete(m.shotId);
  const r = m.res || {};
  if (!r.ok) return; // the host's ammo update that follows corrects the counter
  if (r.result === 'hit' || r.result === 'kill') {
    const hm = $('hitmark'); hm.classList.remove('show', 'kill'); void hm.offsetWidth; hm.classList.add('show'); if (r.result === 'kill') hm.classList.add('kill');
    sound.play(r.result === 'kill' ? 'kill' : 'hit');
    floatText(`${r.dmg}`, r.result === 'kill' ? '#ff3b5c' : '#ffffff');
  } else if (r.result === 'protected') floatText('SHIELD', '#2fe0ff');
}
function floatText(txt, color, x = 50, y = 44) {
  const d = document.createElement('div');
  d.className = 'floater'; d.textContent = txt; d.style.color = color;
  d.style.left = `calc(${x}% + ${Math.round(Math.random() * 30 - 15)}px)`; d.style.top = y + '%';
  $('floats').appendChild(d); setTimeout(() => d.remove(), 900);
}
function banner(txt) { const b = $('banner'); b.textContent = txt; b.classList.remove('show'); void b.offsetWidth; b.classList.add('show'); }
function hurtFx() { const v = $('vig'); v.classList.add('on'); setTimeout(() => v.classList.remove('on'), 160); }

// ---------------- rooms ----------------
function myPlayer() { return G.snap?.players.find(p => p.id === profile.id); }
async function createRoom(settings) {
  sound.unlock();
  const btn = $('createBtn'); btn.disabled = true; btn.textContent = 'Creating…';
  try {
    const room = await HostRoom.create(pickTransport(), profile.me(), settings);
    show('lobby');
    attachRoom(room);
    toast('Room created. Share the code with your friends.');
  } catch (e) { toast(errText(e), true); }
  finally { btn.disabled = false; btn.textContent = 'Create room'; }
}
async function joinRoom(code) {
  sound.unlock();
  const btn = $('joinBtn'); btn.disabled = true; btn.textContent = 'Joining…';
  try {
    const room = await ClientRoom.join(pickTransport(), code, profile.me());
    show('lobby');
    attachRoom(room);
  } catch (e) { toast(errText(e), true); }
  finally { btn.disabled = false; btn.textContent = 'Join'; }
}
function attachRoom(room) {
  G.room = room; G.snap = null; G.lastSeenPhase = null; G.mode = 'online';
  room.on('state', s => onState(s));
  room.on('event', e => onEvent(e));
  room.on('fired', m => onFired(m));
  room.on('ammo', a => {
    if (!a) return;
    if (!G.pending.size) for (const [k, v] of Object.entries(a.ammo)) if (!(G.reloadUntil[k] && now() < G.reloadUntil[k])) G.ammo[k] = v;
    renderAmmo();
  });
  room.on('status', s => {
    for (const id of ['lNet', 'gNet']) {
      const el = $(id); el.className = 'net' + (s.state === 'ok' ? (s.rtt > 250 ? ' warn' : '') : ' bad');
      el.querySelector('span').textContent = s.state === 'ok' ? (room.isHost ? 'HOST' : `${s.rtt} ms`) : s.state === 'reconnecting' ? 'RECONNECTING' : s.state.toUpperCase();
    }
    $('waitOv').classList.toggle('on', s.state === 'reconnecting' && G.inGame);
    if (s.state === 'reconnecting') toast('Connection lost. Reconnecting…', true);
  });
  room.on('error', e => toast(errText(e), true));
  if (room.lastState) queueMicrotask(() => onState(room.lastState));
  room.on('closed', reason => {
    if (reason === 'left') return;
    const msg = reason === 'host-left' ? 'The host closed the room.' : reason === 'replaced' ? 'You joined this room from another tab or device.' : 'Lost connection to the room.';
    G.room = null; endGameView(); stopCamera();
    modal(`<h2>Room closed</h2><p>${esc(msg)}</p>`).then(() => show('menu', false));
  });
}
function leaveRoom() { G.room?.leave(); G.room = null; G.snap = null; endGameView(); stopCamera(); show('menu', false); }

function onState(s) {
  const prev = G.snap?.phase;
  G.snap = s;
  if (G.screen === 'lobby') renderLobby();
  if (s.phase !== prev) {
    if (s.phase === 'countdown' || (s.phase === 'playing' && !G.inGame)) enterOnline();
    if (s.phase === 'ended' && G.inGame) showOnlineResults();
    if (s.phase === 'lobby' && (G.screen === 'results' || G.inGame)) { endGameView(); show('lobby', false); renderLobby(); }
  }
  if (G.inGame && !G.solo) renderOnlineHud();
}
function onEvent(e) {
  const me = profile.id, name = pid => esc(G.snap?.players.find(p => p.id === pid)?.name || 'Player');
  const col = pid => colorById(G.snap?.players.find(p => p.id === pid)?.color)?.hex || '#fff';
  switch (e.type) {
    case 'join': if (e.pid !== me) toast(`${e.name} joined`); break;
    case 'leave': if (e.pid !== me) toast(`${e.name} left${e.reason === 'timeout' ? ' (connection lost)' : ''}`); break;
    case 'disconnect': if (e.pid !== me) toast(`${name(e.pid)} lost connection`, true); break;
    case 'rejoin': if (e.pid !== me && G.snap) toast(`${name(e.pid)} is back`); break;
    case 'start': sound.play('start'); banner('FIGHT!'); break;
    case 'hit': if (e.target === me) { hurtFx(); sound.play('hurt'); haptic(120); stage.shake = Math.max(stage.shake, 0.35); } break;
    case 'kill': {
      const f = document.createElement('div');
      f.innerHTML = `<span style="color:${col(e.pid)}">${name(e.pid)}</span> ⟶ <span style="color:${col(e.target)}">${name(e.target)}</span>`;
      $('feed').prepend(f); setTimeout(() => f.remove(), 5000);
      while ($('feed').children.length > 4) $('feed').lastChild.remove();
      if (e.target === me) { sound.play('death'); haptic([100, 50, 200]); $('deadBy').innerHTML = `by <span style="color:${col(e.pid)}">${name(e.pid)}</span>`; }
      if (e.pid === me) banner('ELIMINATED ' + (G.snap?.players.find(p => p.id === e.target)?.name || '').toUpperCase());
      break;
    }
    case 'respawn': if (e.pid === me) { sound.play('respawn'); initAmmo(); renderAmmo(); } break;
  }
}

// ---------------- lobby ----------------
function renderLobby() {
  const s = G.snap; if (!s) return;
  const meP = myPlayer(), host = G.room?.isHost;
  $('lCode').textContent = s.code;
  $('lTitle').textContent = host ? 'Your room' : 'Lobby';
  const st = s.settings;
  $('lMode').textContent = `${MODES[st.mode].name} · ${Math.round(st.timeLimit / 60)} min · ${st.scoreLimit} to win · ${st.maxHealth} HP`;
  $('lEdit').hidden = !host;
  const taken = new Set(s.players.filter(p => p.id !== profile.id).map(p => p.color));
  colorButtons($('lColors'), meP?.color, taken, c => { G.room.setColor(c); profile.color = c; });
  $('lTeamWrap').hidden = st.mode !== 'tdm';
  document.querySelectorAll('[data-act=team]').forEach(b => {
    const on = meP?.team === b.dataset.team;
    b.setAttribute('aria-pressed', on);
    b.style.boxShadow = on ? 'inset 0 0 0 2px var(--yellow)' : '';
  });
  const conn = s.players.filter(p => p.connected).length;
  $('lCount').textContent = `Players (${s.players.length})`;
  $('lPlayers').innerHTML = s.players.map(p => {
    const c = colorById(p.color), team = TEAMS.find(t => t.id === p.team);
    const badge = !p.connected ? '<span class="badge off">OFFLINE</span>' : p.id === s.hostId ? '<span class="badge ok">HOST</span>' : p.ready ? '<span class="badge ok">READY</span>' : '<span class="badge wait">WAITING</span>';
    return `<div class="pl" style="--c:${c?.hex}"><i class="dot" style="color:${c?.hex}"></i><div class="nm">${esc(p.name)}${p.id === profile.id ? ' (you)' : ''}<br><small>${esc(c?.name || '')} top${team ? ' · ' + esc(team.name) : ''}</small></div>${badge}</div>`;
  }).join('');
  $('lReady').hidden = host;
  $('lReady').textContent = meP?.ready ? 'Not ready' : "I'm ready";
  $('lStart').hidden = !host;
  $('lStart').disabled = conn < 2;
  $('lStart').textContent = conn < 2 ? 'Waiting for players…' : 'Start match';
  $('lCamBtn').hidden = G.camOk && detector.ready;
  if (G.camOk && detector.ready) $('lCamMsg').textContent = 'Camera and player detector ready.';
}
async function editRoom() {
  const st = G.snap.settings;
  const sel = (id, opts, v) => `<label class="f">${opts.label}<select id="${id}">${opts.o.map(([val, t]) => `<option value="${val}" ${String(val) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
  const i = await modal(`<h2>Room rules</h2>` +
    sel('eMode', { label: 'Mode', o: [['ffa', 'Free for all'], ['tdm', 'Team deathmatch']] }, st.mode) +
    sel('eTime', { label: 'Length', o: [[180, '3 min'], [300, '5 min'], [600, '10 min'], [900, '15 min']] }, st.timeLimit) +
    sel('eScore', { label: 'Score to win', o: [[5, 5], [10, 10], [15, 15], [25, 25], [50, 50]] }, st.scoreLimit) +
    sel('eHp', { label: 'Health', o: [[60, 60], [100, 100], [150, 150], [200, 200]] }, st.maxHealth) +
    `<label class="switch">Friendly fire<input type="checkbox" id="eFF" ${st.friendlyFire ? 'checked' : ''}></label>`,
    [{ label: 'Done' }]);
  return i;
}
// Rule changes apply as soon as the host picks them.
document.addEventListener('change', e => {
  if (!G.room?.isHost || !e.target.closest('#modalBody')) return;
  const v = id => $(id)?.value;
  G.room.settings({ mode: v('eMode'), timeLimit: +v('eTime'), scoreLimit: +v('eScore'), maxHealth: +v('eHp'), friendlyFire: !!$('eFF')?.checked });
});

// ---------------- entering / leaving a match ----------------
function enterGameView(modeLabel) {
  G.inGame = true;
  clearDemo();
  initAmmo();
  G.weapon = profile.unlocked(profile.d.loadout) ? profile.d.loadout : 'pistol';
  stage.setWeapon(G.weapon); stage.view.visible = true;
  stage.setBackground(G.camOk ? 'camera' : 'arena');
  aim.recenter();
  $('modeTxt').textContent = modeLabel;
  $('feed').innerHTML = ''; $('mini').innerHTML = '';
  renderWeapons();
  show('game', false);
  sound.startMusic();
  // Keep the screen awake during a match.
  navigator.wakeLock?.request('screen').then(l => { G.wake = l; }).catch(() => {});
}
function endGameView() {
  G.inGame = false; G.firing = false;
  G.solo?.dispose(); G.solo = null;
  if (document.pointerLockElement) document.exitPointerLock();
  stage.view.visible = false; stage.setBackground('arena');
  ['countOv', 'deadOv', 'waitOv'].forEach(id => $(id).classList.remove('on'));
  if (!G.demo.length) spawnDemo();
  sound.stopMusic();
  G.wake?.release().catch(() => {}); G.wake = null;
}
async function enterOnline() {
  if (!G.camOk) await prepareCamera({ needDetector: true });
  else if (!detector.ready) detector.load().catch(() => toast('The player detector could not load.', true));
  if (!G.camOk) toast('No camera: you can be hit but cannot aim at players. Fix camera access to fight back.', true);
  enterGameView(MODES[G.snap.settings.mode].name.toUpperCase());
}
function renderOnlineHud() {
  const s = G.snap, me = myPlayer(); if (!s || !me) return;
  $('countOv').classList.toggle('on', s.phase === 'countdown');
  if (s.phase === 'countdown') { const n = String(s.countdown || 0); if ($('countNum').textContent !== n) { $('countNum').textContent = n; sound.play('count'); } }
  $('hpTxt').textContent = `${me.health} HP`;
  $('hpBar').style.width = (me.health / s.settings.maxHealth * 100) + '%';
  $('hpBox').classList.toggle('low', me.health / s.settings.maxHealth < 0.3);
  $('timer').textContent = s.timeLeft != null ? fmtTime(s.timeLeft) : '--:--';
  $('scoreTxt').textContent = s.settings.mode === 'tdm' ? `${s.teamScores.A} : ${s.teamScores.B}` : `${me.score} PTS`;
  $('deadOv').classList.toggle('on', s.phase === 'playing' && !me.alive);
  $('deadIn').textContent = me.respawnIn;
  const top = [...s.players].sort((a, b) => b.score - a.score).slice(0, 4);
  $('mini').innerHTML = top.map(p => `<div style="--c:${colorById(p.color)?.hex}">${esc(p.name)} <b>${p.score}</b></div>`).join('');
}
function showOnlineResults() {
  const s = G.snap, r = s.results, me = profile.id;
  const mine = r.rank.find(x => x.id === me) || { kills: 0, deaths: 0, score: 0, shots: 0, hits: 0, accuracy: 0 };
  const myTeam = s.players.find(p => p.id === me)?.team;
  let title, won = false, draw = false;
  if (r.mode === 'tdm') { draw = !r.winTeam; won = r.winTeam === myTeam; title = draw ? 'DRAW' : won ? 'VICTORY' : 'DEFEAT'; }
  else { draw = !r.winner; won = r.winner === me; title = draw ? 'DRAW' : won ? 'VICTORY' : `${(r.rank.find(x => x.id === r.winner)?.name || '').toUpperCase()} WINS`; }
  const rec = profile.reward(r.matchId, 'online', { ...mine, won, draw });
  endGameView();
  $('rReason').textContent = ({ time: 'TIME UP', 'score-limit': 'SCORE LIMIT REACHED', 'not-enough-players': 'NOT ENOUGH PLAYERS' })[r.reason] || 'MATCH OVER';
  $('rWinner').textContent = title;
  $('rWinner').style.color = won ? 'var(--yellow)' : draw ? 'var(--cyan)' : 'var(--red)';
  $('rDur').textContent = `Duration ${fmtTime(r.duration)}` + (r.mode === 'tdm' ? ` · Volt ${r.teamScores.A} : ${r.teamScores.B} Blaze` : '');
  statBoxes([['Score', mine.score], ['Eliminations', mine.kills], ['Deaths', mine.deaths], ['Accuracy', mine.accuracy + '%'], ['Hits', mine.hits], ['Shots', mine.shots]]);
  rewardLine(rec);
  $('rRankWrap').hidden = false;
  $('rRank').innerHTML = r.rank.map((p, i) => `<tr class="${p.id === me ? 'me' : ''}"><td>${i + 1}</td><td><i class="dot" style="color:${colorById(p.color)?.hex};display:inline-block;width:10px;height:10px;margin-right:6px"></i>${esc(p.name)}</td><td>${p.score}</td><td>${p.kills}</td><td>${p.deaths}</td><td>${p.accuracy}%</td></tr>`).join('');
  $('rAgain').hidden = true;
  $('rLobby').hidden = false;
  $('rLobby').textContent = G.room?.isHost ? 'Return to lobby' : 'Waiting for host…';
  $('rLobby').disabled = !G.room?.isHost;
  sound.play(won ? 'victory' : 'defeat');
  show('results', false);
}
function statBoxes(list) { $('rStats').innerHTML = list.map(([k, v]) => `<div class="stat"><b>${esc(v)}</b><span>${k}</span></div>`).join(''); }
function rewardLine(rec) {
  $('rReward').innerHTML = rec ? `+${rec.xp} XP${rec.levelUp ? ` · LEVEL UP! You are level ${rec.levelUp}` : ''}${rec.unlocks.length ? `<br>Unlocked: ${rec.unlocks.map(esc).join(', ')}` : ''}` : '';
  renderMenu();
}

// ---------------- solo modes ----------------
async function startSolo(mode) {
  sound.unlock();
  G.mode = mode;
  await prepareCamera();
  if (!G.camOk) toast('Playing in the virtual arena (no camera).');
  enterGameView(MODES[mode].name.toUpperCase());
  $('countOv').classList.remove('on');
  G.solo = new SoloGame(stage, sound, {
    mode, safeFlash: profile.settings.safeFlash,
    hooks: {
      hud: h => {
        $('hpTxt').textContent = mode === 'practice' ? `ACC ${h.accuracy}%` : `${h.hp} HP`;
        $('hpBar').style.width = (mode === 'practice' ? 100 : h.hp / h.maxHp * 100) + '%';
        $('hpBox').classList.toggle('low', mode !== 'practice' && h.hp / h.maxHp < 0.3);
        $('timer').textContent = fmtTime(h.time);
        $('scoreTxt').textContent = `${h.score} PTS`;
        $('modeTxt').textContent = mode === 'survival' ? `WAVE ${h.wave} · ${h.enemies} LEFT` : 'PRACTICE';
      },
      banner, haptic, hurt: () => hurtFx(),
      float: (pos, txt, color) => { const p = pos.clone().project(stage.camera); floatText(txt, color, (p.x + 1) * 50, (1 - p.y) * 50 - 4); },
      end: r => showSoloResults(r)
    }
  });
  if (mode === 'survival') banner('SURVIVE!'); else banner('PRACTICE: 60 SECONDS');
}
function showSoloResults(r) {
  const mode = G.mode;
  const rec = profile.reward(r.matchId, mode, r);
  setTimeout(() => {
    endGameView();
    $('rReason').textContent = mode === 'survival' ? 'YOU WERE OVERRUN' : 'TIME UP';
    $('rWinner').textContent = mode === 'survival' ? `WAVE ${r.wave}` : `${r.score} POINTS`;
    $('rWinner').style.color = 'var(--yellow)';
    $('rDur').textContent = `Duration ${fmtTime(r.duration)}` + (mode === 'survival' && r.wave >= profile.d.stats.bestWave ? ' · New best!' : '');
    statBoxes(mode === 'survival'
      ? [['Wave', r.wave], ['Drones', r.drones], ['Score', r.score], ['Accuracy', r.accuracy + '%'], ['Headshots', r.headshots], ['Shots', r.shots]]
      : [['Score', r.score], ['Accuracy', r.accuracy + '%'], ['Hits', r.hits], ['Shots', r.shots], ['Headshots', r.headshots], ['Drones', r.drones]]);
    rewardLine(rec);
    $('rRankWrap').hidden = true;
    $('rAgain').hidden = false; $('rLobby').hidden = true;
    sound.play(mode === 'survival' ? 'defeat' : 'victory');
    show('results', false);
  }, mode === 'survival' ? 1200 : 200);
}

// ---------------- main loop ----------------
let last = now(), lastQ = now();
function loop() {
  requestAnimationFrame(loop);
  if (document.hidden) return;
  const t = now(), dt = (t - last) / 1000; last = t;
  if (G.inGame) aim.apply(stage.camera);
  else {
    aim.dragYaw += dt * 0.08; aim.dragPitch = -0.12;
    stage.camera.quaternion.setFromEuler(new THREE.Euler(aim.dragPitch, aim.dragYaw, 0, 'YXZ'));
    for (const d of G.demo) { d.userData.a += dt * 0.35; d.position.set(Math.sin(d.userData.a) * d.userData.r, 0.4 + Math.sin(d.userData.a * 2) * 0.4, Math.cos(d.userData.a) * d.userData.r); d.lookAt(0, 0, 0); d.userData.rotors.forEach(r => r.rotation.y += dt * 40); }
  }
  if (G.firing) tryFire();
  G.solo?.update(dt);
  if (G.inGame) {
    stage.sway.x += (Math.random() - 0.5) * 0.02;
    renderAmmo();
    if (!G.solo) scanTargets();
  }
  stage.update(dt);
  stage.render();
  adaptQuality(dt);
}
// Keep detecting players a few times a second so the crosshair can show who is in your sights.
function scanTargets() {
  if (!detector.ready || !G.camOk || G.snap?.phase !== 'playing') { $('cross').classList.remove('lock'); $('tLabel').style.display = 'none'; return; }
  const gap = { low: 260, medium: 170, high: 120 }[stage.qName] || 200;
  if (now() - G.detT > gap && !detector.busy) detector.detect(video).then(p => { G.persons = p; G.detT = now(); });
  const hit = personAtCrosshair(G.persons, video, weaponById(G.weapon));
  $('cross').classList.toggle('lock', !!hit);
  const lab = $('tLabel');
  if (hit) {
    const p = G.snap.players.find(x => x.color === hit.color && x.id !== profile.id);
    lab.style.display = 'block';
    lab.textContent = p ? `${p.name}${hit.zone === 'head' ? ' · HEAD' : ''}` : (hit.color ? `${colorById(hit.color).name} · not in room` : 'PLAYER');
    lab.style.color = p ? colorById(p.color).hex : '#fff';
  } else lab.style.display = 'none';
}
function adaptQuality(dt) {
  if (profile.settings.quality !== 'auto' || !G.inGame) return;
  G.frameTimes.push(dt);
  if (now() - lastQ < 3000) return;
  lastQ = now();
  const avg = G.frameTimes.reduce((a, b) => a + b, 0) / G.frameTimes.length; G.frameTimes = [];
  const order = ['low', 'medium', 'high'], i = order.indexOf(stage.qName);
  if (avg > 0.028 && i > 0) { G.quality = order[i - 1]; stage.setQuality(G.quality); toast('Graphics lowered for smoother play'); }
}

// ---------------- input ----------------
function bindInput() {
  document.addEventListener('click', e => {
    const go = e.target.closest('[data-go]'); if (go) { sound.unlock(); sound.play('click'); show(go.dataset.go); return; }
    if (e.target.closest('[data-back]')) { back(); return; }
    const a = e.target.closest('[data-act]'); if (!a) return;
    sound.unlock(); sound.play('click');
    const act = a.dataset.act;
    ({
      createMenu: () => { $('cMode').value = 'ffa'; show('create'); },
      createMode: () => { $('cMode').value = a.dataset.mode; show('create'); },
      solo: () => startSolo(a.dataset.mode),
      leaveRoom: async () => { if (await modal('<h2>Leave room?</h2>', [{ label: 'Leave', cls: 'alt' }, { label: 'Stay', cls: 'ghost' }]) === 0) leaveRoom(); },
      copyCode: () => copy(G.snap?.code, 'Code copied'),
      share: () => share(),
      editRoom: () => editRoom(),
      team: () => G.room?.setTeam(profile.id, a.dataset.team),
      prepCam: async () => { a.disabled = true; const r = await prepareCamera({ needDetector: true }); a.disabled = false; $('lCamMsg').textContent = r.ok ? (r.det ? 'Camera and player detector ready.' : 'Camera ready, detector failed to load.') : 'Camera not available.'; renderLobby(); },
      ready: () => { const me = myPlayer(); G.room?.ready(!me?.ready); if (!G.camOk) toast('Tip: enable the camera before the match starts.'); },
      startMatch: async () => {
        const s = G.snap, notReady = s.players.filter(p => p.connected && !p.ready && p.id !== s.hostId);
        if (notReady.length && await modal(`<h2>Start now?</h2><p>${notReady.map(p => esc(p.name)).join(', ')} ${notReady.length > 1 ? 'are' : 'is'} not ready yet.</p>`, [{ label: 'Start anyway', cls: 'alt' }, { label: 'Wait', cls: 'ghost' }]) !== 0) return;
        if (!G.camOk) await prepareCamera({ needDetector: true });
        G.room?.start();
      },
      exitGame: async () => {
        const solo = !!G.solo;
        if (await modal(`<h2>${solo ? 'End this run?' : 'Leave the match?'}</h2><p>${solo ? 'Your progress so far is saved.' : 'You will leave the room.'}</p>`, [{ label: solo ? 'End run' : 'Leave', cls: 'alt' }, { label: 'Keep playing', cls: 'ghost' }]) !== 0) return;
        if (solo) G.solo.finish(); else leaveRoom();
      },
      recenter: () => { aim.recenter(); toast('Aim re-centred'); },
      reload: () => reload(),
      again: () => startSolo(G.mode),
      toLobby: () => { if (G.room?.isHost) G.room.toLobby(); },
      toMenu: () => { if (G.room) leaveRoom(); else { stopCamera(); show('menu', false); } },
      exportP: () => copy(profile.exportCode(), 'Backup code copied. Keep it somewhere safe.'),
      importP: async () => {
        const i = await modal('<h2>Restore progress</h2><label class="f">Paste your backup code<input type="text" id="impCode"></label>', [{ label: 'Restore' }, { label: 'Cancel', cls: 'ghost' }]);
        if (i === 0) { const ok = profile.importCode(G.lastImport || ''); toast(ok ? 'Progress restored' : 'That code is not valid', !ok); renderProfile(); }
      }
    })[act]?.();
  });
  document.addEventListener('input', e => { if (e.target.id === 'impCode') G.lastImport = e.target.value; });
  $('createForm').addEventListener('submit', e => {
    e.preventDefault();
    createRoom({ mode: $('cMode').value, timeLimit: +$('cTime').value, scoreLimit: +$('cScore').value, maxHealth: +$('cHealth').value, respawnMs: +$('cResp').value, friendlyFire: $('cFF').checked });
  });
  $('joinForm').addEventListener('submit', e => { e.preventDefault(); joinRoom($('jCode').value); });
  $('jCode').addEventListener('input', e => { e.target.value = e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''); });

  // Fire button: hold to keep firing at the weapon's rate.
  const fb = $('fireBtn');
  const down = e => { e.preventDefault(); sound.unlock(); G.firing = true; fb.classList.add('down'); tryFire(); };
  const up = () => { G.firing = false; fb.classList.remove('down'); };
  fb.addEventListener('pointerdown', down);
  ['pointerup', 'pointercancel', 'pointerleave'].forEach(ev => fb.addEventListener(ev, up));

  // Drag to aim (touch and mouse); mouse lock on desktop.
  const gl = $('gl');
  let drag = null;
  gl.addEventListener('pointerdown', e => {
    if (!G.inGame) return;
    if (e.pointerType === 'mouse') {
      if (document.pointerLockElement !== gl) { try { gl.requestPointerLock?.(); } catch { /* */ } return; }
      G.firing = true; tryFire(); return;
    }
    drag = { x: e.clientX, y: e.clientY, id: e.pointerId };
  });
  gl.addEventListener('pointermove', e => { if (drag && e.pointerId === drag.id) { aim.drag(e.clientX - drag.x, e.clientY - drag.y); drag.x = e.clientX; drag.y = e.clientY; } });
  window.addEventListener('pointerup', e => { if (drag?.id === e.pointerId) drag = null; if (e.pointerType === 'mouse') G.firing = G.firing && !!document.pointerLockElement && e.buttons > 0; });
  document.addEventListener('mousemove', e => { if (document.pointerLockElement === gl && G.inGame) aim.drag(e.movementX, e.movementY); });
  document.addEventListener('mouseup', () => { if (document.pointerLockElement) G.firing = false; });
  window.addEventListener('keydown', e => {
    if (!G.inGame || e.target.matches('input, select')) return;
    if (e.code === 'Space') { e.preventDefault(); G.firing = true; tryFire(); }
    else if (e.code === 'KeyR') reload();
    else if (e.code === 'KeyC') aim.recenter();
    else if (/^Digit[1-6]$/.test(e.code)) { const w = WEAPONS[+e.code.slice(5) - 1]; if (w) selectWeapon(w.id); }
  });
  window.addEventListener('keyup', e => { if (e.code === 'Space') G.firing = false; });
  document.addEventListener('visibilitychange', () => { if (document.hidden) G.firing = false; });
}
async function copy(text, okMsg) {
  if (!text) return;
  try { await navigator.clipboard.writeText(text); toast(okMsg); }
  catch { await modal(`<p>Copy this:</p><input type="text" value="${esc(text)}" readonly onclick="this.select()">`); }
}
async function share() {
  const url = `${location.origin}${location.pathname}?room=${G.snap?.code}`;
  const text = `Join my MAZAB AR SHOOTING room. Code: ${G.snap?.code}`;
  if (navigator.share) { try { await navigator.share({ title: 'MAZAB AR SHOOTING', text, url }); return; } catch { /* cancelled */ } }
  copy(`${text}\n${url}`, 'Invite link copied');
}

bindInput();
bindSettings();
boot();
