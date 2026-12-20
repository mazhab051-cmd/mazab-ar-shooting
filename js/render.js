// MAZAB AR SHOOTING - 3D rendering, weapons, effects and physics (Three.js / WebGL).
// The live camera image is drawn as the scene background, so glow (bloom) and 3D objects sit
// on top of the real room. Without a camera, a virtual neon arena is shown instead.

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { WEAPONS, weaponById } from './config.js';

export { THREE };
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);
export const FLOOR_Y = -1.35; // phone held at chest height, floor ~1.35 m below

const QUALITY = {
  low: { pr: 0.75, bloom: false, shadows: false, particles: 400, smoke: 40, debris: 6 },
  medium: { pr: 1, bloom: true, bloomRes: 0.5, shadows: false, particles: 900, smoke: 80, debris: 10 },
  high: { pr: 2, bloom: true, bloomRes: 0.6, shadows: true, particles: 1600, smoke: 140, debris: 16 }
};

// ---------------- tiny physics engine ----------------
// Spheres with velocity, gravity, drag and bouncing on the floor plane; swept-sphere tests for
// fast projectiles so they never tunnel through a target between frames.
export class Physics {
  constructor() { this.bodies = []; this.gravity = -9.8; }
  add(b) { Object.assign(b, { vel: b.vel || V(), r: b.r ?? 0.1, bounce: b.bounce ?? 0.35, drag: b.drag ?? 0.02, g: b.g ?? 1, spin: b.spin || V() }); this.bodies.push(b); return b; }
  remove(b) { const i = this.bodies.indexOf(b); if (i >= 0) this.bodies.splice(i, 1); }
  step(dt) {
    for (const b of this.bodies) {
      b.prev = b.prev || V(); b.prev.copy(b.obj.position);
      b.vel.y += this.gravity * b.g * dt;
      b.vel.multiplyScalar(1 - b.drag * dt * 60 * 0.016);
      b.obj.position.addScaledVector(b.vel, dt);
      b.obj.rotation.x += b.spin.x * dt; b.obj.rotation.y += b.spin.y * dt; b.obj.rotation.z += b.spin.z * dt;
      if (b.obj.position.y - b.r < FLOOR_Y) {
        b.obj.position.y = FLOOR_Y + b.r;
        if (b.onFloor?.(b)) continue;
        b.vel.y = -b.vel.y * b.bounce; b.vel.x *= 0.7; b.vel.z *= 0.7; b.spin.multiplyScalar(0.6);
      }
    }
  }
}
// Closest approach of segment p0->p1 to sphere centre c (radius r)
export function segmentHitsSphere(p0, p1, c, r) {
  const d = V().subVectors(p1, p0), f = V().subVectors(p0, c);
  const a = d.dot(d); if (a < 1e-9) return f.length() <= r;
  const t = Math.max(0, Math.min(1, -f.dot(d) / a));
  return V().copy(p0).addScaledVector(d, t).distanceTo(c) <= r;
}

// ---------------- procedural textures ----------------
function glowTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.25, 'rgba(255,255,255,0.8)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
function smokeTexture() {
  const c = document.createElement('canvas'); c.width = c.height = 64;
  const g = c.getContext('2d');
  for (let i = 0; i < 18; i++) {
    const x = 32 + rnd(-10, 10), y = 32 + rnd(-10, 10), r = rnd(10, 22);
    const gr = g.createRadialGradient(x, y, 0, x, y, r);
    gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
  }
  return new THREE.CanvasTexture(c);
}

