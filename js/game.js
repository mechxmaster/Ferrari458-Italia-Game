import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { Controls } from './controls.js';
import { Physics } from './physics.js';
import { Car } from './car.js';
import { World } from './world.js';

class Game {
  constructor() {
    this.container = document.getElementById('canvas-container');
    this.clock = new THREE.Clock();

    this.score = 0;
    this.isNight = false;
    this.timeOfDay = 'day';
    this.cameraMode = 'chase';

    // Loading state
    this._loadingDone = false;

    // Core instances
    this.scene = null;
    this.camera = null;
    this.renderer = null;
    this.orbitControls = null;

    this.controls = null;
    this.physics = null;
    this.car = null;
    this.world = null;

    // Minimap canvas
    this.minimapCanvas = document.getElementById('minimap-canvas');
    this.minimapCtx = this.minimapCanvas ? this.minimapCanvas.getContext('2d') : null;

    this.init();
  }

  init() {
    // 1. Setup Three.js Render Pipeline
    this.scene = new THREE.Scene();
    this._setupEnvironmentMap();

    const aspect = window.innerWidth / window.innerHeight;
    this.camera = new THREE.PerspectiveCamera(60, aspect, 0.1, 1000);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.container.appendChild(this.renderer.domElement);

    // Free orbit controls
    this.orbitControls = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbitControls.enableDamping = true;
    this.orbitControls.dampingFactor = 0.05;
    this.orbitControls.enabled = false; // off by default

    // 2. Initialize Game Objects
    this.world = new World(this.scene);
    this.car = new Car(this.scene);
    this.physics = new Physics(this.car);
    this.controls = new Controls();

    // Start coordinates (in front of small ramp)
    this.physics.resetPosition(0, 0.5, -25, 0);

    // Place camera directly behind spawn so car is visible immediately
    this.camera.position.set(0, 2.2, -25 + 7);   // 7 m behind spawn on Z
    this.camera.lookAt(0, 0.6, -25);

    // 3. Bind UI Panel Events
    this._bindUIEvents();

    // 4. Resize and general window events
    window.addEventListener('resize', () => this.onWindowResize());
    this.onWindowResize(); // trigger initial layout sizing

    // 5. Kick off Loop
    this.animate();
  }

  _bindUIEvents() {
    // START GAME button (closes intro, initializes Web Audio API)
    const btnStart = document.getElementById('btn-start-game');
    const modal = document.getElementById('welcome-modal');
    if (btnStart && modal) {
      btnStart.addEventListener('click', () => {
        modal.style.display = 'none';
        // Initialize Audio context on user interaction
        this.car.audio.init();
      });
    }

    // Paint body color swatches
    const swatches = document.querySelectorAll('.color-swatch');
    swatches.forEach(swatch => {
      swatch.addEventListener('click', (e) => {
        // remove active from others
        swatches.forEach(s => s.classList.remove('active'));
        swatch.classList.add('active');
        const colorVal = swatch.getAttribute('data-color');
        this.car.setCarColor(colorVal);
      });
    });

    // Metallic and roughness sliders
    const sliderMetallic = document.getElementById('slider-metallic');
    if (sliderMetallic) {
      sliderMetallic.addEventListener('input', (e) => {
        this.car.setCarMetallic(e.target.value);
      });
    }

    const sliderRoughness = document.getElementById('slider-roughness');
    if (sliderRoughness) {
      sliderRoughness.addEventListener('input', (e) => {
        this.car.setCarRoughness(e.target.value);
      });
    }

    // Time of Day buttons
    const btnTimeGroup = document.querySelectorAll('[data-time]');
    btnTimeGroup.forEach(btn => {
      btn.addEventListener('click', () => {
        btnTimeGroup.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.timeOfDay = btn.getAttribute('data-time');
        this.isNight = this.world.setTimeOfDay(this.timeOfDay);
      });
    });

    // Mute button
    const btnMute = document.getElementById('btn-mute');
    if (btnMute) {
      let muted = false;
      btnMute.addEventListener('click', () => {
        muted = !muted;
        this.car.audio.setMute(muted);
        btnMute.innerHTML = muted ? '🔇' : '🔊';
        btnMute.classList.toggle('active', muted);
      });
    }

    // Camera selector (Float & SideBar)
    const toggleCamera = (mode) => {
      this.cameraMode = mode;

      // Update customizer buttons active state
      const camButtons = document.querySelectorAll('[data-cam]');
      camButtons.forEach(b => {
        b.classList.toggle('active', b.getAttribute('data-cam') === mode);
      });

      if (mode === 'free') {
        this.orbitControls.enabled = true;
        this.orbitControls.target.copy(this.car.mesh.position);
      } else {
        this.orbitControls.enabled = false;
      }
    };

    const btnCamGroup = document.querySelectorAll('[data-cam]');
    btnCamGroup.forEach(btn => {
      btn.addEventListener('click', () => {
        toggleCamera(btn.getAttribute('data-cam'));
      });
    });

    const btnFloatCam = document.getElementById('btn-camera');
    if (btnFloatCam) {
      btnFloatCam.addEventListener('click', () => {
        const modes = ['chase', 'cockpit', 'free'];
        const nextIdx = (modes.indexOf(this.cameraMode) + 1) % modes.length;
        toggleCamera(modes[nextIdx]);
      });
    }
  }

  onWindowResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);

    // Adjust minimap size matching high resolution layout
    if (this.minimapCanvas) {
      this.minimapCanvas.width = 150;
      this.minimapCanvas.height = 150;
    }
  }

  animate() {
    requestAnimationFrame(() => this.animate());

    const dt = this.clock.getDelta();

    // 0. Loading gate – show progress, dismiss screen when Ferrari is ready
    if (!this._loadingDone) {
      if (this.car.loaded) {
        this._loadingDone = true;
        // Dismiss loading screen
        const ls = document.getElementById('loading-screen');
        if (ls) ls.classList.add('hidden');
        // Show welcome modal
        const wm = document.getElementById('welcome-modal');
        if (wm) wm.style.display = '';
      } else {
        // Keep render loop running (world/scene still draw) but skip game logic
        this.renderer.render(this.scene, this.camera);
        return;
      }
    }

    // 1. Check one-shot control triggers
    if (this.controls.reset) {
      this.physics.resetPosition(0, 0.5, -25, 0);
      this.controls.reset = false; // consume
    }

    if (this.controls.cameraToggle) {
      const modes = ['chase', 'cockpit', 'free'];
      const nextIdx = (modes.indexOf(this.cameraMode) + 1) % modes.length;
      this.cameraMode = modes[nextIdx];

      const camButtons = document.querySelectorAll('[data-cam]');
      camButtons.forEach(b => {
        b.classList.toggle('active', b.getAttribute('data-cam') === this.cameraMode);
      });

      this.orbitControls.enabled = this.cameraMode === 'free';
      this.controls.cameraToggle = false; // consume
    }

    // 2. Physics & Engine simulation
    this.physics.update(dt, this.controls, this.world);
    this.car.update(this.physics, this.controls, this.isNight, dt);

    // World updater checks for ring collection collisions
    this.world.update(dt, this.car.mesh.position, (ring) => {
      // Ring collection callback
      this.score += 100;
      const scoreVal = document.getElementById('score-val');
      if (scoreVal) scoreVal.innerText = this.score;
      this.car.audio.playCollectRing();
    });

    // 3. Camera Position Update
    this._updateCamera(dt);

    // 4. Render 3D Scene
    this.renderer.render(this.scene, this.camera);

    // 5. Update Speed dials HUD overlay
    this._updateHUD();

    // 6. Draw 2D Minimap
    this._drawMinimap();
  }

  _updateCamera(dt) {
    if (this.cameraMode === 'chase') {
      const yaw = this.physics.yaw;

      // Position camera 7 m behind and 2.2 m above car
      const targetCamPos = this.physics.position.clone().add(new THREE.Vector3(
        Math.sin(yaw) * 7.0,
        2.2,
        Math.cos(yaw) * 7.0
      ));

      // Spring lerp – snappy but smooth
      this.camera.position.lerp(targetCamPos, Math.min(1, 7.0 * dt));

      // Look at car body centre (slightly above ground)
      const lookAt = this.physics.position.clone();
      lookAt.y += 0.6;
      this.camera.lookAt(lookAt);

    } else if (this.cameraMode === 'cockpit') {
      const yaw = this.physics.yaw;
      // Sit inside the cabin (slightly forward)
      const camPos = this.physics.position.clone().add(new THREE.Vector3(
        -Math.sin(yaw) * 0.3,
        0.85,
        -Math.cos(yaw) * 0.3
      ));
      this.camera.position.copy(camPos);

      // Look ahead along the car's forward axis
      const lookDir = new THREE.Vector3(-Math.sin(yaw), -0.04, -Math.cos(yaw));
      this.camera.lookAt(camPos.clone().add(lookDir));

    } else if (this.cameraMode === 'free') {
      this.orbitControls.target.copy(this.physics.position).add(new THREE.Vector3(0, 0.6, 0));
      this.orbitControls.update();
    }
  }

  _updateHUD() {
    const rawSpeed = Math.abs(this.physics.speed);
    // Convert speed to km/h reading
    const speedKmh = Math.floor(rawSpeed * 3.6);

    // Speed readouts
    const txtSpeed = document.getElementById('speed-readout');
    if (txtSpeed) txtSpeed.innerText = speedKmh;

    // SVG radial fill speedometer
    const fillGauge = document.querySelector('.speedometer-fill');
    if (fillGauge) {
      // Dash ratio maps speed relative to top cap 200 km/h
      const speedRatio = Math.min(1.0, speedKmh / 200);
      const dashValue = speedRatio * 220; // 220 represents 100% dial path arc length
      fillGauge.style.strokeDasharray = `${dashValue} 280`;
    }

    // Determine current gear displays
    const txtGear = document.getElementById('gear-readout');
    if (txtGear) {
      if (this.physics.speed < -0.1) {
        txtGear.innerText = 'R';
        txtGear.style.color = '#ef4444'; // red warning color for reverse
      } else if (speedKmh === 0) {
        txtGear.innerText = 'P';
        txtGear.style.color = '#94a3b8';
      } else {
        // dynamic drive gears based on velocity
        const gear = Math.min(6, Math.floor(speedKmh / 35) + 1);
        txtGear.innerText = `D${gear}`;
        txtGear.style.color = '#38bdf8';
      }
    }
  }

  _drawMinimap() {
    if (!this.minimapCtx || !this.minimapCanvas) return;

    const ctx = this.minimapCtx;
    const w = this.minimapCanvas.width;
    const h = this.minimapCanvas.height;
    const center = w / 2;

    // Clear background
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(15, 23, 42, 0.7)';
    ctx.beginPath();
    ctx.arc(center, center, center - 2, 0, Math.PI * 2);
    ctx.fill();

    // Border
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.1)';
    ctx.lineWidth = 2;
    ctx.stroke();

    // Map scaling factor. World is 700x700. Map radius fits ~180 world units.
    const worldToMapScale = (w / 2) / 185;

    // Save context to translate coordinates centering the car on map (GTA style tracking minimap!)
    ctx.save();
    ctx.translate(center, center);

    // Rotate minimap in reverse direction of car yaw so map points "North" relative to driver perspective
    ctx.rotate(this.physics.yaw);

    const carPos = this.physics.position;

    // 1. Draw highways (lines)
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.35)';
    ctx.lineWidth = 6;

    // Vertical road x=0
    ctx.beginPath();
    ctx.moveTo((0 - carPos.x) * worldToMapScale, (-250 - carPos.z) * worldToMapScale);
    ctx.lineTo((0 - carPos.x) * worldToMapScale, (250 - carPos.z) * worldToMapScale);
    ctx.stroke();

    // Horizontal road z=0
    ctx.beginPath();
    ctx.moveTo((-250 - carPos.x) * worldToMapScale, (0 - carPos.z) * worldToMapScale);
    ctx.lineTo((250 - carPos.x) * worldToMapScale, (0 - carPos.z) * worldToMapScale);
    ctx.stroke();

    // 2. Draw skyscrapers blocks (hollow squares)
    ctx.fillStyle = 'rgba(71, 85, 105, 0.6)';
    ctx.strokeStyle = 'rgba(148, 163, 184, 0.4)';
    ctx.lineWidth = 1;

    const obstacles = this.world.getCollidableObstacles();
    obstacles.forEach(o => {
      // Skyscraper vs Tree size checks
      if (o.radius > 2.0) { // Skyscraper building
        const bx = (o.position.x - carPos.x) * worldToMapScale;
        const bz = (o.position.z - carPos.z) * worldToMapScale;
        const size = o.radius * 2 * worldToMapScale;

        ctx.fillRect(bx - size / 2, bz - size / 2, size, size);
        ctx.strokeRect(bx - size / 2, bz - size / 2, size, size);
      }
    });

    // 3. Draw collectible rings (glowing blue circles)
    ctx.fillStyle = '#38bdf8';
    this.world.collectibles.forEach(c => {
      if (!c.collected) {
        const cx = (c.position.x - carPos.x) * worldToMapScale;
        const cz = (c.position.z - carPos.z) * worldToMapScale;
        ctx.beginPath();
        ctx.arc(cx, cz, 3, 0, Math.PI * 2);
        ctx.fill();
      }
    });

    ctx.restore();

    // 4. Draw player car in the exact center of the map
    // The player's car triangle always points up (North) because we rotate the map around it
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#0284c7';
    ctx.lineWidth = 2;

    ctx.beginPath();
    ctx.moveTo(center, center - 6);  // Front tip
    ctx.lineTo(center - 5, center + 6); // Bottom left
    ctx.lineTo(center + 5, center + 6); // Bottom right
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
  }

  _setupEnvironmentMap() {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');

      // Gradient representing Zenith Sky -> Horizon Glow -> Ground horizon -> Bottom dirt
      const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
      grad.addColorStop(0.0, '#0f172a'); // Very dark blue zenith
      grad.addColorStop(0.35, '#3b82f6'); // Sky blue
      grad.addColorStop(0.48, '#e0f2fe'); // White hot horizon (sun area)
      grad.addColorStop(0.50, '#10b981'); // Grass line horizon
      grad.addColorStop(0.65, '#065f46'); // Mid dark green grass
      grad.addColorStop(1.0, '#022c22'); // Bottom deep dirt green

      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const texture = new THREE.CanvasTexture(canvas);
      texture.mapping = THREE.EquirectangularReflectionMapping;
      texture.colorSpace = THREE.SRGBColorSpace;

      this.scene.environment = texture;
    } catch (e) {
      console.warn('Failed to build procedural envmap reflections:', e);
    }
  }
}

// Instantiate game after browser loading
window.addEventListener('load', () => {
  new Game();
});
