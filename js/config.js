// MAZAB AR SHOOTING - shared configuration.
// Used by the browser and by the authoritative game host (server.js), so it has no DOM code.

export const VERSION = '1.0.0';

// Weapons. spread = how far from the crosshair a hit still counts (fraction of the camera image's short side).
// minBox = the smallest person (box height / image height) this weapon can reach: a rough "range".
export const WEAPONS = [
  { id: 'pistol', name: 'Viper-9 Laser Pistol', short: 'PISTOL', unlock: 1, damage: 20, fireMs: 280, mag: 12, reloadMs: 1100, spread: 0.05, minBox: 0.12, energy: 1, head: 1.5, color: '#4ff3ff', sound: 'pistol', kind: 'beam' },
  { id: 'rifle', name: 'Arc-7 Energy Rifle', short: 'RIFLE', unlock: 1, damage: 16, fireMs: 140, mag: 28, reloadMs: 1600, spread: 0.06, minBox: 0.09, energy: 1, head: 1.5, color: '#58a6ff', sound: 'rifle', kind: 'beam' },
  { id: 'plasma', name: 'Nova Plasma Gun', short: 'PLASMA', unlock: 2, damage: 34, fireMs: 520, mag: 8, reloadMs: 1800, spread: 0.08, minBox: 0.14, energy: 2, head: 1.4, color: '#b56bff', sound: 'plasma', kind: 'bolt', speed: 32, splash: 1.6 },
  { id: 'rapid', name: 'Hornet Rapid Laser', short: 'RAPID', unlock: 3, damage: 9, fireMs: 75, mag: 45, reloadMs: 2000, spread: 0.09, minBox: 0.12, energy: 1, head: 1.3, color: '#ff4fd8', sound: 'rapid', kind: 'beam' },
  { id: 'sniper', name: 'Longbow Rail Sniper', short: 'SNIPER', unlock: 4, damage: 70, fireMs: 1300, mag: 4, reloadMs: 2300, spread: 0.025, minBox: 0.04, energy: 3, head: 2.0, color: '#7dff6b', sound: 'sniper', kind: 'beam', zoom: 2.2 },
  { id: 'cannon', name: 'Mammoth Heavy Cannon', short: 'CANNON', unlock: 5, damage: 55, fireMs: 1600, mag: 3, reloadMs: 2800, spread: 0.12, minBox: 0.16, energy: 4, head: 1.2, color: '#ffb020', sound: 'cannon', kind: 'bolt', speed: 20, splash: 3.2 }
];
export const weaponById = id => WEAPONS.find(w => w.id === id) || WEAPONS[0];

// Tag colours. In real-world matches each player wears a top (or holds a card) in their own colour,
// and the camera reads that colour to tell who was hit. Hues are in degrees (0-360).
export const TAG_COLORS = [
  { id: 'red', name: 'Red', hex: '#ff3b3b', hue: 0 },
  { id: 'orange', name: 'Orange', hex: '#ff8a1f', hue: 28 },
  { id: 'yellow', name: 'Yellow', hex: '#ffe03b', hue: 55 },
  { id: 'green', name: 'Green', hex: '#33e06b', hue: 125 },
  { id: 'cyan', name: 'Cyan', hex: '#2fe0ff', hue: 188 },
  { id: 'blue', name: 'Blue', hex: '#3b6bff', hue: 225 },
  { id: 'purple', name: 'Purple', hex: '#a04bff', hue: 275 },
  { id: 'pink', name: 'Pink', hex: '#ff4fbf', hue: 322 }
];
export const colorById = id => TAG_COLORS.find(c => c.id === id) || null;

export const TEAMS = [
  { id: 'A', name: 'Team Volt', hex: '#2fe0ff' },
  { id: 'B', name: 'Team Blaze', hex: '#ff4f6b' }
];

export const MODES = {
  ffa: { id: 'ffa', name: 'Free For All', online: true, desc: 'Everyone against everyone. Highest score wins.' },
  tdm: { id: 'tdm', name: 'Team Deathmatch', online: true, desc: 'Two teams. The team with the most eliminations wins.' },
  survival: { id: 'survival', name: 'Survival', online: false, desc: 'Hold out against waves of attack drones that get tougher every wave.' },
  practice: { id: 'practice', name: 'Practice', online: false, desc: 'Free aim training on holo targets and slow drones. No damage.' }
};

// Default and allowed match settings (the private room owner can change these).
export const DEFAULT_SETTINGS = { mode: 'ffa', timeLimit: 300, scoreLimit: 15, maxHealth: 100, respawnMs: 5000, friendlyFire: false };
export const SETTING_LIMITS = {
  timeLimit: [60, 1200], scoreLimit: [1, 100], maxHealth: [50, 300], respawnMs: [2000, 15000]
};

export const NET = {
  heartbeatMs: 1000,      // clients and host ping each other this often
  timeoutMs: 6000,        // no message for this long = player shown as disconnected
  dropAfterMs: 90000,     // disconnected this long = removed from the room
  snapshotMs: 200,        // host sends full state at most this often (events are instant)
  maxMsgPerSec: 40,       // rate limit per player
  peerPrefix: 'mazab-ar-v1-'
};

// XP and levels
export const XP = { kill: 100, hit: 5, win: 250, match: 50, wave: 60, drone: 25 };
export const levelFromXp = xp => Math.floor(Math.sqrt(Math.max(0, xp) / 150)) + 1;
export const xpForLevel = lvl => 150 * (lvl - 1) ** 2;

export const ROOM_CODE_CHARS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
export function makeRoomCode(rand = Math.random) {
  let s = '';
  for (let i = 0; i < 6; i++) s += ROOM_CODE_CHARS[Math.floor(rand() * ROOM_CODE_CHARS.length)];
  return s;
}
export const isRoomCode = c => typeof c === 'string' && /^[A-HJ-NP-Z2-9]{6}$/.test(c);

export function cleanName(n) {
  const s = String(n ?? '').replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 16);
  return s || 'Player';
}
