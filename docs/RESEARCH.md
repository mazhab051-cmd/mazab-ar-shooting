# Research report: Light Wars AR and browser AR laser tag

Prepared before development of MAZAB AR SHOOTING (December 2026). Sources are public store pages and documentation; links at the end. Findings are split into **confirmed facts**, **what players report**, and **our proposed improvements**, as asked. Nothing here is copied from the reference game; it was used only to understand the gameplay concept.

## 1. What Light Wars AR is (confirmed from its App Store listing)

- A free real-world laser tag game where your phone is the blaster; no headset or extra gear. Play in a living room, backyard or park.
- Each match gets a private online server room, so friends can join with an internet connection. (An older listing described offline play up to 100 ft.)
- Modes: **Free-for-all up to 4 players** (last one standing), **Team up to 6 players**, and a **Solo** mode against drones and bosses (added in version 6.3, rebuilt in 7.x).
- Loadouts with a primary and a secondary gun, about 20 named guns in recent versions, power-ups (cooldown device, flash bang), grenades, smoke, supply drops, loot boxes, ranks and a live leaderboard.
- Rated 4.7 from about 3.5K ratings on the US App Store. Large download (over 500 MB) and requires a recent iOS.
- Recent update notes mention "more reliable server connections", clearer messages when servers are busy, and new safety settings to turn off haptics and **hide bright flashes**.
- The listing does **not** explain how hits are detected. Similar apps use either camera person-detection (RealTag: "you shoot other players that are in the camera, and the game detects when you've hit someone") or light signalling with the phone flash (Flash Tag AR, LightClash AR's VizarEngine).

## 2. How the gameplay works (understanding, not confirmed internals)

1. Players create or join a room. 2. Each phone shows the rear camera with a crosshair. 3. Players physically move, take cover and aim their phones at each other. 4. A hit is registered when an opponent is in the crosshair when firing. 5. Health drops; at zero the player is eliminated or respawns depending on mode. Strategy comes from real movement, cover and teamwork, which reviewers single out as the fun part.

## 3. What players report

Positive (App Store reviews):
- "Very fun with a group of friends", real-time strategy, "quite addicting".

Negative or requested (user reports, not confirmed bugs):
- Wanted a **solo practice mode** (later added by the developer).
- Wanted to play with **fewer than 4 players** (2 or 3).
- Wanted **more guns**, a full-auto rifle, aim-down-sights, a **sniper**, and gun skins; said crates had too few power-ups.
- One reviewer preferred a rival game and complained about slow updates.
- The developer's own update notes acknowledge **server connection reliability** issues and the need for **flash/haptic safety settings**.

Common complaints across hardware-free AR laser tag apps (from comparable listings):
- **Covering the phone** makes a player "invisible" in flash-based apps ("no hand shield" rule needed).
- **iPhone-only** support and limited device compatibility.
- Seizure risk from flashing lights.

We did **not** find public, verifiable reports of delayed hit registration, lost rewards or login failures for Light Wars AR specifically, so we do not claim them. They are still treated below as general risks for this kind of game.

## 4. Technical limitations of the approach (general, confirmed by platform docs)

- Browsers cannot read another phone's position precisely. AR "anchors" shared between phones need native ARKit/ARCore features that are not available in mobile browsers.
- WebXR `immersive-ar` (floor and wall detection, depth, light estimation) exists only in some Android Chrome builds and is not available in iPhone Safari, so it cannot be the base of a game every player can join.
- Peer-to-peer (WebRTC) connections can fail on strict mobile networks without a relay (TURN) server (PeerJS docs).
- Static free hosts (GitHub Pages, Cloudflare Pages) cannot run a game server.

## 5. What MAZAB AR SHOOTING does better

| Area | Reference game | MAZAB AR SHOOTING |
| --- | --- | --- |
| Install | App store download, iOS-focused, 500+ MB | Opens in any modern phone browser from a link; about 3 MB plus a 5 MB AI model on first match |
| Platforms | iPhone (listing) | Android and iPhone browsers, plus desktop |
| Player count | 4 (FFA), 6 (team) | No hard-coded limit; tested with 15 in one room |
| Small groups | Requested 2–3 player games | 2-player duels work; a person in the crosshair counts even without colour |
| Who was hit | Not documented | On-device AI person detection plus a colour tag on each player; the crosshair shows the target's name before you fire |
| Hand-shield exploit | Present in flash-based apps | Not possible: detection looks at the whole person, not a phone light |
| Cheating | Not documented | Host decides all damage, health and scores; fire rate, ammo and reloads enforced; duplicate shots ignored |
| Reliability | Server issues acknowledged | Automatic reconnection (30 s), heartbeats, disconnected players kept for 90 s, connection indicator |
| Safety | Flash toggle added later | "Reduce bright flashes" setting and play-safety guidance from the start |
| Solo | Added later | Survival (waves and bosses) and Practice from day one |
| Weapons | Request for sniper and full-auto | 6 weapons including a rapid-fire laser and a rail sniper |
| Rewards | Loot boxes | XP, levels and weapon unlocks, saved once per match id so they are never lost or doubled |

## Sources

- Light Wars AR, Apple App Store: https://apps.apple.com/us/app/light-wars-ar/id6508168951
- Flash Tag AR, Apple App Store: https://apps.apple.com/us/app/flash-tag-ar/id1343499972
- LightClash AR, Apple App Store: https://apps.apple.com/ca/app/lightclash-ar/id1593162980
- RealTag, Apple App Store: https://apps.apple.com/us/app/realtag/id1493334505
- PeerJS documentation (signalling, NAT/TURN): https://peerjs.com/docs