// ---------------- particle system (one draw call) ----------------
class Particles {
  constructor(max, tex, blending, scene) {
    this.max = max; this.n = 0;
    this.p = []; // {pos, vel, life, max, size, color, g, grow}
    const geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(max * 3); this.col = new Float32Array(max * 3); this.siz = new Float32Array(max); this.alp = new Float32Array(max);
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('size', new THREE.BufferAttribute(this.siz, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('alpha', new THREE.BufferAttribute(this.alp, 1).setUsage(THREE.DynamicDrawUsage));
    const mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: tex }, scale: { value: 600 } },
      vertexShader: `attribute float size; attribute float alpha; varying vec3 vC; varying float vA; uniform float scale;
        void main(){ vC=color; vA=alpha; vec4 mv=modelViewMatrix*vec4(position,1.0); gl_PointSize=size*scale/max(0.1,-mv.z); gl_Position=projectionMatrix*mv; }`,
      fragmentShader: `uniform sampler2D map; varying vec3 vC; varying float vA;
        void main(){ vec4 t=texture2D(map,gl_PointCoord); gl_FragColor=vec4(vC*t.rgb, t.a*vA); }`,
      blending, transparent: true, depthWrite: false, vertexColors: true
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }
  emit(o) {
    if (this.p.length >= this.max) this.p.shift();
    this.p.push({ pos: o.pos.clone(), vel: o.vel || V(), life: 0, max: o.life || 0.6, size: o.size || 0.1, color: new THREE.Color(o.color || '#fff'), g: o.g ?? 0, grow: o.grow ?? 0, fade: o.fade ?? 1, drag: o.drag ?? 0.02 });
  }
  update(dt) {
    const keep = [];
    for (const q of this.p) {
      q.life += dt; if (q.life >= q.max) continue;
      q.vel.y += q.g * dt; q.vel.multiplyScalar(1 - q.drag); q.pos.addScaledVector(q.vel, dt); q.size += q.grow * dt;
      keep.push(q);
    }
    this.p = keep;
    const n = Math.min(keep.length, this.max);
    for (let i = 0; i < n; i++) {
      const q = keep[i], k = q.life / q.max;
      this.pos.set([q.pos.x, q.pos.y, q.pos.z], i * 3);
      this.col.set([q.color.r, q.color.g, q.color.b], i * 3);
      this.siz[i] = q.size; this.alp[i] = (1 - k) ** q.fade;
    }
    const g = this.points.geometry; g.setDrawRange(0, n);
    for (const a of ['position', 'color', 'size', 'alpha']) g.attributes[a].needsUpdate = true;
  }
  clear() { this.p = []; }
}

// ---------------- weapon models ----------------
function mats(accent) {
  return {
    body: new THREE.MeshStandardMaterial({ color: '#141821', metalness: 0.8, roughness: 0.38, envMapIntensity: 0.6 }),
    plate: new THREE.MeshStandardMaterial({ color: '#2c3342', metalness: 0.75, roughness: 0.35, envMapIntensity: 0.7 }),
    grip: new THREE.MeshStandardMaterial({ color: '#0d0f14', metalness: 0.2, roughness: 0.8 }),
    glow: new THREE.MeshBasicMaterial({ color: new THREE.Color(accent).multiplyScalar(2.2), toneMapped: false }),
    glass: new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 1.6, metalness: 0.1, roughness: 0.1, transparent: true, opacity: 0.85 })
  };
}
function box(w, h, d, m, x = 0, y = 0, z = 0) { const o = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m); o.position.set(x, y, z); return o; }
function cyl(r1, r2, len, m, x = 0, y = 0, z = 0, seg = 16) { const o = new THREE.Mesh(new THREE.CylinderGeometry(r1, r2, len, seg), m); o.rotation.x = Math.PI / 2; o.position.set(x, y, z); return o; }

