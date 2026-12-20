# Troubleshooting

**Camera does not start / black background**
- The page must open over `https://` (GitHub Pages and Cloudflare Pages do this) or on `localhost`.
- Allow camera access: tap the lock or settings icon next to the address bar → Camera → Allow, then reload.
- Close other apps using the camera.
- Settings → Device check shows what your browser supports.

**Aiming does not follow the phone**
- iPhone: tap "Enable camera and detector" (lobby) or start a solo game, then tap **Allow** on the motion prompt. If you tapped Don't Allow, close the tab and reopen the game.
- You can always drag on the screen to aim. Tap the re-centre button (top right) to set "forward" again.

**"No room with that code"**
- Check the 6 characters (letters and numbers, no O/0 or I/1 confusion: the game never uses O, 0, I or 1).
- The host must keep the game open on the lobby screen. If the host's screen locks or they leave, the room closes.

**Players can't connect, or join takes long then fails**
- Put everyone on the same Wi-Fi. Some mobile-data networks block direct phone-to-phone connections; see "relay server" in HOSTING.md.
- The free PeerJS matchmaking service may be busy; wait a minute and retry.

**Shots don't hit anyone**
- The crosshair turns red and shows a name when a player is in your sights. If it shows nothing, the detector can't see a full person: step back so their upper body is in view and make sure there's enough light.
- If the label says "Colour · not in room", that player's top doesn't match their tag colour. Pick a colour in the lobby that matches what they are wearing.
- Wear strong, plain colours. Avoid grey, black, white and patterned tops, and don't give two players similar colours.
- Each weapon has a range: the sniper reaches far, the cannon and plasma only close.

**Game is slow or the phone gets hot**
- Settings → Graphics quality → Low. Auto quality also lowers itself when frames are slow.
- Close other apps; keep the phone charged.

**Progress lost**
- Progress is saved in your browser. Private/incognito mode and clearing site data remove it. Use Profile → Copy backup code to keep a copy, and Restore from code on a new phone.
