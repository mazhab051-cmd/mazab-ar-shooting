# Put MAZAB AR SHOOTING online for free

The game is a set of plain files (no build step, no server to run). Any free static host works, as long as it serves the site over **https://** (phones only allow the camera on secure pages). Two easy options are below. Neither needs a credit card.

## Option A: GitHub Pages (recommended)

1. Create a free account at **github.com**.
2. Click **+** (top right) → **New repository**. Name it `mazab-ar-shooting`, choose **Public**, tick **Add a README file**, click **Create repository**.
3. In the new repository click **Add file** → **Upload files**.
4. Unzip `MAZAB_AR_SHOOTING.zip` on your computer. Open the `MAZAB_AR_SHOOTING` folder, select **everything inside it** (index.html, css, js, vendor, fonts, img, docs, tests, manifest.webmanifest…) and drag it into the upload area. Wait until every file is listed, then click **Commit changes**.
   - `index.html` must be at the top level of the repository, not inside a sub-folder.
5. Go to **Settings** → **Pages**. Under **Build and deployment**, set **Source** to *Deploy from a branch*, **Branch** to `main` and folder `/ (root)`, click **Save**.
6. Wait 1–2 minutes and refresh. GitHub shows your address, e.g. `https://yourname.github.io/mazab-ar-shooting/`. Open it on your phone.

To update later: **Add file → Upload files** again with the changed files.

Free limits (GitHub docs): published sites up to 1 GB; soft bandwidth limit of 100 GB a month; deployments time out after 10 minutes; GitHub Pages is not for commercial sites. The game is about 3 MB, so 100 GB is roughly 30,000 first-time visits a month (browsers cache files after that).

## Option B: Cloudflare Pages (drag and drop)

1. Create a free account at **dash.cloudflare.com**.
2. Go to **Workers & Pages** → **Create** → **Pages** → **Upload assets** (Direct Upload).
3. Name the project, then drag in the **MAZAB_AR_SHOOTING** folder. Click **Deploy site**.
4. Your address will look like `https://mazab-ar-shooting.pages.dev`.

Free limits (Cloudflare docs): up to 20,000 files per site; 25 MiB maximum per file; 500 deploys per month. The game has about 30 files, and the largest is 1.5 MB.

## Services the game uses at play time (all free, nothing to set up)

| Service | What for | Limits / notes |
| --- | --- | --- |
| PeerJS Cloud (`0.peerjs.com`) | Introduces the phones in a room to each other. After that, game data flows directly between phones | Free, no account. Shared service with no uptime guarantee: if it is down, rooms cannot be created or joined (solo modes still work). You can run your own PeerServer later (`npm install peer`) |
| Google STUN | Lets phones find each other through home routers | Free; built into PeerJS |
| Google Cloud Storage (`storage.googleapis.com/tfjs-models`) | Downloads the 5 MB AI person-detection model the first time a phone joins a match | Free public download; cached afterwards |

## Optional: relay server for strict mobile networks

Peer-to-peer works on almost all home and office Wi-Fi. On some mobile-data networks (symmetric NAT), two phones cannot connect directly and need a **TURN relay**. Free TURN tiers exist (for example Metered "Open Relay" with a free monthly allowance, which needs a free sign-up). To use one, add this line to `index.html` just before `<script type="module" src="js/main.js">`:

```html
<script>window.MAZAB_ICE_SERVERS = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'turn:YOUR-TURN-HOST:443', username: 'USER', credential: 'PASS' }];</script>
```

Simplest alternative: have everyone in the room join the same Wi-Fi.

## Optional: host the AI model yourself

To avoid depending on Google for the model, download the COCO-SSD model files (`model.json` plus its shard files), put them in a folder such as `model/`, and add:

```html
<script>window.MAZAB_MODEL_URL = 'model/model.json';</script>
```

The game then loads the full MobileNet v2 variant from that address. The default lite model is faster on phones.

## Run it on your own computer

Any local web server works (the camera is allowed on `localhost`):

```
cd MAZAB_AR_SHOOTING
python3 -m http.server 8000
```

Open `http://localhost:8000`. To try multiplayer in one browser, open two tabs with `?net=local&slot=a` and `?net=local&slot=b` added to the address (same-browser test mode).

No environment variables or secrets are needed. Optional page settings are `window.MAZAB_ICE_SERVERS` and `window.MAZAB_MODEL_URL` (above).