export function buildGun(w) {
  const g = new THREE.Group(), m = mats(w.color);
  const add = (...o) => o.forEach(x => g.add(x));
  let muzzleZ = -0.3;
  switch (w.id) {
    case 'pistol':
      add(box(0.07, 0.09, 0.3, m.body, 0, 0, -0.08), box(0.075, 0.03, 0.26, m.plate, 0, 0.055, -0.08), box(0.012, 0.012, 0.24, m.glow, 0.039, 0.01, -0.08),
        box(0.06, 0.15, 0.07, m.grip, 0, -0.11, 0.03), cyl(0.022, 0.026, 0.08, m.plate, 0, 0.01, -0.27), cyl(0.016, 0.016, 0.02, m.glow, 0, 0.01, -0.31));
      muzzleZ = -0.33; break;
    case 'rifle':
      add(box(0.08, 0.1, 0.55, m.body, 0, 0, -0.15), box(0.085, 0.035, 0.45, m.plate, 0, 0.065, -0.17), box(0.012, 0.012, 0.42, m.glow, 0.043, 0.0, -0.16),
        box(0.012, 0.012, 0.42, m.glow, -0.043, 0.0, -0.16), box(0.06, 0.14, 0.06, m.grip, 0, -0.11, 0.0), box(0.05, 0.12, 0.07, m.plate, 0, -0.09, -0.2),
        box(0.06, 0.08, 0.2, m.body, 0, -0.01, 0.2), cyl(0.025, 0.028, 0.2, m.plate, 0, 0.01, -0.5), cyl(0.018, 0.018, 0.03, m.glow, 0, 0.01, -0.6),
        box(0.03, 0.03, 0.1, m.plate, 0, 0.1, -0.12));
      muzzleZ = -0.62; break;
    case 'plasma': {
      add(box(0.1, 0.11, 0.42, m.body, 0, 0, -0.12), box(0.06, 0.15, 0.07, m.grip, 0, -0.12, 0.03), cyl(0.045, 0.035, 0.16, m.plate, 0, 0.01, -0.4),
        cyl(0.028, 0.028, 0.03, m.glow, 0, 0.01, -0.49));
      const core = new THREE.Mesh(new THREE.SphereGeometry(0.06, 24, 16), m.glass); core.position.set(0, 0.08, -0.1); g.add(core); g.userData.spin = core;
      for (const a of [0, 1, 2]) { const r = new THREE.Mesh(new THREE.TorusGeometry(0.07, 0.008, 8, 24), m.glow); r.position.set(0, 0.08, -0.1); r.rotation.y = a * 1.05; g.add(r); }
      muzzleZ = -0.51; break;
    }
    case 'rapid': {
      add(box(0.09, 0.1, 0.38, m.body, 0, 0, -0.1), box(0.06, 0.14, 0.06, m.grip, 0, -0.11, 0.02), box(0.1, 0.04, 0.3, m.plate, 0, 0.065, -0.1));
      const barrels = new THREE.Group(); barrels.position.set(0, 0.0, -0.38);
      for (let i = 0; i < 3; i++) { const a = i * Math.PI * 2 / 3; barrels.add(cyl(0.012, 0.012, 0.26, m.plate, Math.cos(a) * 0.025, Math.sin(a) * 0.025, 0)); }
      barrels.add(cyl(0.05, 0.05, 0.02, m.glow, 0, 0, -0.1)); g.add(barrels); g.userData.spin = barrels;
      muzzleZ = -0.53; break;
    }
    case 'sniper':
      add(box(0.07, 0.09, 0.6, m.body, 0, 0, -0.12), box(0.06, 0.14, 0.06, m.grip, 0, -0.11, 0.02), box(0.05, 0.09, 0.22, m.body, 0, -0.01, 0.27),
        cyl(0.016, 0.02, 0.45, m.plate, 0, 0.01, -0.62), cyl(0.012, 0.012, 0.03, m.glow, 0, 0.01, -0.86), cyl(0.028, 0.028, 0.24, m.plate, 0, 0.1, -0.12),
        cyl(0.022, 0.022, 0.01, m.glass, 0, 0.1, -0.245), box(0.01, 0.01, 0.5, m.glow, 0.036, 0.0, -0.12));
      muzzleZ = -0.88; break;
    case 'cannon': {
      add(box(0.14, 0.14, 0.5, m.body, 0, 0, -0.12), box(0.07, 0.15, 0.07, m.grip, 0, -0.13, 0.05), cyl(0.07, 0.06, 0.32, m.plate, 0, 0.02, -0.45),
        cyl(0.05, 0.05, 0.03, m.glow, 0, 0.02, -0.62));
      const drum = cyl(0.08, 0.08, 0.14, m.plate, 0, 0.0, -0.05); drum.rotation.set(0, 0, Math.PI / 2); g.add(drum);
      for (const z of [-0.2, -0.3, -0.4]) g.add(new THREE.Mesh(new THREE.TorusGeometry(0.072, 0.008, 8, 24), m.glow)).position.set(0, 0.02, z);
      muzzleZ = -0.64; break;
    }
  }
  const muzzle = new THREE.Object3D(); muzzle.position.set(0, 0.01, muzzleZ); g.add(muzzle);
  g.userData.muzzle = muzzle;
  g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.renderOrder = 10; } });
  return g;
}

