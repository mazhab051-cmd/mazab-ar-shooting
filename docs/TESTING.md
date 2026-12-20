# Testing and bug report

Tests were run on 20 December 2026 in headless Google Chrome with a simulated camera (Chrome's fake video device), software WebGL, and a 390×844 phone viewport. They also ran at 1280×800 (desktop) and 844×390 (phone held sideways). Multiplayer was tested with the built-in same-browser transport (`?net=local`), which runs the same host and client code as the PeerJS transport. The real AI detector was tested by loading COCO-SSD in the browser. In the scripted matches, a stand-in detector reported a person at the crosshair, because a fake camera cannot show a real person.

## How to run

```
node --test tests/server.test.mjs          # 20 rules-engine tests (no browser needed)
python3 -m http.server 8765                # then, in another terminal:
python3 tests/e2e/multiplayer.py           # full 2-player match (needs: pip install playwright)
python3 tests/e2e/solo.py                  # practice + results + saved progress
```

## Results against the required test list

| # | Test | How | Result |
| --- | --- | --- | --- |
| 1 | Room creation | Create room from the UI | Pass: 6-character code shown, host badge |
| 2 | Room joining | Second player types the code | Pass: both lobbies show both players |
| 3 | Multiple players joining | 14 extra players join by script | Pass: 15 in room, joined in 0.1 s locally |
| 4 | Player disconnection | Guest tab closed mid-match | Pass: host shows "offline" after 6 s, kept in match |
| 5 | Player reconnection | Same guest reopens and joins | Pass: back in the match, same stats, no duplicate |
| 6 | Shooting | Fire button, keyboard, hold-to-fire | Pass: rate per weapon, ammo, auto-reload |
| 7 | Hit registration | Person at crosshair wearing blue | Pass: host applies damage, hit marker shown |
| 8 | Damage calculation | Unit tests and match | Pass: body and headshot multipliers; 3 pistol hits = 60 |
| 9 | Health sync | Compare host and guest after hits | Pass: identical; also with 20% messages dropped |
| 10 | Scoreboard sync | Kills, deaths, scores on both phones | Pass |
| 11 | Team identification | Team deathmatch, 15 players | Pass: 8/7 balance, no friendly fire, team score |
| 12 | Respawning | Eliminated player | Pass: respawns after the room's time with full health, 2 s shield |
| 13 | Match completion | Score limit and time limit | Pass: correct winner, draw handling, results on all phones |
| 14 | Reward persistence | Reload page after matches | Pass: XP, level, unlocks, stats kept; rewards given once per match |
| 15 | Camera permissions | Granted (fake camera), and a browser with no camera | Pass: camera feed as background; with no camera, clear messages and the virtual arena |
| 16 | Portrait orientation | Phone viewport sideways | Pass: "Turn your phone upright" screen |
| 17 | Screen sizes | 390×844 phone, 1280×800 desktop | Pass: full screen on phone, centred 9:16 column on desktop |
| 18 | Low-end performance | Software rendering on 2 CPU cores, plus frames slowed to ~45 ms | Pass: playable; Auto quality stepped High → Low within 7 s |
| 19 | Network interruptions | 20% random message loss | Pass: phones agree on health and score |
| 20 | Stress | 14 players firing rapid laser for 5 s | Pass: host responsive; about 29 KB/s and 41 messages/s per player |

Also covered by unit tests: invalid input (bad ids, names with HTML, bad weapons, bad shot ids), impostor rejoin, colour clashes, host-only settings and start, settings clamping, fire rate, empty magazine, reload timing, duplicate shots, rate limiting, timeouts, a player leaving a 2-player match, and a 60-player simulated match.

## Not tested here (needs real devices)

- Real people in front of a real phone camera: detection accuracy at different distances, lighting and clothing colours. The colour reader was checked on synthetic images (blue and red tops read correctly, grey read as "no colour").
- iPhone Safari motion-sensor permission, and Android Chrome on a real phone.
- PeerJS Cloud over the internet. The sandbox network blocks it, so multiplayer used the same-browser transport, which runs the same room code.
- Battery use and heat in long matches.
- Frame rate on a real low-end Android phone.

Recommended first real test: two phones on the same Wi-Fi. Wear clearly different, strong colours (for example red and blue T-shirts), stand 2–6 m apart in good light, and check that the crosshair label shows the other player's name before firing.

## Bug tracking report

| # | Description | Severity | Root cause | Solution | Retest |
| --- | --- | --- | --- | --- | --- |
| 1 | After an opponent was eliminated, a shot at their colour hit a different player | High | Target fallback "only one opponent left" applied even when a known colour was read | A colour that belongs to someone who cannot be hit is a miss; fallback only for unreadable or unknown colours | Unit test added, pass |
| 2 | Host sent the full room state after every shot (MBs/s with many players) | High | State broadcast after each message | State batched to at most 5/s plus 1/s keep-alive; events batched every 50 ms | Load test: 29 KB/s per player, pass |
| 3 | "Return to lobby" and other hidden buttons still visible | Medium | `.btn { display:flex }` overrode the `hidden` attribute | Global `[hidden] { display:none !important }` | Pass |
| 4 | Lobby showed "------" for up to 1 s after creating or joining | Low | First state arrived before the screen was listening | Rooms remember the latest state; the screen reads it when attached | Pass |
| 5 | A failed rejoin attempt could leave the guest stuck on "Reconnecting" | Medium | Reject handler marked the room closed without telling the screen | Reject now only fails that attempt; the retry loop decides | Pass |
| 6 | Half-open connections left behind after failed join attempts | Low | Connection not closed on timeout | Close on any failed attempt | Pass |
| 7 | iPhone motion permission could be refused | Medium (needs device check) | Permission asked after waiting for the camera, outside the tap | Ask for motion first, straight after the tap | Code review; needs iPhone test |
| 8 | Weapon model too large, covered the fire button | Low | Scale and position tuned for wide screens | Smaller, higher, adapts to screen shape | Screenshots, pass |
| 9 | Explosion ring filled the screen | Low | Ring grew to 7× size | Grows to 4× | Pass |
| 10 | "ELIMINATED" text ran off narrow screens | Low | Fixed 64 px font | Font scales with the game width | Pass |
| 11 | Settings button stretched across the menu | Low | Flex rule overrode button width | Specific rule for icon buttons | Pass |
| 12 | Boss weak spot far too large | Low | Weak-spot radius scaled twice | Same base radius for all drones | Pass |
| 13 | Practice had no target straight ahead | Low | Target positions | Centre target at eye level | Pass |
