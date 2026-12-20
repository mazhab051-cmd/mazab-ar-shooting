// MAZAB AR SHOOTING - camera, motion sensors, compatibility checks and player detection.
//
// How a real-world hit works (no vests, no extra hardware):
// 1. The rear camera shows the room; the crosshair is always the centre of the camera image.
// 2. An on-device AI model (COCO-SSD, TensorFlow.js) finds people in the camera image.
// 3. If a person box covers the crosshair (within the weapon's spread), it is a hit; the top
//    17% of the box counts as a headshot.
// 4. The colour of the person's top (torso area) says WHO it is: every player wears their tag colour.
// The shooter's phone reports this to the room host, which applies damage. Nothing leaves the phone
// except "hit, colour = blue, zone = body"; no images are sent anywhere.

import { TAG_COLORS } from './config.js';

export async function checkSupport() {
  const has = (o, k) => !!o && k in o;
  const out = [];
  const secure = window.isSecureContext;
  out.push({ id: 'https', name: 'Secure page (HTTPS)', ok: secure, need: true, note: secure ? '' : 'Camera only works on https:// pages or localhost.' });
  const cam = !!navigator.mediaDevices?.getUserMedia;
  out.push({ id: 'camera', name: 'Camera access', ok: cam, need: true, note: cam ? '' : 'This browser cannot open the camera. Virtual arena only.' });
  let gl = false, gl2 = false;
  try { const c = document.createElement('canvas'); gl2 = !!c.getContext('webgl2'); gl = gl2 || !!c.getContext('webgl'); } catch { /* */ }
  out.push({ id: 'webgl', name: 'WebGL 3D graphics', ok: gl, need: true, note: gl2 ? 'WebGL 2' : (gl ? 'WebGL 1 (reduced effects)' : 'No 3D support') });
  out.push({ id: 'webgpu', name: 'WebGPU', ok: has(navigator, 'gpu'), need: false, note: has(navigator, 'gpu') ? 'Available (WebGL is used for widest support)' : 'Not available, WebGL used' });
  const motion = typeof DeviceOrientationEvent !== 'undefined';
  out.push({ id: 'motion', name: 'Motion sensors (aim by moving phone)', ok: motion, need: false, note: motion ? '' : 'Drag the screen to aim instead.' });
  let xr = false;
  try { xr = !!navigator.xr && await navigator.xr.isSessionSupported('immersive-ar'); } catch { xr = false; }
  out.push({ id: 'webxr', name: 'WebXR AR (floor detection, 6DoF)', ok: xr, need: false, note: xr ? 'Supported by this browser. This version uses camera-overlay AR on every device so all players get the same game.' : 'Not available here; camera-overlay AR is used (works on all phones)' });
  const rtc = typeof RTCPeerConnection !== 'undefined';
  out.push({ id: 'webrtc', name: 'Peer-to-peer multiplayer (WebRTC)', ok: rtc, need: false, note: rtc ? '' : 'Online rooms unavailable' });
  out.push({ id: 'vibrate', name: 'Vibration', ok: has(navigator, 'vibrate'), need: false, note: has(navigator, 'vibrate') ? '' : 'No haptic feedback (normal on iPhone)' });
  const mem = navigator.deviceMemory, cores = navigator.hardwareConcurrency;
  out.push({ id: 'device', name: 'Device class', ok: true, need: false, note: `${cores || '?'} CPU cores${mem ? `, ${mem} GB memory` : ''}` });
  return out;
}

export function suggestQuality() {
  const mem = navigator.deviceMemory || 4, cores = navigator.hardwareConcurrency || 4;
  const mobile = matchMedia('(pointer:coarse)').matches;
  if (mem <= 2 || cores <= 4) return 'low';
  if (mobile && (mem <= 4 || cores <= 6)) return 'medium';
  return 'high';
}