// ---------------- drones ----------------
let droneGeo = null;
function droneParts() {
  if (droneGeo) return droneGeo;
  droneGeo = {
    core: new THREE.SphereGeometry(0.22, 24, 16), eye: new THREE.SphereGeometry(0.085, 16, 12),
    ring: new THREE.TorusGeometry(0.3, 0.02, 8, 32), arm: new THREE.BoxGeometry(0.5, 0.03, 0.05),
    rotor: new THREE.CylinderGeometry(0.11, 0.11, 0.01, 20), thr: new THREE.SphereGeometry(0.06, 12, 8)
  };
  return droneGeo;
}
export function buildDrone(color = '#ff3355', scale = 1) {
  const p = droneParts(), g = new THREE.Group();
  const body = new THREE.MeshStandardMaterial({ color: '#2a2f3a', metalness: 0.9, roughness: 0.28 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2.4), toneMapped: false });
  const core = new THREE.Mesh(p.core, body); core.castShadow = true; g.add(core);
  const eye = new THREE.Mesh(p.eye, glow); eye.position.set(0, 0.02, 0.18); g.add(eye);
  const ring = new THREE.Mesh(p.ring, glow); ring.rotation.x = Math.PI / 2; g.add(ring);
  const rotors = [];
  for (const a of [0, Math.PI / 2]) { const arm = new THREE.Mesh(p.arm, body); arm.rotation.y = a + Math.PI / 4; arm.position.y = 0.05; g.add(arm); }
  for (const [x, z] of [[0.18, 0.18], [-0.18, 0.18], [0.18, -0.18], [-0.18, -0.18]]) {
    const r = new THREE.Mesh(p.rotor, new THREE.MeshBasicMaterial({ color: '#9fb4ff', transparent: true, opacity: 0.35 })); r.position.set(x, 0.08, z); g.add(r); rotors.push(r);
  }
  const thr = new THREE.Mesh(p.thr, glow); thr.position.y = -0.2; thr.scale.set(1, 0.5, 1); g.add(thr);
  // health bar
  const hbBg = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 0.05), new THREE.MeshBasicMaterial({ color: '#000', transparent: true, opacity: 0.55, depthTest: false }));
  const hb = new THREE.Mesh(new THREE.PlaneGeometry(0.48, 0.035), new THREE.MeshBasicMaterial({ color: '#3cff8f', depthTest: false, toneMapped: false }));
  hb.position.z = 0.001; hbBg.add(hb); hbBg.position.y = 0.45; hbBg.renderOrder = 20; hb.renderOrder = 21; g.add(hbBg);
  g.scale.setScalar(scale);
  g.userData = { eye, rotors, hb, hbBg, glow };
  return g;
}

