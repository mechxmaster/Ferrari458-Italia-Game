import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';

// ─────────────────────────────────────────────────────────────────
//  WEB AUDIO ENGINE
// ─────────────────────────────────────────────────────────────────
class CarAudio {
  constructor() {
    this.ctx = null; this.initialized = false; this.isMuted = false;
    this.engineOsc1 = null; this.engineOsc2 = null;
    this.engineFilter = null; this.engineGain = null;
    this.skidNoise = null; this.skidGain = null; this.masterGain = null;
  }

  init() {
    if (this.initialized) return;
    try {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.3;
      this.masterGain.connect(this.ctx.destination);
      this._setupEngine();
      this._setupSkid();
      this.initialized = true;
    } catch(e) { console.warn('Audio init failed', e); }
  }

  _setupEngine() {
    const c = this.ctx;
    this.engineOsc1 = c.createOscillator(); this.engineOsc1.type = 'sawtooth'; this.engineOsc1.frequency.value = 60;
    this.engineOsc2 = c.createOscillator(); this.engineOsc2.type = 'triangle'; this.engineOsc2.frequency.value = 30;
    this.engineFilter = c.createBiquadFilter(); this.engineFilter.type = 'lowpass'; this.engineFilter.frequency.value = 250;
    this.engineGain = c.createGain(); this.engineGain.gain.value = 0.08;
    this.engineOsc1.connect(this.engineFilter); this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain); this.engineGain.connect(this.masterGain);
    this.engineOsc1.start(0); this.engineOsc2.start(0);
  }

  _setupSkid() {
    const c = this.ctx;
    const buf = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = buf.getChannelData(0); for (let i=0;i<d.length;i++) d[i]=Math.random()*2-1;
    this.skidNoise = c.createBufferSource(); this.skidNoise.buffer=buf; this.skidNoise.loop=true;
    const filt = c.createBiquadFilter(); filt.type='bandpass'; filt.frequency.value=900;
    this.skidGain = c.createGain(); this.skidGain.gain.value=0;
    this.skidNoise.connect(filt); filt.connect(this.skidGain); this.skidGain.connect(this.masterGain);
    this.skidNoise.start(0);
  }

  update(speed, throttle, drifting) {
    if (!this.initialized || this.isMuted) return;
    if (this.ctx.state==='suspended') { this.ctx.resume(); return; }
    const abs = Math.abs(speed);
    let rpm = Math.max(30, abs * 3);
    if (rpm>120) { const g=Math.floor(rpm/90)+1; rpm=(rpm%90)+40+g*8; }
    this.engineOsc1.frequency.setTargetAtTime(rpm*0.9+(throttle?15:0), this.ctx.currentTime, 0.05);
    this.engineOsc2.frequency.setTargetAtTime(rpm*0.45, this.ctx.currentTime, 0.05);
    this.engineFilter.frequency.setTargetAtTime(220+rpm*2.5+(throttle?100:0), this.ctx.currentTime, 0.05);
    this.engineGain.gain.setTargetAtTime(0.06+(throttle?0.04:0)+(abs/100)*0.04, this.ctx.currentTime, 0.1);
    this.skidGain.gain.setTargetAtTime(drifting&&abs>5?Math.min(0.25,(abs/40)*0.2):0, this.ctx.currentTime, 0.05);
  }

  _bang(f0,f1,dur,vol) {
    if (!this.initialized||this.isMuted) return;
    const c=this.ctx, t=c.currentTime;
    const o=c.createOscillator(); o.type='sine';
    o.frequency.setValueAtTime(f0,t); o.frequency.exponentialRampToValueAtTime(f1,t+dur);
    const g=c.createGain(); g.gain.setValueAtTime(vol,t); g.gain.exponentialRampToValueAtTime(0.001,t+dur);
    o.connect(g); g.connect(this.masterGain); o.start(t); o.stop(t+dur+0.01);
  }

  playCollisionSound(v) { this._bang(100,30,0.35,Math.min(0.8,v/50*0.6+0.1)); }
  playLandingSound(v)   { this._bang(80,20,0.4,Math.min(0.6,v/25*0.4+0.1)); }

  playCollectRing() {
    if (!this.initialized||this.isMuted) return;
    const c=this.ctx, t=c.currentTime;
    const o=c.createOscillator(); o.type='sine';
    [523.25,659.25,783.99,1046.5].forEach((n,i)=>o.frequency.setValueAtTime(n,t+i*0.08));
    const g=c.createGain(); g.gain.setValueAtTime(0.12,t); g.gain.exponentialRampToValueAtTime(0.001,t+0.6);
    o.connect(g); g.connect(this.masterGain); o.start(t); o.stop(t+0.65);
  }

  setMute(m) {
    this.isMuted = m;
    if (this.initialized) this.masterGain.gain.setValueAtTime(m?0:0.3, this.ctx.currentTime);
  }
}