// ---------------- camera ----------------
export class Camera {
  constructor(video) { this.video = video; this.stream = null; this.facing = 'environment'; }
  async start(facing = this.facing) {
    this.stop();
    this.facing = facing;
    if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('no-camera-api'), { kind: 'unsupported' });
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } }
      });
    } catch (e) {
      const kind = e.name === 'NotAllowedError' || e.name === 'SecurityError' ? 'denied'
        : e.name === 'NotFoundError' || e.name === 'OverconstrainedError' ? 'missing'
        : e.name === 'NotReadableError' ? 'busy' : 'error';
      throw Object.assign(new Error(e.message || kind), { kind });
    }
    this.video.srcObject = this.stream;
    this.video.muted = true;
    this.video.setAttribute('playsinline', '');
    await this.video.play().catch(() => {});
    await new Promise(r => { if (this.video.videoWidth) r(); else this.video.onloadedmetadata = () => r(); setTimeout(r, 3000); });
    return this.stream;
  }
  stop() { this.stream?.getTracks().forEach(t => t.stop()); this.stream = null; this.video.srcObject = null; }
  get ready() { return !!this.stream && this.video.readyState >= 2 && this.video.videoWidth > 0; }
}

// ---------------- motion aiming ----------------
// Phone orientation -> camera rotation (3 degrees of freedom), plus touch/mouse drag as a fallback
// and as fine adjustment. Uses the standard W3C device-orientation conversion.
export class Aim {
  constructor(THREE) {
    this.T = THREE;
    this.q = new THREE.Quaternion();
    this.euler = new THREE.Euler();
    this.qScreen = new THREE.Quaternion();
    this.qFix = new THREE.Quaternion(-Math.sqrt(0.5), 0, 0, Math.sqrt(0.5));
    this.z = new THREE.Vector3(0, 0, 1);
    this.sensor = null;
    this.yawOffset = null;
    this.dragYaw = 0; this.dragPitch = 0;
    this.sens = 1; this.invertY = false;
    this.onOrient = e => { if (e.alpha != null) this.sensor = { a: e.alpha, b: e.beta, g: e.gamma }; };
  }
  async enableSensors() {
    const DOE = window.DeviceOrientationEvent;
    if (!DOE) return false;
    try { if (typeof DOE.requestPermission === 'function') { const r = await DOE.requestPermission(); if (r !== 'granted') return false; } } catch { return false; }
    window.addEventListener('deviceorientation', this.onOrient);
    return true;
  }
  disable() { window.removeEventListener('deviceorientation', this.onOrient); this.sensor = null; }
  recenter() { this.yawOffset = null; this.dragYaw = 0; this.dragPitch = 0; }
  drag(dx, dy) {
    this.dragYaw -= dx * 0.004 * this.sens;
    this.dragPitch -= dy * 0.004 * this.sens * (this.invertY ? -1 : 1);
    this.dragPitch = Math.max(-1.4, Math.min(1.4, this.dragPitch));
  }
  // Writes the aim into a THREE camera.
  apply(camera) {
    const T = this.T;
    if (this.sensor) {
      const d = Math.PI / 180, s = this.sensor;
      const orient = (screen.orientation?.angle ?? window.orientation ?? 0) * d;
      this.euler.set(s.b * d, s.a * d, -s.g * d, 'YXZ');
      this.q.setFromEuler(this.euler).multiply(this.qFix).multiply(this.qScreen.setFromAxisAngle(this.z, -orient));
      const e = new T.Euler().setFromQuaternion(this.q, 'YXZ');
      if (this.yawOffset === null) this.yawOffset = e.y; // "forward" = where the phone pointed at start
      const yaw = new T.Quaternion().setFromAxisAngle(new T.Vector3(0, 1, 0), -this.yawOffset + this.dragYaw);
      camera.quaternion.copy(yaw.multiply(this.q));
    } else {
      camera.quaternion.setFromEuler(new T.Euler(this.dragPitch, this.dragYaw, 0, 'YXZ'));
    }
  }
}

// ---------------- person detection ----------------
function loadScript(src) {
  return new Promise((res, rej) => {
    if ([...document.scripts].some(s => s.src.endsWith(src))) return res();
    const s = document.createElement('script'); s.src = src; s.async = true;
    s.onload = res; s.onerror = () => rej(new Error('script ' + src)); document.head.appendChild(s);
  });
}