// ---------------- the stage ----------------
export class Stage {
  constructor(canvas, { quality = 'high', video = null } = {}) {
    this.canvas = canvas;
    this.video = video;
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance', preserveDrawingBuffer: !!window.__MAZAB_TEST });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(62, 9 / 16, 0.03, 200);
    this.scene.add(this.camera);
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.hemi = new THREE.HemisphereLight('#b8d8ff', '#202030', 0.8); this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#ffffff', 1.6); this.sun.position.set(3, 6, 2); this.sun.shadow.mapSize.set(1024, 1024);
    Object.assign(this.sun.shadow.camera, { left: -12, right: 12, top: 12, bottom: -12, near: 0.5, far: 30 });
    this.scene.add(this.sun);
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(60, 60), new THREE.ShadowMaterial({ opacity: 0.35 }));
    this.floor.rotation.x = -Math.PI / 2; this.floor.position.y = FLOOR_Y; this.floor.receiveShadow = true; this.scene.add(this.floor);
    this.arena = this.buildArena(); this.arena.visible = false; this.scene.add(this.arena);
    this.arenaFog = new THREE.FogExp2('#0a0618', 0.022);
    this.physics = new Physics();
    this.glowTex = glowTexture(); this.smokeTex = smokeTexture();
    this.fx = []; this.lights = []; this.shake = 0; this.recoil = 0; this.sway = V();
    this.view = new THREE.Group(); this.camera.add(this.view);
    this.guns = {};
    this.flash = new THREE.PointLight('#ffffff', 0, 4, 2); this.view.add(this.flash);
    this.muzzleSprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: '#fff', blending: THREE.AdditiveBlending, depthTest: false, transparent: true, opacity: 0 }));
    this.muzzleSprite.renderOrder = 30; this.muzzleSprite.scale.setScalar(0.25); this.view.add(this.muzzleSprite);
    this.leftHand = false;
    this.setQuality(quality);
    this.resize();
    this.ro = new ResizeObserver(() => this.resize()); this.ro.observe(canvas.parentElement || canvas);
  }

  buildArena() {
    const g = new THREE.Group();
    const grid = new THREE.GridHelper(80, 80, '#ff3fd0', '#2a2f6a'); grid.position.y = FLOOR_Y + 0.001; g.add(grid);
    const sky = new THREE.Mesh(new THREE.SphereGeometry(90, 32, 16), new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false,
      vertexShader: 'varying vec3 p; void main(){ p=normalize(position); gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
      fragmentShader: 'varying vec3 p; void main(){ float h=p.y; vec3 c=mix(vec3(0.02,0.02,0.07), vec3(0.16,0.03,0.25), smoothstep(-0.1,0.35,h)); c=mix(c, vec3(0.01,0.01,0.03), smoothstep(0.35,1.0,h)); c+=vec3(0.9,0.2,0.7)*exp(-abs(h)*18.0)*0.5; gl_FragColor=vec4(c,1.0);}'
    }));
    g.add(sky);
    const sg = new THREE.BufferGeometry(), pts = [];
    for (let i = 0; i < 600; i++) { const v = V(rnd(-1, 1), rnd(0.05, 1), rnd(-1, 1)).normalize().multiplyScalar(85); pts.push(v.x, v.y, v.z); }
    sg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: '#9fb4ff', size: 0.25, fog: false })));
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2, r = rnd(32, 46), h = rnd(6, 18);
      const b = new THREE.Mesh(new THREE.BoxGeometry(rnd(2, 4), h, rnd(2, 4)), new THREE.MeshStandardMaterial({ color: '#06070f', metalness: 0.2, roughness: 0.9, envMapIntensity: 0.1 }));
      b.position.set(Math.cos(a) * r, FLOOR_Y + h / 2, Math.sin(a) * r); g.add(b);
      const e = new THREE.Mesh(new THREE.BoxGeometry(0.08, h * 0.9, 0.08), new THREE.MeshBasicMaterial({ color: new THREE.Color(i % 2 ? '#2fe0ff' : '#ff3fd0').multiplyScalar(2), toneMapped: false }));
      e.position.copy(b.position).add(V(0, 0, 0)); e.position.x += 1; g.add(e);
    }
    return g;
  }

  setQuality(q) {
    this.qName = q;
    const Q = this.Q = QUALITY[q] || QUALITY.medium;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, Q.pr));
    this.renderer.shadowMap.enabled = Q.shadows; this.sun.castShadow = Q.shadows;
    if (this.sparks) { this.scene.remove(this.sparks.points); this.scene.remove(this.smoke.points); }
    this.sparks = new Particles(Q.particles, this.glowTex, THREE.AdditiveBlending, this.scene);
    this.smoke = new Particles(Q.smoke, this.smokeTex, THREE.NormalBlending, this.scene);
    this.composer = null;
    if (Q.bloom) {
      const size = this.renderer.getSize(new THREE.Vector2());
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x * Q.bloomRes, size.y * Q.bloomRes), 0.85, 0.5, 0.82);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }
    this.resize();
  }

  setBackground(mode) {
    // mode: 'camera' (live video behind 3D) or 'arena' (virtual neon arena)
    this.bgMode = mode;
    if (mode === 'camera' && this.video) {
      this.videoTex = new THREE.VideoTexture(this.video);
      this.videoTex.colorSpace = THREE.SRGBColorSpace;
      this.scene.background = this.videoTex;
      this.arena.visible = false; this.floor.visible = true; this.scene.fog = null;
      this.fitVideo();
    } else {
      this.scene.background = new THREE.Color('#05040d');
      this.arena.visible = true; this.floor.visible = false; this.scene.fog = this.arenaFog;
    }
  }
  fitVideo() {
    const t = this.videoTex, v = this.video;
    if (!t || !v?.videoWidth) return;
    const sa = this.w / this.h, va = v.videoWidth / v.videoHeight;
    t.repeat.set(1, 1); t.offset.set(0, 0);
    if (va > sa) { t.repeat.x = sa / va; t.offset.x = (1 - t.repeat.x) / 2; } else { t.repeat.y = va / sa; t.offset.y = (1 - t.repeat.y) / 2; }
  }

  resize() {
    const el = this.canvas.parentElement || this.canvas;
    const w = Math.max(1, el.clientWidth), h = Math.max(1, el.clientHeight);
    this.w = w; this.h = h;
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
    this.composer?.setSize(w, h);
    this.fitVideo();
    this.placeGun();
  }

  // ----- weapon view model -----
  setWeapon(id) {
    if (this.gun) this.view.remove(this.gun);
    this.guns[id] ||= buildGun(weaponById(id));
    this.gun = this.guns[id];
    this.gunId = id;
    this.view.add(this.gun);
    this.switchT = 0.25;
    this.placeGun();
  }
  placeGun() {
    if (!this.gun) return;
    const narrow = this.camera.aspect < 0.75;
    this.gun.scale.setScalar(narrow ? 0.5 : 0.75);
    this.gunBase = V((this.leftHand ? -1 : 1) * (narrow ? 0.06 : 0.19), narrow ? -0.125 : -0.18, -0.5);
  }
  muzzleWorld() { return this.gun ? this.gun.userData.muzzle.getWorldPosition(V()) : this.camera.getWorldPosition(V()); }
  aimRay() {
    const o = this.camera.getWorldPosition(V()), d = V(0, 0, -1).applyQuaternion(this.camera.getWorldQuaternion(new THREE.Quaternion()));
    return { o, d };
  }

  // Visual + physical effects of one shot. target: point the shot ends at.
  shoot(w, target, { safeFlash = false } = {}) {
    const from = this.muzzleWorld();
    this.recoil = Math.min(1, this.recoil + (w.id === 'cannon' ? 1 : w.id === 'sniper' ? 0.8 : w.id === 'rapid' ? 0.25 : 0.5));
    this.shake = Math.max(this.shake, w.id === 'cannon' ? 0.5 : w.id === 'sniper' ? 0.3 : 0.08);
    const col = new THREE.Color(w.color);
    this.flash.color.copy(col); this.flash.intensity = safeFlash ? 1.5 : 6;
    if (this.gun) this.flash.position.copy(this.gun.position).add(this.gun.userData.muzzle.position);
    this.muzzleSprite.material.color.copy(col); this.muzzleSprite.material.opacity = safeFlash ? 0.4 : 1;
    this.muzzleSprite.position.copy(this.flash.position); this.muzzleSprite.scale.setScalar(w.id === 'cannon' ? 0.45 : 0.25);
    for (let i = 0; i < 6; i++) this.sparks.emit({ pos: from, vel: V(rnd(-1, 1), rnd(-0.5, 1.5), rnd(-1, 1)).add(V().subVectors(target, from).normalize().multiplyScalar(3)), life: 0.18, size: 0.03, color: w.color });
    if (w.kind === 'beam') this.beam(from, target, col, w.id === 'sniper' ? 0.022 : w.id === 'rapid' ? 0.008 : 0.013, w.id === 'sniper' ? 0.3 : 0.12);
  }

  beam(from, to, col, r, life) {
    const len = from.distanceTo(to);
    const g = new THREE.Group();
    const outer = new THREE.Mesh(new THREE.CylinderGeometry(r * 2.4, r * 2.4, len, 8, 1, true), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(1.6), transparent: true, opacity: 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    const inner = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, 6, 1, true), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffffff').multiplyScalar(2), transparent: true, opacity: 1, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    g.add(outer, inner);
    g.position.copy(from).add(to).multiplyScalar(0.5);
    g.quaternion.setFromUnitVectors(V(0, 1, 0), V().subVectors(to, from).normalize());
    g.renderOrder = 6; this.scene.add(g);
    this.fx.push({ obj: g, t: 0, life, update: (f, k) => { outer.material.opacity = 0.45 * (1 - k); inner.material.opacity = 1 - k; g.scale.x = g.scale.z = 1 - k * 0.6; }, dispose: () => { outer.geometry.dispose(); inner.geometry.dispose(); } });
  }

  // Glowing projectile; calls onStep(prev, pos) each frame so the game can test hits; returns handle.
  bolt(from, dir, w, onStep) {
    const col = new THREE.Color(w.color);
    const m = new THREE.Mesh(new THREE.SphereGeometry(w.id === 'cannon' ? 0.09 : 0.06, 12, 8), new THREE.MeshBasicMaterial({ color: col.clone().multiplyScalar(3), toneMapped: false }));
    m.position.copy(from);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glowTex, color: col, blending: THREE.AdditiveBlending, depthWrite: false })); s.scale.setScalar(w.id === 'cannon' ? 0.6 : 0.4); m.add(s);
    this.scene.add(m);
    const b = this.physics.add({ obj: m, vel: dir.clone().multiplyScalar(w.speed), r: 0.06, g: w.id === 'cannon' ? 0.12 : 0.03, drag: 0, bounce: 0 });
    const h = { body: b, alive: true, age: 0, w };
    b.onFloor = () => { onStep(null, m.position, true); return true; };
    this.fx.push({ obj: m, t: 0, life: 4, update: (f, k, dt) => {
      if (!h.alive) { f.t = f.life; return; }
      h.age += dt;
      this.sparks.emit({ pos: m.position, vel: V(rnd(-0.2, 0.2), rnd(-0.2, 0.2), rnd(-0.2, 0.2)), life: 0.25, size: w.id === 'cannon' ? 0.09 : 0.05, color: w.color });
      onStep(b.prev, m.position, false);
    }, dispose: () => { this.physics.remove(b); m.geometry.dispose(); } });
    return h;
  }

  impact(pos, color = '#fff', big = false) {
    const n = big ? 26 : 12;
    for (let i = 0; i < n; i++) this.sparks.emit({ pos, vel: V(rnd(-1, 1), rnd(-0.6, 1.4), rnd(-1, 1)).normalize().multiplyScalar(rnd(1.5, big ? 6 : 4)), life: rnd(0.25, 0.6), size: rnd(0.03, 0.07), color, g: -6, drag: 0.03 });
    this.sparks.emit({ pos, life: 0.12, size: big ? 0.7 : 0.35, color: '#ffffff' });
    this.sparks.emit({ pos, life: 0.25, size: big ? 0.9 : 0.45, color });
  }

  explosion(pos, color = '#ffb020', size = 1) {
    const Q = this.Q;
    const fl = new THREE.Mesh(new THREE.SphereGeometry(0.5, 20, 14), new THREE.MeshBasicMaterial({ color: new THREE.Color('#fff0c0').multiplyScalar(3), transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    fl.position.copy(pos); this.scene.add(fl);
    this.fx.push({ obj: fl, t: 0, life: 0.35, update: (f, k) => { fl.scale.setScalar(size * (0.4 + k * 2.2)); fl.material.opacity = 1 - k; }, dispose: () => fl.geometry.dispose() });
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.3, 0.38, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), transparent: true, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }));
    ring.position.copy(pos); ring.lookAt(this.camera.getWorldPosition(V())); this.scene.add(ring);
    this.fx.push({ obj: ring, t: 0, life: 0.5, update: (f, k) => { ring.scale.setScalar(size * (1 + k * 3)); ring.material.opacity = 1 - k; }, dispose: () => ring.geometry.dispose() });
    const light = new THREE.PointLight(color, 30 * size, 12, 2); light.position.copy(pos); this.scene.add(light);
    this.fx.push({ obj: light, t: 0, life: 0.5, update: (f, k) => { light.intensity = 30 * size * (1 - k) ** 2; } });
    for (let i = 0; i < 40 * size; i++) this.sparks.emit({ pos, vel: V(rnd(-1, 1), rnd(-0.3, 1.2), rnd(-1, 1)).normalize().multiplyScalar(rnd(2, 9) * size), life: rnd(0.4, 1.1), size: rnd(0.04, 0.1), color: i % 3 ? color : '#fff3c4', g: -7, drag: 0.02 });
    for (let i = 0; i < Math.min(14, Q.smoke / 6) * size; i++) this.smoke.emit({ pos: pos.clone().add(V(rnd(-0.3, 0.3), rnd(-0.2, 0.3), rnd(-0.3, 0.3))), vel: V(rnd(-0.4, 0.4), rnd(0.3, 1.1), rnd(-0.4, 0.4)), life: rnd(1.2, 2.4), size: rnd(0.35, 0.7) * size, grow: 0.7, color: '#6b6670', fade: 1.5, drag: 0.01 });
    const d = this.camera.getWorldPosition(V()).distanceTo(pos);
    this.shake = Math.max(this.shake, Math.min(0.9, 2.5 * size / Math.max(1, d)));
  }

  // Broken drone pieces that fall and bounce on the floor.
  debris(pos, color, count = this.Q.debris) {
    const mat = new THREE.MeshStandardMaterial({ color: '#2a2f3a', metalness: 0.9, roughness: 0.35 });
    const gm = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2), toneMapped: false });
    for (let i = 0; i < count; i++) {
      const m = new THREE.Mesh(new THREE.BoxGeometry(rnd(0.04, 0.12), rnd(0.02, 0.06), rnd(0.04, 0.12)), i % 4 ? mat : gm);
      m.position.copy(pos); m.castShadow = this.Q.shadows; this.scene.add(m);
      const b = this.physics.add({ obj: m, vel: V(rnd(-3, 3), rnd(1, 5), rnd(-3, 3)), r: 0.04, bounce: 0.45, spin: V(rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)), drag: 0.01 });
      this.fx.push({ obj: m, t: 0, life: rnd(2.5, 4), update: (f, k) => { if (k > 0.8) m.scale.setScalar((1 - k) * 5); }, dispose: () => { this.physics.remove(b); m.geometry.dispose(); } });
    }
  }

  // A burst on a real person in the camera view (estimated distance from their box size).
  personImpact(dist, color) {
    const { o, d } = this.aimRay();
    const p = o.addScaledVector(d, dist);
    this.impact(p, color, false);
    return p;
  }

  update(dt) {
    dt = Math.min(dt, 0.05);
    this.physics.step(dt);
    const keep = [];
    for (const f of this.fx) {
      f.t += dt;
      const k = Math.min(1, f.t / f.life);
      f.update?.(f, k, dt);
      if (f.t >= f.life) { this.scene.remove(f.obj); f.obj.parent?.remove(f.obj); f.dispose?.(); }
      else keep.push(f);
    }
    this.fx = keep;
    this.sparks.update(dt); this.smoke.update(dt);
    // gun: recoil spring, sway, weapon switch animation
    if (this.gun) {
      this.recoil *= Math.exp(-dt * 12);
      this.switchT = Math.max(0, (this.switchT || 0) - dt);
      const b = this.gunBase || V();
      this.gun.position.set(b.x + this.sway.x * 0.02, b.y - this.switchT * 0.8 + this.sway.y * 0.02, b.z + this.recoil * 0.09);
      this.gun.rotation.set(this.recoil * 0.25, this.sway.x * 0.05, 0);
      if (this.gun.userData.spin) this.gun.userData.spin.rotation.z += dt * (this.gunId === 'rapid' ? 4 + this.recoil * 40 : 1.5);
      this.sway.multiplyScalar(Math.exp(-dt * 6));
    }
    this.flash.intensity *= Math.exp(-dt * 30);
    this.muzzleSprite.material.opacity *= Math.exp(-dt * 25);
    if (this.shake > 0.001) {
      this.camera.position.set(rnd(-1, 1) * this.shake * 0.03, rnd(-1, 1) * this.shake * 0.03, 0);
      this.shake *= Math.exp(-dt * 8);
    } else this.camera.position.set(0, 0, 0);
  }

  render() {
    if (this.composer) this.composer.render(); else this.renderer.render(this.scene, this.camera);
  }

  dispose() { this.ro.disconnect(); this.renderer.dispose(); }
}

export { WEAPONS };
