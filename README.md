# MAZAB AR SHOOTING

Multiplayer augmented-reality laser tag that runs in a phone browser. Point your phone at your friends, the on-device AI finds them in the camera image, and their tag colour tells the game who you hit. No app install, no vests, no paid servers.

## Features

- **Real-world AR battles**: rear camera, motion aiming, crosshair lock with the target's name, headshots, weapon ranges.
- **Rooms**: create a room, share a 6-character code or invite link, lobby with ready states, colours and teams, host-editable rules (mode, length, score to win, health, respawn time, friendly fire).
- **Modes**: Free for all, Team deathmatch, Survival (drone waves, a boss every 5th wave, drones fire back, health pickups), Private room, Practice (60-second aim trainer).
- **6 weapons**: laser pistol, energy rifle, plasma gun (splash), rapid laser, rail sniper, heavy cannon (splash). Each has its own damage, fire rate, magazine, reload time, spread and range; unlocks by level.
- **Effects**: 3D weapon models with recoil, muzzle flashes, laser beams, glowing bolts, sparks, smoke, explosions with light flashes and shockwaves, falling drone debris with physics, bloom glow, screen shake, hit markers and damage numbers.
- **Sound**: synthesised weapon, impact, explosion, UI, victory/defeat sounds and a synthwave music loop; separate music and effects volume.
- **Progress**: guest profile, XP and levels, weapon unlocks, stats (matches, wins, eliminations, accuracy, best wave), reward history, backup code.
- **Reliability**: host-authoritative damage and scores, ammo and fire-rate checks, duplicate-shot protection, heartbeats, automatic reconnection, connection indicator.
- **Mobile first**: portrait only (rotate warning when sideways), thumb-reach controls, left-handed layout, Low/Medium/High/Auto graphics, screen kept awake during matches, "reduce bright flashes" option.

## Quick start

1. Put the contents of this folder on GitHub Pages or Cloudflare Pages: see [docs/HOSTING.md](docs/HOSTING.md).
2. Open the address on your phone. Tap **Create room**, then share the code.
3. Each player picks a tag colour that matches their top, taps **Enable camera and detector**, then **I'm ready**.
4. The host taps **Start match**.

## Folder structure

```
index.html              screens and logo
manifest.webmanifest    "add to home screen" settings (portrait, full screen)
css/style.css           interface styles
js/config.js            weapons, colours, modes, rules, network timings
js/server.js            authoritative game rules (runs on the host phone)
js/net.js               rooms, peer-to-peer networking, reconnection
js/ar.js                camera, motion aiming, AI person detection, colour reading
js/render.js            3D graphics, effects, physics
js/solo.js              Survival and Practice
js/audio.js             synthesised sound and music
js/profile.js           saved profile, settings, rewards
js/main.js              screens, lobby, match flow, controls, HUD
vendor/                 Three.js, PeerJS, TensorFlow.js, COCO-SSD (bundled copies)
fonts/                  Orbitron and Rajdhani
tests/                  unit tests and browser tests
docs/                   research, architecture, hosting, testing, troubleshooting
```

## Documents

- [docs/RESEARCH.md](docs/RESEARCH.md): Light Wars AR research report and improvements
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it works: hit detection, networking, security, limits
- [docs/HOSTING.md](docs/HOSTING.md): free hosting step by step, free-tier limits, optional relay and model hosting, local development
- [docs/TESTING.md](docs/TESTING.md): test results and bug tracking report
- [docs/TROUBLESHOOTING.md](docs/TROUBLESHOOTING.md)

## Honest limits

- Hits depend on the phone camera seeing a person clearly. Good light, a full upper body in view and strong, distinct top colours matter.
- Telling players apart uses 8 colours; with more than 8 players, colours repeat.
- The host's phone runs the room. If it leaves, the room closes (no host migration).
- Browsers can't share precise positions between phones. Virtual drones are placed around each player (3 degrees of freedom), and WebXR floor and wall detection is not used, because iPhone Safari doesn't support it.
- Real-device testing (iPhone, low-end Android, real people) is still needed; see docs/TESTING.md.

## Safety

Play in an open space you know. Look where you walk. Never play near roads, stairs, water or people who aren't playing. Don't point phones at strangers. Use "Reduce bright flashes" if anyone is sensitive to flashing light.

## Credits and licences

Game code, art (procedural), sounds and music: original to this project. Libraries: Three.js (MIT), PeerJS (MIT), TensorFlow.js and COCO-SSD (Apache 2.0), Orbitron and Rajdhani fonts (SIL Open Font License). MAZAB AR SHOOTING is an independent project, not affiliated with Light Wars AR or its developer.
