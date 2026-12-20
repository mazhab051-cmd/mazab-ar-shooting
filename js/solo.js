// MAZAB AR SHOOTING - single-player modes: Survival (waves of attack drones) and Practice.
// Runs entirely on the phone. Drones are placed around the player in the AR view.

import { THREE, buildDrone, segmentHitsSphere, FLOOR_Y } from './render.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const rnd = (a, b) => a + Math.random() * (b - a);

// Ray vs sphere: distance along ray or -1
function raySphere(o, d, c, r) {
  const oc = V().subVectors(o, c), b = oc.dot(d), cc = oc.dot(oc) - r * r, h = b * b - cc;
  if (h < 0) return -1;
  const t = -b - Math.sqrt(h);
  return t > 0 ? t : -1;
}

export class SoloGame {
  constructor(stage, sound, { mode = 'survival', hooks = {}, safeFlash = false, startHealth = 100 } = {}) {
    this.stage = stage; this.sound = sound; this.mode = mode; this.hooks = hooks; this.safeFlash = safeFlash;
    this.targets = []; this.enemyBolts = [];
    this.hp = startHealth; this.maxHp = startHealth;
    this.wave = 0; this.score = 0; this.shots = 0; this.hits = 0; this.drones = 0; this.headshots = 0;
    this.time = mode === 'practice' ? 60 : 0;
    this.over = false; this.waveDelay = 1.5; this.elapsed = 0;
    this.matchId = `${mode}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`;
    if (mode === 'practice') this.setupPractice();
  }