export class PersonDetector {
  constructor() { this.model = null; this.loading = null; this.last = { t: 0, persons: [] }; this.busy = false; this.canvas = document.createElement('canvas'); this.canvas.width = this.canvas.height = 48; this.ctx2 = this.canvas.getContext('2d', { willReadFrequently: true }); }
  load(onStage = () => {}) {
    // Tests can inject a fake detector: window.__MAZAB_FAKE_DETECTOR = (video) => [{bbox:[x,y,w,h], score, color}]
    if (window.__MAZAB_FAKE_DETECTOR) { this.model = { fake: true }; return Promise.resolve(true); }
    if (this.model) return Promise.resolve(true);
    this.loading ||= (async () => {
      onStage('Loading AI engine…', 0.2);
      await loadScript('vendor/tf.min.js');
      onStage('Loading player detector…', 0.5);
      await loadScript('vendor/coco-ssd.min.js');
      onStage('Downloading detection model…', 0.7);
      // window.MAZAB_MODEL_URL lets you self-host the model (see docs/HOSTING.md).
      this.model = await window.cocoSsd.load(window.MAZAB_MODEL_URL ? { base: 'mobilenet_v2', modelUrl: window.MAZAB_MODEL_URL } : { base: 'lite_mobilenet_v2' });
      onStage('Detector ready', 1);
      return true;
    })().catch(e => { this.loading = null; throw e; });
    return this.loading;
  }
  get ready() { return !!this.model; }

  async detect(video) {
    if (!this.model || this.busy || !video.videoWidth) return this.last.persons;
    this.busy = true;
    try {
      let persons;
      if (this.model.fake) persons = window.__MAZAB_FAKE_DETECTOR(video) || [];
      else persons = (await this.model.detect(video, 6, 0.45)).filter(d => d.class === 'person');
      for (const p of persons) if (p.color === undefined) p.color = this.colorOf(video, p.bbox);
      this.last = { t: performance.now(), persons };
      return persons;
    } finally { this.busy = false; }
  }

  // Which tag colour is this person wearing? Looks at the chest area of their box.
  colorOf(video, [x, y, w, h]) {
    const vw = video.videoWidth, vh = video.videoHeight;
    const sx = Math.max(0, x + w * 0.28), sy = Math.max(0, y + h * 0.22);
    const sw = Math.min(vw - sx, w * 0.44), sh = Math.min(vh - sy, h * 0.33);
    if (sw < 4 || sh < 4) return null;
    const c = this.ctx2;
    c.drawImage(video, sx, sy, sw, sh, 0, 0, 48, 48);
    const px = c.getImageData(0, 0, 48, 48).data;
    const votes = new Map(); let n = 0;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] / 255, g = px[i + 1] / 255, b = px[i + 2] / 255;
      const mx = Math.max(r, g, b), mn = Math.min(r, g, b), dlt = mx - mn;
      n++;
      if (mx < 0.22 || dlt / (mx || 1) < 0.38) continue; // too dark or too grey
      let hue = mx === r ? ((g - b) / dlt) % 6 : mx === g ? (b - r) / dlt + 2 : (r - g) / dlt + 4;
      hue = (hue * 60 + 360) % 360;
      let best = null, bd = 99;
      for (const tc of TAG_COLORS) { const dd = Math.min(Math.abs(hue - tc.hue), 360 - Math.abs(hue - tc.hue)); if (dd < bd) { bd = dd; best = tc.id; } }
      if (bd <= 22) votes.set(best, (votes.get(best) || 0) + 1);
    }
    let top = null, tv = 0;
    for (const [k, v] of votes) if (v > tv) { tv = v; top = k; }
    return tv / n >= 0.14 ? top : null;
  }
}

// Is there a person under the crosshair? Works in camera-image pixels; the crosshair is the
// image centre because the video fills the screen with object-fit: cover (centre stays centre).
export function personAtCrosshair(persons, video, weapon) {
  const vw = video.videoWidth, vh = video.videoHeight;
  if (!vw || !persons?.length) return null;
  const cx = vw / 2, cy = vh / 2, tol = weapon.spread * Math.min(vw, vh);
  let best = null;
  for (const p of persons) {
    const [x, y, w, h] = p.bbox;
    if (h / vh < weapon.minBox) continue; // too far away for this weapon
    const inX = cx >= x - tol && cx <= x + w + tol, inY = cy >= y - tol && cy <= y + h + tol;
    if (!inX || !inY) continue;
    const dist = Math.hypot(cx - (x + w / 2), cy - (y + h / 2)) / Math.max(w, h);
    if (!best || dist < best.dist) best = { p, dist, zone: cy < y + h * 0.17 ? 'head' : 'body' };
  }
  return best && { bbox: best.p.bbox, score: best.p.score, color: best.p.color ?? null, zone: best.zone };
}
