# Technical architecture

```
                         ┌──────────── free signalling (PeerJS Cloud) ────────────┐
                         │  only used to introduce phones; no game data passes    │
                         └───────────────▲──────────────────────▲─────────────────┘
                                         │                      │
   ┌─────────────── HOST PHONE (room creator) ───────────┐   ┌──┴──────── PLAYER PHONE ────────┐
   │ GameServer  (js/server.js)  <── authoritative ──────┼───┤ ClientRoom (js/net.js)          │
   │   health, damage, kills, scores, timer, ammo checks │   │   sends: hello, ready, fire,    │
   │ HostRoom    (js/net.js)  WebRTC data channels ──────┼──►│   reload, heartbeat             │
   │ + the host's own player UI (same as every player)   │   │   receives: state, events, ammo │
   └─────────────────────────────────────────────────────┘   └─────────────────────────────────┘
        each phone: camera → AI person detector → crosshair check → "hit, colour, zone" → host
```

## Modules

| File | What it does |
| --- | --- |
| `js/config.js` | Weapons, tag colours, teams, modes, default room rules, network timings, XP and levels |
| `js/server.js` | The authoritative rules engine: joins, rejoins, teams, fire-rate/ammo/reload checks, target identification, damage, kills, respawns, timeouts, results. No DOM, unit-tested in Node |
| `js/net.js` | Transports (PeerJS WebRTC, or BroadcastChannel for testing), `HostRoom`, `ClientRoom`: handshake, heartbeats, rate limiting, reconnection, state snapshots and events |
| `js/ar.js` | Device check, camera, motion-sensor aiming (3 degrees of freedom), COCO-SSD person detection, torso colour reading, crosshair hit test |
| `js/render.js` | Three.js scene: camera image as background, weapon models, beams, bolts, sparks, smoke, explosions, debris, drones, bloom, quality levels, small physics engine |
| `js/solo.js` | Survival and Practice: drone AI, enemy fire, bosses, pickups, ray and swept-sphere hit tests |
| `js/audio.js` | All sound effects and music generated with the Web Audio API (no audio files, no licences needed) |
| `js/profile.js` | Guest profile, settings, stats, XP and unlocks in localStorage; idempotent rewards; backup code |
| `js/main.js` | Screens, lobby, match flow, input, HUD, results, adaptive quality |

## Real-world hit detection

1. The rear camera fills the screen with `object-fit: cover`, so the screen centre is always the image centre: that is the crosshair.
2. COCO-SSD (lite MobileNet v2, TensorFlow.js, WebGL) runs on the phone a few times a second and returns boxes around people. No images leave the phone.
3. A shot hits if a person box covers the crosshair, widened by the weapon's spread. A box smaller than the weapon's minimum size is out of range. The top 17% of the box is a headshot.
4. The colour of the chest area (hue histogram of saturated pixels, matched within ±22° to the 8 tag colours) identifies the player.
5. The shooter sends `{shotId, weapon, hit: {color, zone}}`. The host checks the shooter is alive, the fire rate, ammo and reload, ignores repeated `shotId`s, then picks the target: the alive, connected, non-team-mate player wearing that colour. In a 2-player duel, or when the colour could not be read and only one opponent is alive, the opponent is hit. A colour that belongs to someone who cannot be hit right now (eliminated, team-mate) is a miss, never a hit on someone else.

Lag handling: the hit is decided from what the shooter saw at the moment of firing ("favour the shooter", so no lag compensation rewind is needed). Effects, sounds and the ammo counter update instantly (client prediction); damage numbers appear when the host confirms (one round trip, typically 20–150 ms on the same Wi-Fi). Unconfirmed shots are re-sent after a reconnect and de-duplicated by `shotId`.

## Multiplayer synchronisation

- Host sends the full room state whenever it changes and at least once a second; instant events (hit, kill, respawn, join, leave) go out as they happen. Snapshot size is about 3.5 KB with 15 players.
- Heartbeat every 1 s; no message for 6 s = shown offline; reconnect attempts every 2 s for 30 s; an offline player is removed after 90 s. Rejoining uses the same player id and a secret token, so there are never duplicates and nobody can take over another player's slot.
- Per-player limit of 40 messages a second; floods are dropped and repeated floods disconnect.
- Spawn protection: 2 s after match start and respawn.

What is synchronised: players, names, colours, teams, ready state, connection, health, alive/respawn, kills, deaths, score, weapon in hand, shots and hits, team scores, timer, match phase and results. Player positions are not synchronised: in real-world play each phone's camera sees the real people, so there is nothing to sync.

## Player limit

There is no hard-coded limit. Real limits:
- The host phone sends every update to every player (star network). With 15 players and change-only updates this was a few kilobytes a second per player in testing; a modest phone should handle 10–20 players on Wi-Fi.
- Telling players apart uses 8 tag colours. With more than 8 players, colours repeat; in that case a hit on a shared colour goes to the first matching player. Team mode with more than 8 players works best.

## AR technologies used, and why

- **Camera overlay + motion sensors + on-device AI** works in Chrome, Samsung Internet, Firefox and iPhone Safari, so every player gets the same game.
- **WebXR** (floor/wall detection, depth, occlusion, light estimation) is detected and reported in Settings → Device check, but not used for gameplay: iPhone Safari does not support it, and a mixed room would be unfair. Virtual drones are placed in 3 degrees of freedom around the player with a shadow-only floor plane for grounding.
- **WebGL 2 via Three.js**; WebGPU is detected but WebGL is used for the widest support.

## Security

Host-authoritative damage, health and score; validated ids, names, colours, settings ranges, weapon ids and shot ids; fire-rate, ammo and reload enforcement; duplicate-event protection; rate limiting; secret rejoin tokens. Known limit: in any phone-camera game the host has to trust a phone's report that its camera saw a person. A modified client could claim hits it did not see; the fire-rate and ammo limits cap how much damage that can do.

## Free services

| Service | Use | Free limits |
| --- | --- | --- |
| GitHub Pages or Cloudflare Pages | Hosts the game files | See HOSTING.md |
| PeerJS Cloud (0.peerjs.com) | Introduces phones to each other | Free, no account; no uptime guarantee. Data never passes through it |
| Google STUN (built into PeerJS) | Finds each phone's network address | Free |
| Google Cloud Storage (tfjs-models) | Serves the 5 MB detection model | Free public download; cached by the browser |