// ─────────────────────────────────────────────────────────────────
//  CAR CLASS
// ─────────────────────────────────────────────────────────────────
export class Car {
  constructor(scene) {
    this.scene  = scene;
    this.mesh   = new THREE.Group();      // root – driven by physics
    scene.add(this.mesh);

    this.paintColor  = '#c0392b';         // Ferrari Rosso Corsa
    this.loaded      = false;
    this._steerAngle = 0;
    this.particles   = [];
    this.spotLights  = [];
    this.audio       = new CarAudio();

    // Named wheel references (set after GLTF load or fallback)
    this.wheelsFL = null; this.wheelsFR = null;
    this.wheelsRL = null; this.wheelsRR = null;
    this.rimsFL   = null; this.rimsFR   = null;

    // Shared body paint material
    this.bodyMaterial = new THREE.MeshPhysicalMaterial({
      color:              new THREE.Color(this.paintColor),
      metalness:          0.9,
      roughness:          0.12,
      clearcoat:          1.0,
      clearcoatRoughness: 0.05,
    });

    // Tail‑lights (added on top of GLTF / fallback)
    this.tailLightLeft  = null;
    this.tailLightRight = null;

    this._buildPlaceholder();
    this._loadModel();
  }

  // Invisible collision box so physics/camera work before GLTF arrives
  _buildPlaceholder() {
    const m = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.7, 4.2),
      new THREE.MeshBasicMaterial({ visible: false })
    );
    m.position.y = 0.35;
    this._placeholder = m;
    this.mesh.add(m);
  }

  // ── Load Ferrari 458 from local server ────────────────────────
  _loadModel() {
    // Configure Draco decoder (the Ferrari GLB uses Draco mesh compression)
    const dracoLoader = new DRACOLoader();
    dracoLoader.setDecoderPath('models/draco/');
    dracoLoader.setDecoderConfig({ type: 'js' });  // use JS fallback (works everywhere)

    const loader = new GLTFLoader();
    loader.setDRACOLoader(dracoLoader);
    loader.load(
      'models/ferrari.glb',
      gltf => this._onLoaded(gltf),
      xhr  => {
        if (xhr.total) {
          const pct = Math.round(xhr.loaded / xhr.total * 100);
          const bar = document.getElementById('loading-bar');
          const txt = document.getElementById('loading-pct');
          if (bar) bar.style.width = pct + '%';
          if (txt) txt.innerText   = pct + '%';
        }
      },
      err => {
        console.warn('Ferrari load failed, using fallback car:', err);
        this.mesh.remove(this._placeholder);
        this._buildFallback();
        this.loaded = true;
      }
    );
  }

  // ── Called when GLTF is ready ─────────────────────────────────
  _onLoaded(gltf) {
    try {
      this.mesh.remove(this._placeholder);

      const root = gltf.scene;

      // ── 1. Print every child name for debugging ─────────────────
      console.log('🏎️  Ferrari GLTF children:');
      root.traverse(c => {
        console.log(`  ${c.type}: "${c.name}"`);
      });

      // ── 2. Rotate FIRST (Ferrari faces forward along -Z at 0 rotation) ─────────
      root.rotation.y = 0;

      // ── 3. Auto‑scale so the car is ~4.5 m on its longest axis ─
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      const size = new THREE.Vector3();
      box.getSize(size);
      console.log('🏎️  Raw size:', size.x.toFixed(2), size.y.toFixed(2), size.z.toFixed(2));
      const longest = Math.max(size.x, size.y, size.z);
      if (longest > 0) {
        const scale = 4.5 / longest;
        root.scale.multiplyScalar(scale);
      }

      // ── 4. Re-centre after scaling ──────────────────────────────
      root.updateMatrixWorld(true);
      const box2 = new THREE.Box3().setFromObject(root);
      const centre = new THREE.Vector3();
      box2.getCenter(centre);
      root.position.sub(centre);          // centre on origin
      root.position.y += box2.getSize(new THREE.Vector3()).y / 2 - box2.min.y + root.position.y;
      // Actually simpler: just lift to sit on ground
      root.updateMatrixWorld(true);
      const box3 = new THREE.Box3().setFromObject(root);
      root.position.y -= box3.min.y;      // floor = y:0

      console.log('🏎️  Final position:', root.position.x.toFixed(2), root.position.y.toFixed(2), root.position.z.toFixed(2));

      // ── 5. Enable shadows ───────────────────────────────────────
      root.traverse(c => {
        if (c.isMesh) {
          c.castShadow    = true;
          c.receiveShadow = true;
        }
      });

      this.mesh.add(root);
      this._gltfRoot = root;

      // ── 6. Apply body paint ─────────────────────────────────────
      const body = root.getObjectByName('body');
      if (body) {
        console.log('🏎️  Found "body" mesh — applying paint');
        body.material = this.bodyMaterial;
      } else {
        console.log('🏎️  No "body" mesh found — painting all large surfaces');
        root.traverse(c => {
          if (!c.isMesh) return;
          const n = c.name.toLowerCase();
          // Skip glass, wheels, rims, tyres
          if (n.includes('glass') || n.includes('window') || n.includes('wheel') ||
              n.includes('tire') || n.includes('rim') || n.includes('tyre')) return;
          c.material = this.bodyMaterial;
        });
      }

      // ── 7. Glass — use simple transparent material (safe) ──────
      const glass = root.getObjectByName('glass');
      if (glass) {
        glass.material = new THREE.MeshStandardMaterial({
          color:       0x88aacc,
          metalness:   0.1,
          roughness:   0.05,
          transparent: true,
          opacity:     0.35,
          side:        THREE.DoubleSide,
        });
      }

      // ── 8. Chrome rims ──────────────────────────────────────────
      const rimMat = new THREE.MeshStandardMaterial({ color: 0xd0d0d0, metalness: 0.95, roughness: 0.08 });
      ['rim_fl','rim_fr','rim_rl','rim_rr'].forEach(n => {
        const r = root.getObjectByName(n);
        if (r) { r.material = rimMat.clone(); console.log('🏎️  Rim found:', n); }
      });

      // ── 9. Wheel references for steering/spin animation ────────
      // Standard mapping when model is not rotated (faces forward at 0 rotation)
      this.wheelsFL = root.getObjectByName('wheel_fl');
      this.wheelsFR = root.getObjectByName('wheel_fr');
      this.wheelsRL = root.getObjectByName('wheel_rl');
      this.wheelsRR = root.getObjectByName('wheel_rr');
      this.rimsFL   = root.getObjectByName('rim_fl');
      this.rimsFR   = root.getObjectByName('rim_fr');

      if (!this.wheelsFL) {
        // Auto-detect by name if named differently
        const found = [];
        root.traverse(c => {
          const n = c.name.toLowerCase();
          if (n.includes('wheel') || n.includes('tire') || n.includes('tyre')) found.push(c);
        });
        console.log('🏎️  Auto-found wheels:', found.map(w => w.name));
        if (found.length >= 4) {
          [this.wheelsFL, this.wheelsFR, this.wheelsRL, this.wheelsRR] = found;
        }
      }
      console.log('🏎️  Wheel FL:', this.wheelsFL?.name, '| FR:', this.wheelsFR?.name);

      // ── 10. Tail-lights & Headlights ────────────────────────────
      this._addTailLights(2.2);
      this._addSpotlight(-0.55);
      this._addSpotlight( 0.55);

      this.loaded = true;
      console.log('✅  Ferrari 458 Italia loaded and visible!');

    } catch (error) {
      console.error('❌ Error processing Ferrari model:', error);
      // Clean up any partial additions
      if (this._gltfRoot) {
        this.mesh.remove(this._gltfRoot);
        this._gltfRoot = null;
      }
      this.mesh.remove(this._placeholder);
      this._buildFallback();
      this.loaded = true;
    }
  }

  // ── Tail‑light strips ─────────────────────────────────────────
  _addTailLights(zOffset) {
    const geo = new THREE.BoxGeometry(0.32, 0.08, 0.04);
    const mat = new THREE.MeshBasicMaterial({ color: 0x550000 });
    this.tailLightLeft  = new THREE.Mesh(geo, mat);
    this.tailLightRight = new THREE.Mesh(geo, mat.clone());
    this.tailLightLeft.position.set(-0.65, 0.4, zOffset);
    this.tailLightRight.position.set( 0.65, 0.4, zOffset);
    this.mesh.add(this.tailLightLeft);
    this.mesh.add(this.tailLightRight);
  }

  // ── Headlight SpotLights ──────────────────────────────────────
  _addSpotlight(x) {
    const sl  = new THREE.SpotLight(0xfff8e1, 0, 55, Math.PI/7, 0.4, 1.2);
    sl.position.set(x, 0.4, -2.1);
    sl.castShadow = false;
    const tgt = new THREE.Object3D();
    tgt.position.set(x, -0.2, -25);
    this.mesh.add(tgt);
    sl.target = tgt;
    this.mesh.add(sl);
    this.spotLights.push(sl);
  }

  // ── Procedural fallback (looks like a real low-poly supercar) ─
  _buildFallback() {
    console.log('Building fallback supercar…');
    const B = this.bodyMaterial;
    const add = (geo, mat, x, y, z, rx=0, ry=0, rz=0) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x,y,z);
      m.rotation.set(rx,ry,rz);
      m.castShadow = true;
      this.mesh.add(m);
      return m;
    };

    // Chassis slab
    add(new THREE.BoxGeometry(1.9,0.22,4.4), B, 0,0.22,0);
    // Side sills (low aerodynamic trim)
    add(new THREE.BoxGeometry(0.12,0.14,4.0), B, -0.89,0.22,-0.1);
    add(new THREE.BoxGeometry(0.12,0.14,4.0), B,  0.89,0.22,-0.1);
    // Rear haunches
    add(new THREE.BoxGeometry(0.35,0.32,1.1), B, -0.8,0.38,1.4);
    add(new THREE.BoxGeometry(0.35,0.32,1.1), B,  0.8,0.38,1.4);
    // Front bumper nose
    add(new THREE.BoxGeometry(1.7,0.18,0.5), B, 0,0.2,-2.25);
    // Hood (slight slope)
    const hoodGeo = new THREE.BoxGeometry(1.75,0.08,1.4);
    add(hoodGeo, B, 0,0.42,-1.5, -0.06,0,0);
    // Roof
    add(new THREE.BoxGeometry(1.3,0.06,1.3), B, 0,0.9, -0.05);
    // A‑pillars
    add(new THREE.BoxGeometry(0.07,0.5,0.07), B, -0.6,0.65,-0.8, 0.3);
    add(new THREE.BoxGeometry(0.07,0.5,0.07), B,  0.6,0.65,-0.8, 0.3);
    // C‑pillars
    add(new THREE.BoxGeometry(0.07,0.45,0.07), B, -0.6,0.68, 0.7,-0.3);
    add(new THREE.BoxGeometry(0.07,0.45,0.07), B,  0.6,0.68, 0.7,-0.3);
    // Rear diffuser
    add(new THREE.BoxGeometry(1.7,0.12,0.45), B, 0,0.17, 2.2, 0.25);
    // Spoiler blade
    add(new THREE.BoxGeometry(1.85,0.05,0.38), B, 0,0.82,2.0,-0.08);
    add(new THREE.BoxGeometry(0.06,0.3,0.06), B,-0.82,0.68,1.95);
    add(new THREE.BoxGeometry(0.06,0.3,0.06), B, 0.82,0.68,1.95);

    // Glass cabin
    const glassMat = new THREE.MeshPhysicalMaterial({
      color:0x1a2a3a, transparent:true, opacity:0.45, roughness:0.05, metalness:0.1, side:THREE.DoubleSide
    });
    add(new THREE.BoxGeometry(1.24,0.42,1.38), glassMat, 0,0.72,-0.08);

    // Tail‑lights
    this._addTailLights(2.2);
    // White headlights
    const hlMat = new THREE.MeshBasicMaterial({color:0xffffff});
    add(new THREE.BoxGeometry(0.28,0.09,0.06), hlMat,-0.6,0.38,-2.28);
    add(new THREE.BoxGeometry(0.28,0.09,0.06), hlMat, 0.6,0.38,-2.28);
    // Headlight SpotLights
    this._addSpotlight(-0.6);
    this._addSpotlight( 0.6);

    // Wheels
    const tireMat = new THREE.MeshStandardMaterial({color:0x111111,roughness:0.9});
    const rimMat  = new THREE.MeshStandardMaterial({color:0xbbbbbb,metalness:0.95,roughness:0.08});
    const wPos = [[-0.95,0.38,-1.35],[0.95,0.38,-1.35],[-0.95,0.38,1.35],[0.95,0.38,1.35]];

    const wheels = wPos.map(([x,y,z]) => {
      const wg  = new THREE.Group();
      wg.position.set(x,y,z);
      // Tyre
      const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.38,0.38,0.28,32), tireMat);
      tire.rotation.z = Math.PI/2;
      tire.castShadow = true;
      wg.add(tire);
      // Rim face
      const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.27,0.27,0.29,20), rimMat);
      rim.rotation.z = Math.PI/2;
      wg.add(rim);
      // 5 spoke detail
      for (let s=0;s<5;s++) {
        const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.04,0.48,0.04), rimMat);
        spoke.rotation.z = Math.PI/2;
        spoke.rotation.x = (s/5)*Math.PI*2;
        wg.add(spoke);
      }
      this.mesh.add(wg);
      return wg;
    });

    this.wheelsFL = wheels[0]; this.wheelsFR = wheels[1];
    this.wheelsRL = wheels[2]; this.wheelsRR = wheels[3];
    this.rimsFL   = wheels[0]; this.rimsFR   = wheels[1];
  }

  // ── Called every frame ────────────────────────────────────────
  update(physics, controls, isNight, dt) {
    // Sync root group with physics
    this.mesh.position.copy(physics.position);
    this.mesh.quaternion.setFromEuler(
      new THREE.Euler(physics.pitch, physics.yaw, physics.roll, 'YXZ')
    );

    if (this.loaded) {
      this._animateWheels(physics, controls, dt);
      this._updateLights(physics, controls, isNight, dt);
    }

    this._updateSmoke(physics, controls, dt);

    const throttle = controls.forward || (controls.backward && physics.speed < 0.2);
    this.audio.update(physics.speed, throttle, physics.isDrifting);
  }

  _animateWheels(physics, controls, dt) {
    // Spin all 4 wheels
    const spin = (physics.speed * dt) / 0.38;
    [this.wheelsFL, this.wheelsFR, this.wheelsRL, this.wheelsRR].forEach(w => {
      if (w) {
        // Ferrari GLB and fallback wheels spin on the X axis to roll forward/backward
        w.rotation.x -= spin;
      }
    });

    // Steer front wheels (rotate on Y)
    let target = 0;
    if (controls.left)  target =  0.42;
    if (controls.right) target = -0.42;
    this._steerAngle = THREE.MathUtils.lerp(this._steerAngle, target, 8 * dt);
    if (this.rimsFL) this.rimsFL.rotation.y = this._steerAngle;
    if (this.rimsFR) this.rimsFR.rotation.y = this._steerAngle;
    if (this.wheelsFL) this.wheelsFL.rotation.y = this._steerAngle;
    if (this.wheelsFR) this.wheelsFR.rotation.y = this._steerAngle;
  }

  _updateLights(physics, controls, isNight, dt) {
    const braking = (controls.backward && physics.speed > 1) ||
                    (controls.forward  && physics.speed < -1) ||
                    controls.handbrake;
    if (this.tailLightLeft)  this.tailLightLeft.material.color.setHex(braking ? 0xff0000 : 0x550000);
    if (this.tailLightRight) this.tailLightRight.material.color.setHex(braking ? 0xff0000 : 0x550000);

    const tgt = isNight ? 14 : 0;
    this.spotLights.forEach(sl => {
      sl.intensity = THREE.MathUtils.lerp(sl.intensity, tgt, 5 * dt);
    });
  }

  // ── Exhaust & drift smoke ─────────────────────────────────────
  _updateSmoke(physics, controls, dt) {
    if (Math.random() < 0.07 + (controls.forward ? 0.3 : 0)) {
      const side   = Math.random() > 0.5 ? -0.35 : 0.35;
      const offset = new THREE.Vector3(side, 0.1, 2.1).applyQuaternion(this.mesh.quaternion);
      this._spawnSmoke(this.mesh.position.clone().add(offset), 0x999999, 0.2, 0.7, 0.3);
    }
    if (physics.isDrifting && physics.isOnGround && Math.random() < 0.45) {
      [-0.9,0.9].forEach(sx => {
        const off = new THREE.Vector3(sx,-0.2,1.2).applyQuaternion(this.mesh.quaternion);
        this._spawnSmoke(this.mesh.position.clone().add(off), 0xdddddd, 0.25,0.5,0.6);
      });
    }
    for (let i=this.particles.length-1;i>=0;i--) {
      const p=this.particles[i]; p.life-=dt;
      if (p.life<=0) { this.scene.remove(p.mesh); p.mesh.geometry.dispose(); p.mesh.material.dispose(); this.particles.splice(i,1); }
      else {
        p.mesh.position.addScaledVector(p.vel,dt);
        const s=1+(1-p.life/p.maxLife)*2.5;
        p.mesh.scale.set(s,s,s);
        p.mesh.material.opacity=(p.life/p.maxLife)*0.4;
      }
    }
  }

  _spawnSmoke(pos, hex, r, life, up) {
    const m=new THREE.Mesh(
      new THREE.SphereGeometry(r,6,6),
      new THREE.MeshBasicMaterial({color:hex,transparent:true,opacity:0.4,depthWrite:false})
    );
    m.position.copy(pos); this.scene.add(m);
    this.particles.push({
      mesh:m, vel:new THREE.Vector3((Math.random()-.5)*.4,up+Math.random()*.3,(Math.random()-.5)*.4),
      life, maxLife:life
    });
  }

  // ── Public API ────────────────────────────────────────────────
  setCarColor(hex) {
    this.paintColor=hex;
    this.bodyMaterial.color.set(hex);
    this.bodyMaterial.needsUpdate=true;
  }
  setCarMetallic(v) { this.bodyMaterial.metalness=parseFloat(v); this.bodyMaterial.needsUpdate=true; }
  setCarRoughness(v){ this.bodyMaterial.roughness=parseFloat(v); this.bodyMaterial.needsUpdate=true; }

  destroy() {
    this.particles.forEach(p=>{this.scene.remove(p.mesh);p.mesh.geometry.dispose();p.mesh.material.dispose();});
    this.particles=[];
    this.scene.remove(this.mesh);
  }
}