  // ---------- spawning ----------
  spot(minR = 4, maxR = 9, spreadDeg = 140) {
    // Somewhere in front of where the player was facing at start, spread around them.
    const a = THREE.MathUtils.degToRad(rnd(-spreadDeg / 2, spreadDeg / 2)) + Math.PI; // -Z is forward
    const r = rnd(minR, maxR);
    return V(Math.sin(a) * r, rnd(-0.3, 1.8), Math.cos(a) * r);
  }
  addDrone(opts = {}) {
    const boss = !!opts.boss;
    const color = boss ? '#ffb020' : opts.color || ['#ff3355', '#ff4fd8', '#ff7a1f'][Math.floor(Math.random() * 3)];
    const obj = buildDrone(color, boss ? 2.2 : 1);
    obj.position.copy(opts.pos || this.spot());
    this.stage.scene.add(obj);
    const lvl = Math.max(1, this.wave);
    const hp = opts.hp ?? (boss ? 260 + lvl * 40 : 40 + lvl * 8);
    const t = {
      kind: 'drone', obj, boss, hp, max: hp, r: boss ? 0.55 : 0.28, headR: 0.09, color,
      home: obj.position.clone(), phase: rnd(0, 6.28), speed: opts.speed ?? (0.6 + lvl * 0.08), passive: !!opts.passive,
      fireIn: rnd(2, 4), acc: Math.min(0.85, 0.35 + lvl * 0.04), dmg: boss ? 18 : 8 + lvl
    };
    this.targets.push(t);
    return t;
  }
  addTarget(pos) {
    const g = new THREE.Group();
    const face = new THREE.Mesh(new THREE.CircleGeometry(0.35, 40), new THREE.MeshBasicMaterial({ color: '#0a1830', transparent: true, opacity: 0.6, side: THREE.DoubleSide }));
    g.add(face);
    for (const [r, c] of [[0.35, '#2fe0ff'], [0.23, '#ff4fd8'], [0.11, '#ffe03b']]) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(r - 0.025, r, 40), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(2), toneMapped: false, side: THREE.DoubleSide }));
      ring.position.z = 0.002; g.add(ring);
    }
    g.position.copy(pos);
    g.lookAt(0, pos.y, 0);
    this.stage.scene.add(g);
    const t = { kind: 'target', obj: g, hp: 1, max: 1, r: 0.36, headR: 0.11, home: pos.clone(), phase: rnd(0, 6) };
    this.targets.push(t);
    return t;
  }
  addOrb(pos) {
    const m = new THREE.Mesh(new THREE.IcosahedronGeometry(0.14, 1), new THREE.MeshBasicMaterial({ color: new THREE.Color('#3cff8f').multiplyScalar(2.5), toneMapped: false, wireframe: true }));
    m.position.copy(pos); this.stage.scene.add(m);
    this.targets.push({ kind: 'orb', obj: m, hp: 1, max: 1, r: 0.25, headR: 0, home: pos.clone(), phase: 0, life: 12 });
  }
  setupPractice() {
    for (const p of [V(-1.6, 0.4, -5), V(0, 0, -6), V(1.8, 0.1, -6), V(-3.5, 0.9, -8), V(3.2, 1.4, -9)]) this.addTarget(p);
    this.addDrone({ passive: true, hp: 60, speed: 0.4, pos: V(0, 0.6, -6) });
    this.addDrone({ passive: true, hp: 60, speed: 0.5, pos: V(2.5, 0.3, -8) });
  }
  nextWave() {
    this.wave++;
    const n = Math.min(2 + this.wave, 12);
    const boss = this.wave % 5 === 0;
    for (let i = 0; i < n; i++) this.addDrone();
    if (boss) this.addDrone({ boss: true, pos: V(0, 1.6, -9) });
    this.sound.play('wave');
    this.hooks.banner?.(boss ? `WAVE ${this.wave} · BOSS INCOMING` : `WAVE ${this.wave}`);
  }

  // ---------- shooting ----------
  aimDir(w) {
    const { o, d } = this.stage.aimRay();
    const spread = w.spread * 0.6; // radians-ish cone
    const up = V(0, 1, 0).applyQuaternion(this.stage.camera.quaternion), right = V(1, 0, 0).applyQuaternion(this.stage.camera.quaternion);
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * spread * (w.id === 'sniper' ? 0.15 : 0.35);
    d.addScaledVector(right, Math.cos(a) * r).addScaledVector(up, Math.sin(a) * r).normalize();
    return { o, d };
  }
  pick(o, d) {
    let best = null;
    for (const t of this.targets) {
      if (t.dead) continue;
      const c = t.obj.getWorldPosition(V());
      const td = raySphere(o, d, c, t.r * (t.boss ? 1 : 1));
      if (td < 0) continue;
      let head = false;
      if (t.kind === 'drone') head = raySphere(o, d, t.obj.userData.eye.getWorldPosition(V()), t.headR * t.obj.scale.x * 1.6) > 0;
      if (t.kind === 'target') { const hit = V().copy(o).addScaledVector(d, td); head = hit.distanceTo(c) < t.headR; }
      if (!best || td < best.t) best = { target: t, t: td, head };
    }
    for (const b of this.enemyBolts) {
      if (!b.alive) continue;
      const td = raySphere(o, d, b.obj.position, 0.22);
      if (td > 0 && (!best || td < best.t)) best = { bolt: b, t: td };
    }
    return best;
  }

  fire(w) {
    if (this.over) return;
    this.shots++;
    const { o, d } = this.aimDir(w);
    if (w.kind === 'bolt') {
      const from = this.stage.muzzleWorld();
      const aimPoint = V().copy(o).addScaledVector(d, 30);
      const dir = V().subVectors(aimPoint, from).normalize();
      let counted = false;
      const h = this.stage.bolt(from, dir, w, (prev, pos, floor) => {
        if (!h.alive) return;
        let hitT = null;
        if (prev) for (const t of this.targets) if (!t.dead && segmentHitsSphere(prev, pos, t.obj.getWorldPosition(V()), t.r)) { hitT = t; break; }
        if (prev) for (const b of this.enemyBolts) if (b.alive && segmentHitsSphere(prev, pos, b.obj.position, 0.25)) { this.killBolt(b); }
        if (hitT || floor || pos.length() > 40) {
          h.alive = false;
          this.splash(pos.clone(), w, hitT);
          if (hitT && !counted) { counted = true; this.hits++; }
        }
      });
      return;
    }
    const hit = this.pick(o, d);
    const end = hit ? V().copy(o).addScaledVector(d, hit.t) : V().copy(o).addScaledVector(d, 40);
    this.stage.shoot(w, end, { safeFlash: this.safeFlash });
    if (!hit) return;
    if (hit.bolt) { this.killBolt(hit.bolt); this.hits++; return; }
    this.hits++;
    this.damage(hit.target, w.damage * (hit.head ? w.head : 1), hit.head, end, w.color);
  }

  splash(pos, w, direct) {
    this.stage.explosion(pos, w.color, w.id === 'cannon' ? 1.2 : 0.6);
    this.sound.play('explosion');
    for (const t of this.targets) {
      if (t.dead) continue;
      const dist = t.obj.getWorldPosition(V()).distanceTo(pos);
      if (t === direct) this.damage(t, w.damage, false, pos, w.color);
      else if (dist < w.splash) this.damage(t, w.damage * 0.6 * (1 - dist / w.splash), false, pos, w.color);
    }
  }

  damage(t, dmg, head, at, color) {
    if (t.dead) return;
    dmg = Math.round(dmg);
    if (head) this.headshots++;
    this.sound.play(head ? 'headshot' : 'hit');
    this.stage.impact(at, color || '#fff', head);
    this.hooks.float?.(at, head ? `${dmg}!` : `${dmg}`, head ? '#ffe03b' : '#ffffff');
    if (t.kind === 'orb') { this.collect(t); return; }
    if (t.kind === 'target') {
      const pts = head ? 10 : 5;
      this.score += pts;
      this.hooks.float?.(at, `+${pts}`, '#3cff8f');
      t.hit = 0.4; return;
    }
    t.hp -= dmg;
    t.flash = 0.12;
    if (t.hp <= 0) this.destroy(t);
  }

  destroy(t) {
    t.dead = true;
    const p = t.obj.getWorldPosition(V());
    this.stage.explosion(p, t.color, t.boss ? 2 : 1);
    this.stage.debris(p, t.color, t.boss ? 24 : undefined);
    this.sound.play('explosion'); this.sound.play('kill');
    this.stage.scene.remove(t.obj);
    this.drones++;
    this.score += t.boss ? 500 : 100;
    this.hooks.haptic?.(60);
    if (this.mode === 'survival' && Math.random() < (t.boss ? 1 : 0.18)) this.addOrb(p);
    if (this.mode === 'practice' && t.kind === 'drone') setTimeout(() => !this.over && this.addDrone({ passive: true, hp: 60, speed: 0.5 }), 1500);
  }
  collect(t) {
    t.dead = true; this.stage.scene.remove(t.obj);
    this.hp = Math.min(this.maxHp, this.hp + 25);
    this.sound.play('pickup');
    this.hooks.banner?.('+25 HEALTH');
  }

  // ---------- enemy fire ----------
  droneShoot(t) {
    const from = t.obj.getWorldPosition(V());
    const { o } = this.stage.aimRay();
    const miss = Math.random() > t.acc;
    const aim = o.clone().add(miss ? V(rnd(-1.2, 1.2), rnd(-0.6, 0.9), 0) : V(rnd(-0.1, 0.1), rnd(-0.1, 0.1), 0));
    const m = new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2a4a').multiplyScalar(3), toneMapped: false }));
    m.position.copy(from); this.stage.scene.add(m);
    const b = { obj: m, vel: V().subVectors(aim, from).normalize().multiplyScalar(5 + this.wave * 0.25), alive: true, miss, dmg: t.dmg };
    this.enemyBolts.push(b);
    this.sound.play('droneshot');
    if (t.boss) for (const off of [-0.6, 0.6]) { const b2 = { ...b, obj: m.clone(), vel: b.vel.clone().add(V(off, 0, 0)), miss: true }; b2.obj.position.copy(from); this.stage.scene.add(b2.obj); this.enemyBolts.push(b2); }
  }
  killBolt(b) { b.alive = false; this.stage.scene.remove(b.obj); this.stage.impact(b.obj.position, '#ff2a4a'); this.sound.play('impact'); this.score += 10; }

  // ---------- frame ----------
  update(dt) {
    if (this.over) return;
    this.elapsed += dt;
    const cam = this.stage.camera.getWorldPosition(V());
    if (this.mode === 'practice') { this.time -= dt; if (this.time <= 0) return this.finish(); }
    if (this.mode === 'survival') {
      const left = this.targets.filter(t => t.kind === 'drone' && !t.dead).length;
      if (!left) { this.waveDelay -= dt; if (this.waveDelay <= 0) { this.waveDelay = 3; this.nextWave(); } }
    }
    for (const t of this.targets) {
      if (t.dead) continue;
      t.phase += dt;
      if (t.kind === 'drone') {
        const ud = t.obj.userData;
        // drift around a home point and slowly close in
        if (!t.passive && t.home.length() > 3.2) t.home.multiplyScalar(1 - dt * 0.03);
        const target = t.home.clone().add(V(Math.sin(t.phase * t.speed) * 1.4, Math.sin(t.phase * 1.7) * 0.35, Math.cos(t.phase * t.speed * 0.7) * 0.8));
        t.obj.position.lerp(target, Math.min(1, dt * 1.5));
        if (t.obj.position.y < FLOOR_Y + 0.5) t.obj.position.y = FLOOR_Y + 0.5;
        t.obj.lookAt(cam);
        ud.rotors.forEach((r, i) => { r.rotation.y += dt * (40 + i); });
        ud.hbBg.lookAt(cam);
        ud.hb.scale.x = Math.max(0.001, t.hp / t.max); ud.hb.position.x = -0.24 * (1 - ud.hb.scale.x);
        ud.hb.material.color.set(t.hp / t.max > 0.5 ? '#3cff8f' : t.hp / t.max > 0.25 ? '#ffe03b' : '#ff3b3b');
        t.flash = Math.max(0, (t.flash || 0) - dt);
        ud.eye.scale.setScalar(t.flash > 0 ? 1.6 : 1);
        if (!t.passive && this.mode === 'survival') { t.fireIn -= dt; if (t.fireIn <= 0) { t.fireIn = rnd(2.2, 4.5) / (1 + this.wave * 0.06) * (t.boss ? 0.7 : 1); this.droneShoot(t); } }
      } else if (t.kind === 'target') {
        t.obj.position.y = t.home.y + Math.sin(t.phase * 1.2) * 0.15;
        t.hit = Math.max(0, (t.hit || 0) - dt);
        t.obj.scale.setScalar(1 + t.hit * 0.4);
      } else if (t.kind === 'orb') {
        t.obj.rotation.y += dt * 2; t.obj.position.y = t.home.y + Math.sin(t.phase * 3) * 0.1;
        t.life -= dt; if (t.life <= 0) { t.dead = true; this.stage.scene.remove(t.obj); }
      }
    }
    this.targets = this.targets.filter(t => !t.dead);
    for (const b of this.enemyBolts) {
      if (!b.alive) continue;
      const prev = b.obj.position.clone();
      b.obj.position.addScaledVector(b.vel, dt);
      this.stage.sparks.emit({ pos: b.obj.position, life: 0.2, size: 0.06, color: '#ff2a4a' });
      if (segmentHitsSphere(prev, b.obj.position, cam, 0.45)) {
        b.alive = false; this.stage.scene.remove(b.obj);
        if (!b.miss) this.hurt(b.dmg);
      } else if (b.obj.position.distanceTo(cam) > 30) { b.alive = false; this.stage.scene.remove(b.obj); }
    }
    this.enemyBolts = this.enemyBolts.filter(b => b.alive);
    this.hooks.hud?.(this.hud());
  }

  hurt(dmg) {
    this.hp = Math.max(0, this.hp - dmg);
    this.sound.play('hurt'); this.hooks.hurt?.(dmg); this.hooks.haptic?.(120);
    this.stage.shake = Math.max(this.stage.shake, 0.5);
    if (this.hp <= 0) this.finish();
  }

  hud() {
    return {
      hp: this.hp, maxHp: this.maxHp, wave: this.wave, score: this.score,
      enemies: this.targets.filter(t => t.kind === 'drone' && !t.dead).length,
      time: this.mode === 'practice' ? Math.max(0, Math.ceil(this.time)) : Math.floor(this.elapsed),
      accuracy: this.shots ? Math.round(this.hits / this.shots * 100) : 0
    };
  }

  finish() {
    if (this.over) return;
    this.over = true;
    this.hooks.end?.({
      matchId: this.matchId, mode: this.mode, wave: this.wave, score: this.score, shots: this.shots, hits: Math.min(this.hits, this.shots),
      drones: this.drones, headshots: this.headshots, accuracy: this.shots ? Math.round(Math.min(this.hits, this.shots) / this.shots * 100) : 0,
      duration: Math.round(this.elapsed)
    });
  }

  dispose() {
    for (const t of this.targets) this.stage.scene.remove(t.obj);
    for (const b of this.enemyBolts) this.stage.scene.remove(b.obj);
    this.targets = []; this.enemyBolts = [];
  }
}
