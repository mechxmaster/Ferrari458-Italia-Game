import * as THREE from 'three';

export class World {
  constructor(scene) {
    this.scene = scene;
    this.mapSize = 700; // 700x700 map
    
    // Light references
    this.dirLight = null;
    this.ambientLight = null;
    this.hemiLight = null;
    
    // Skies & Clouds
    this.skyMesh = null;
    this.skyCanvas = null;
    this.skyContext = null;
    this.skyTexture = null;
    
    this.starsMesh = null;
    this.clouds = [];
    
    // Props references
    this.streetlights = [];
    this.buildings = [];
    this.blinkingLights = [];
    
    // Collectibles & Obstacles
    this.collectibles = [];
    this.obstacles = [];
    
    // Stunt setups configuration
    this.ramps = [
      {
        id: 'small-ramp',
        xMin: 12, xMax: 18,
        zStart: -45, zEnd: -58, // climbs as z goes from -45 to -58 (facing North)
        heightMax: 3.5,
        type: 'linear'
      },
      {
        id: 'large-ramp',
        xMin: -45, xMax: -35,
        zStart: -75, zEnd: -95, // climbs as z goes from -75 to -95 (facing North)
        heightMax: 7.0,
        type: 'linear'
      },
      {
        id: 'loop-de-loop',
        xMin: -4, xMax: 4,
        zStart: 70, zEnd: 95, // center at 82.5, radius = 7.5
        radius: 7.5,
        type: 'loop'
      }
    ];

    // Pre-generate procedural textures (grass and asphalt)
    this.grassTexture = this._createGrassTexture();
    this.asphaltTexture = this._createAsphaltTexture();

    this._setupLighting();
    this._createTerrain();
    this._createScenicLake();
    this._createDistantMountains();
    this._createStuntMeshes();
    this._generateProceduralElements();
    this._createClouds();
    this._createCollectibles();
  }

  // ── PROCEDURAL TEXTURE GENERATORS ────────────────────────────────
  _createGrassTexture() {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 256;
      canvas.height = 256;
      const ctx = canvas.getContext('2d');
      
      // Base organic grass green
      ctx.fillStyle = '#1c4923';
      ctx.fillRect(0, 0, 256, 256);
      
      // Draw thousands of grass blades
      for (let i = 0; i < 6000; i++) {
        const x = Math.random() * 256;
        const y = Math.random() * 256;
        const h = 2 + Math.random() * 5;
        const angle = (Math.random() - 0.5) * 0.3;
        
        const r = Math.random();
        if (r < 0.35) {
          ctx.strokeStyle = '#1b3b1c'; // dark shade
        } else if (r < 0.75) {
          ctx.strokeStyle = '#1d5a22'; // medium leaf
        } else {
          ctx.strokeStyle = '#227b27'; // light highlight
        }
        
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x + Math.sin(angle) * h, y - Math.cos(angle) * h);
        ctx.stroke();
      }
      
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(80, 80); // tiled tightly across the map
      return tex;
    } catch(e) {
      console.warn('Grass texture gen failed, using fallback:', e);
      return null;
    }
  }

  _createAsphaltTexture() {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 128;
      canvas.height = 128;
      const ctx = canvas.getContext('2d');
      
      // Asphalt slate grey base
      ctx.fillStyle = '#1f1f23';
      ctx.fillRect(0, 0, 128, 128);
      
      // Add granular noise
      for (let i = 0; i < 2000; i++) {
        const x = Math.random() * 128;
        const y = Math.random() * 128;
        const size = 0.5 + Math.random() * 1.5;
        const shade = 28 + Math.floor((Math.random() - 0.5) * 12);
        ctx.fillStyle = `rgb(${shade}, ${shade}, ${shade})`;
        ctx.fillRect(x, y, size, size);
      }
      
      const tex = new THREE.CanvasTexture(canvas);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      return tex;
    } catch(e) {
      console.warn('Asphalt texture gen failed:', e);
      return null;
    }
  }

  // ── LIGHTING & SKY ───────────────────────────────────────────────
  _setupLighting() {
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.22);
    this.scene.add(this.ambientLight);

    this.hemiLight = new THREE.HemisphereLight(0xdbeafe, 0x14532d, 0.65);
    this.scene.add(this.hemiLight);

    this.dirLight = new THREE.DirectionalLight(0xfff8f0, 1.35);
    this.dirLight.position.set(130, 160, 90);
    this.dirLight.castShadow = true;
    this.dirLight.shadow.mapSize.width = 2048;
    this.dirLight.shadow.mapSize.height = 2048;
    this.dirLight.shadow.camera.near = 0.5;
    this.dirLight.shadow.camera.far = 420;
    
    const d = 160;
    this.dirLight.shadow.camera.left = -d;
    this.dirLight.shadow.camera.right = d;
    this.dirLight.shadow.camera.top = d;
    this.dirLight.shadow.camera.bottom = -d;
    
    this.scene.add(this.dirLight);

    // Sky dome setup
    this.skyCanvas = document.createElement('canvas');
    this.skyCanvas.width = 2;
    this.skyCanvas.height = 128;
    this.skyContext = this.skyCanvas.getContext('2d');

    this.skyTexture = new THREE.CanvasTexture(this.skyCanvas);
    this.skyTexture.colorSpace = THREE.SRGBColorSpace;

    const skyGeo = new THREE.SphereGeometry(340, 32, 15);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTexture,
      side: THREE.BackSide
    });
    this.skyMesh = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(this.skyMesh);

    this._createStarfield();

    // Initial fog
    this.scene.fog = new THREE.FogExp2(0x87ceeb, 0.002);

    this.setTimeOfDay('day');
  }

  _createStarfield() {
    const starCount = 1000;
    const geom = new THREE.BufferGeometry();
    const positions = new Float32Array(starCount * 3);
    
    for (let i = 0; i < starCount; i++) {
      const u = Math.random();
      const v = Math.random();
      const theta = u * 2.0 * Math.PI;
      const phi = Math.acos(2.0 * v - 1.0);
      const r = 315 + Math.random() * 20;

      positions[i * 3]     = r * Math.sin(phi) * Math.cos(theta);
      positions[i * 3 + 1] = Math.abs(r * Math.sin(phi) * Math.sin(theta));
      positions[i * 3 + 2] = r * Math.cos(phi);
    }
    
    geom.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    
    const mat = new THREE.PointsMaterial({
      color: 0xffffff,
      size: 0.9,
      transparent: true,
      opacity: 0,
      sizeAttenuation: true
    });
    
    this.starsMesh = new THREE.Points(geom, mat);
    this.scene.add(this.starsMesh);
  }

  // ── CLOUDS ────────────────────────────────────────────────────────
  _createClouds() {
    const cloudCount = 40;
    const sphereGeo = new THREE.SphereGeometry(6, 6, 6);
    const cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.38,
      depthWrite: false
    });

    for (let i = 0; i < cloudCount; i++) {
      const cloudGroup = new THREE.Group();
      const spheresInCloud = 5 + Math.floor(Math.random() * 3);
      for (let s = 0; s < spheresInCloud; s++) {
        const mesh = new THREE.Mesh(sphereGeo, cloudMat);
        mesh.position.set(
          (Math.random() - 0.5) * 15,
          (Math.random() - 0.5) * 3,
          (Math.random() - 0.5) * 15
        );
        const scale = 0.6 + Math.random() * 1.3;
        mesh.scale.set(scale * 1.5, scale * 0.7, scale * 1.2);
        cloudGroup.add(mesh);
      }

      const cx = (Math.random() - 0.5) * 560;
      const cy = 42 + Math.random() * 38;
      const cz = (Math.random() - 0.5) * 560;
      cloudGroup.position.set(cx, cy, cz);
      
      cloudGroup.userData = {
        speed: 1.2 + Math.random() * 4.0
      };

      this.scene.add(cloudGroup);
      this.clouds.push(cloudGroup);
    }
  }

  // ── PROCEDURAL TERRAIN ────────────────────────────────────────────
  _createTerrain() {
    const terrainGeo = new THREE.PlaneGeometry(this.mapSize, this.mapSize, 120, 120);
    terrainGeo.rotateX(-Math.PI / 2); // Lay flat
    
    const pos = terrainGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this._calculateProceduralHeight(x, z));
    }
    
    terrainGeo.computeVertexNormals();

    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0x1f5c30, 
      roughness: 0.95,
      metalness: 0.05,
      map: this.grassTexture,
      flatShading: false
    });
    
    const terrainMesh = new THREE.Mesh(terrainGeo, terrainMat);
    terrainMesh.receiveShadow = true;
    this.scene.add(terrainMesh);

    // Central City Plaza Hub
    const hubGeo = new THREE.RingGeometry(0, 52, 32);
    hubGeo.rotateX(-Math.PI / 2);
    const hubMat = new THREE.MeshStandardMaterial({
      color: 0x222225,
      roughness: 0.85,
      metalness: 0.15,
      map: this.asphaltTexture
    });
    // Repeat asphalt slightly
    if (this.asphaltTexture) {
      hubMat.map = this.asphaltTexture.clone();
      hubMat.map.repeat.set(12, 12);
    }
    const hub = new THREE.Mesh(hubGeo, hubMat);
    hub.position.y = 0.01;
    hub.receiveShadow = true;
    this.scene.add(hub);

    // Curb border
    const borderGeo = new THREE.RingGeometry(51.8, 52.2, 32);
    borderGeo.rotateX(-Math.PI / 2);
    const border = new THREE.Mesh(borderGeo, new THREE.MeshStandardMaterial({ color: 0xbbbbbb, roughness: 0.8 }));
    border.position.y = 0.03;
    border.receiveShadow = true;
    this.scene.add(border);

    this._createRoads();
  }

  _createRoads() {
    const roadMat = new THREE.MeshStandardMaterial({
      color: 0x1c1c1f,
      roughness: 0.82,
      metalness: 0.1,
      map: this.asphaltTexture
    });

    const createStraightRoad = (width, length, angle, x, z) => {
      // Clone asphalt texture and set scale based on road size
      const rMat = roadMat.clone();
      if (this.asphaltTexture) {
        const tex = this.asphaltTexture.clone();
        tex.repeat.set(width / 4, length / 4);
        rMat.map = tex;
      }

      // 1. Road surface
      const roadGeo = new THREE.PlaneGeometry(width, length);
      roadGeo.rotateX(-Math.PI / 2);
      const road = new THREE.Mesh(roadGeo, rMat);
      road.position.set(x, 0.02, z);
      road.rotation.y = angle;
      road.receiveShadow = true;
      this.scene.add(road);

      const hwGroup = new THREE.Group();
      hwGroup.position.set(x, 0, z);
      hwGroup.rotation.y = angle;

      // 2. Curbs
      const curbGeo = new THREE.BoxGeometry(0.3, 0.16, length);
      const curbMat = new THREE.MeshStandardMaterial({ color: 0xd1d5db, roughness: 0.75 });
      
      const curbL = new THREE.Mesh(curbGeo, curbMat);
      curbL.position.set(-width / 2 - 0.15, 0.08, 0);
      curbL.castShadow = true;
      curbL.receiveShadow = true;
      hwGroup.add(curbL);

      const curbR = new THREE.Mesh(curbGeo, curbMat);
      curbR.position.set(width / 2 + 0.15, 0.08, 0);
      curbR.castShadow = true;
      curbR.receiveShadow = true;
      hwGroup.add(curbR);

      // 3. Solid yellow lines
      const lineGeo = new THREE.PlaneGeometry(0.08, length);
      lineGeo.rotateX(-Math.PI / 2);
      const yellowLineMat = new THREE.MeshBasicMaterial({ color: 0xeab308 });

      const lineL = new THREE.Mesh(lineGeo, yellowLineMat);
      lineL.position.set(-width / 2 + 0.25, 0.025, 0);
      hwGroup.add(lineL);

      const lineR = new THREE.Mesh(lineGeo, yellowLineMat);
      lineR.position.set(width / 2 - 0.25, 0.025, 0);
      hwGroup.add(lineR);

      // 4. Dashed center white line
      const dashGeo = new THREE.PlaneGeometry(0.12, 3.0);
      dashGeo.rotateX(-Math.PI / 2);
      const whiteDashMat = new THREE.MeshBasicMaterial({ color: 0xdddddd });
      
      for (let pos = -length / 2 + 5; pos < length / 2; pos += 12) {
        const dash = new THREE.Mesh(dashGeo, whiteDashMat);
        dash.position.set(0, 0.025, pos);
        hwGroup.add(dash);
      }

      this.scene.add(hwGroup);
    };

    createStraightRoad(12, 500, 0, 0, -250); // North highway
    createStraightRoad(12, 500, 0, 0, 250);  // South highway
    createStraightRoad(12, 500, Math.PI / 2, -250, 0); // West highway
    createStraightRoad(12, 500, Math.PI / 2, 250, 0);  // East highway
  }

  // ── SCENIC WATER LAKE & ROAD BRIDGE ──────────────────────────────
  _createScenicLake() {
    // Add a lake on the West side of the map (intersecting the West highway)
    // Water plane
    const waterGeo = new THREE.PlaneGeometry(80, 220);
    waterGeo.rotateX(-Math.PI / 2);
    
    // Reflective glassy water material
    const waterMat = new THREE.MeshStandardMaterial({
      color: 0x0ea5e9, // bright cyan-blue water
      roughness: 0.1,
      metalness: 0.8,
      transparent: true,
      opacity: 0.82
    });
    
    const water = new THREE.Mesh(waterGeo, waterMat);
    // Sit slightly depressed into terrain
    water.position.set(-180, -0.05, 0);
    this.scene.add(water);

    // Place a bridge structure spanning over the lake for the West highway
    const bridgeGroup = new THREE.Group();
    bridgeGroup.position.set(-180, 0, 0);

    // Concrete support deck
    const deckGeo = new THREE.BoxGeometry(80, 0.4, 12.8);
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.7 });
    const deck = new THREE.Mesh(deckGeo, deckMat);
    deck.position.y = 0.22;
    deck.receiveShadow = true;
    bridgeGroup.add(deck);

    // Arch concrete support pillars under the bridge
    const pillarGeo = new THREE.CylinderGeometry(1.5, 1.5, 4.0, 12);
    const pillarMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.8 });
    
    for (let offset = -30; offset <= 30; offset += 20) {
      const pillarL = new THREE.Mesh(pillarGeo, pillarMat);
      pillarL.position.set(offset, -1.8, -5.5);
      bridgeGroup.add(pillarL);

      const pillarR = pillarL.clone();
      pillarR.position.z = 5.5;
      bridgeGroup.add(pillarR);
    }

    // Concrete side barriers / guardrails
    const barrierGeo = new THREE.BoxGeometry(80, 0.8, 0.3);
    const barrierMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.85 });
    
    const barL = new THREE.Mesh(barrierGeo, barrierMat);
    barL.position.set(0, 0.82, -6.2);
    barL.castShadow = true;
    bridgeGroup.add(barL);

    const barR = barL.clone();
    barR.position.z = 6.2;
    bridgeGroup.add(barR);

    this.scene.add(bridgeGroup);
  }

  // ── MAJESTIC MOUNTAINS BACKGROUND ────────────────────────────────
  _createDistantMountains() {
    const mountainMat = new THREE.MeshStandardMaterial({
      color: 0x475569, // slate grey rock
      roughness: 0.95,
      metalness: 0.05,
      flatShading: true
    });

    const createPeak = (x, z, scaleRadius, height) => {
      const geom = new THREE.ConeGeometry(scaleRadius, height, 5);
      geom.rotateX(0.04); // slight offset lean
      
      const peak = new THREE.Mesh(geom, mountainMat);
      peak.position.set(x, height / 2 - 2, z);
      peak.castShadow = true;
      peak.receiveShadow = true;
      this.scene.add(peak);

      // Add white snow caps on top
      const capHeight = height * 0.28;
      const capGeo = new THREE.ConeGeometry(scaleRadius * 0.28, capHeight, 5);
      const capMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
      const cap = new THREE.Mesh(capGeo, capMat);
      cap.position.set(x, height - capHeight/2 - 2, z);
      this.scene.add(cap);
    };

    // Plant 14 majestic mountain peaks around the map boundaries
    const ringRadius = 320;
    for (let i = 0; i < 14; i++) {
      const angle = (i / 14) * Math.PI * 2;
      const x = Math.cos(angle) * ringRadius;
      const z = Math.sin(angle) * ringRadius;
      
      // Skip highways exits so they don't block the visual highway continuation
      const isNearHighway = (Math.abs(x) < 30) || (Math.abs(z) < 30);
      if (!isNearHighway) {
        const radius = 45 + Math.random() * 30;
        const height = 45 + Math.random() * 40;
        createPeak(x, z, radius, height);
      }
    }
  }

  // ── STUNT PLACES ──────────────────────────────────────────────────
  _createStuntMeshes() {
    const scaffoldMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.9, roughness: 0.2 });
    
    // 1. Small Ramp
    const ramp1 = this.ramps[0];
    const ramp1Width = ramp1.xMax - ramp1.xMin;
    const ramp1Length = Math.abs(ramp1.zEnd - ramp1.zStart);
    
    const ramp1Geo = new THREE.BoxGeometry(ramp1Width, 0.2, ramp1Length);
    const angle1 = Math.atan2(ramp1.heightMax, ramp1Length);
    ramp1Geo.rotateX(-angle1);
    
    const platingMat = new THREE.MeshStandardMaterial({
      color: 0x18181b,
      roughness: 0.4,
      metalness: 0.95
    });

    const ramp1Mesh = new THREE.Mesh(ramp1Geo, platingMat);
    ramp1Mesh.position.set(
      (ramp1.xMin + ramp1.xMax)/2,
      ramp1.heightMax / 2,
      (ramp1.zStart + ramp1.zEnd)/2
    );
    ramp1Mesh.castShadow = true;
    ramp1Mesh.receiveShadow = true;
    this.scene.add(ramp1Mesh);

    const guard1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.4, ramp1Length), scaffoldMat);
    guard1.rotation.x = -angle1;
    guard1.position.copy(ramp1Mesh.position).add(new THREE.Vector3(ramp1Width/2 + 0.06, 0.15, 0));
    this.scene.add(guard1);

    const guard2 = guard1.clone();
    guard2.position.x = ramp1Mesh.position.x - (ramp1Width/2 + 0.06);
    this.scene.add(guard2);

    // 2. Large Ramp
    const ramp2 = this.ramps[1];
    const ramp2Width = ramp2.xMax - ramp2.xMin;
    const ramp2Length = Math.abs(ramp2.zEnd - ramp2.zStart);
    
    const ramp2Geo = new THREE.BoxGeometry(ramp2Width, 0.3, ramp2Length);
    const angle2 = Math.atan2(ramp2.heightMax, ramp2Length);
    ramp2Geo.rotateX(-angle2);
    
    const ramp2Mesh = new THREE.Mesh(ramp2Geo, platingMat);
    ramp2Mesh.position.set(
      (ramp2.xMin + ramp2.xMax)/2,
      ramp2.heightMax / 2,
      (ramp2.zStart + ramp2.zEnd)/2
    );
    ramp2Mesh.castShadow = true;
    ramp2Mesh.receiveShadow = true;
    this.scene.add(ramp2Mesh);

    const pillarGeo = new THREE.CylinderGeometry(0.3, 0.3, ramp2.heightMax);
    const pil1 = new THREE.Mesh(pillarGeo, scaffoldMat);
    pil1.position.set(ramp2.xMin + 1, ramp2.heightMax / 2, ramp2.zEnd + 2);
    this.scene.add(pil1);
    const pil2 = pil1.clone();
    pil2.position.x = ramp2.xMax - 1;
    this.scene.add(pil2);

    // 3. Stunt Loop-de-loop
    const loop = this.ramps[2];
    const loopGroup = new THREE.Group();
    loopGroup.position.set(0, loop.radius, (loop.zStart + loop.zEnd)/2);
    
    const trackWidth = loop.xMax - loop.xMin;
    const torusGeo = new THREE.TorusGeometry(loop.radius, trackWidth/2, 24, 60, Math.PI * 2);
    torusGeo.rotateY(Math.PI / 2);
    
    const trackMat = new THREE.MeshStandardMaterial({
      color: 0x1e293b,
      roughness: 0.6,
      metalness: 0.8,
      side: THREE.DoubleSide
    });
    
    const loopTrack = new THREE.Mesh(torusGeo, trackMat);
    loopTrack.castShadow = true;
    loopTrack.receiveShadow = true;
    loopGroup.add(loopTrack);
    
    const supportGeo = new THREE.CylinderGeometry(0.2, 0.2, loop.radius * 2);
    
    const supL = new THREE.Mesh(supportGeo, scaffoldMat);
    supL.position.set(-loop.radius - 1, -loop.radius/2, 0);
    supL.rotation.z = Math.PI / 6;
    loopGroup.add(supL);
    
    const supR = new THREE.Mesh(supportGeo, scaffoldMat);
    supR.position.set(loop.radius + 1, -loop.radius/2, 0);
    supR.rotation.z = -Math.PI / 6;
    loopGroup.add(supR);

    for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 4) {
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.25, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff0000 })
      );
      beacon.position.set(
        -trackWidth / 2 - 0.2,
        loop.radius * Math.sin(angle),
        loop.radius * Math.cos(angle)
      );
      loopGroup.add(beacon);
      this.blinkingLights.push(beacon);
    }

    this.scene.add(loopGroup);
  }

  // ── HEIGHT & SLOPE MATCHERS ───────────────────────────────────────
  _calculateProceduralHeight(x, z) {
    const distanceToCenter = Math.sqrt(x*x + z*z);
    
    if (distanceToCenter < 60) {
      return 0; 
    }

    // Flat roads check
    if (Math.abs(x) < 8 && Math.abs(z) < 250) return 0;
    if (Math.abs(z) < 8 && Math.abs(x) < 250) return 0;

    // Flat stunt zones
    if (x > 8 && x < 22 && z > -65 && z < -40) return 0;
    if (x > -50 && x < -30 && z > -105 && z < -70) return 0;
    if (x > -8 && x < 8 && z > 65 && z < 100) return 0;

    // Flat lake zone
    if (x > -220 && x < -140 && Math.abs(z) < 110) return -0.5;

    let h = 4.2 * Math.sin(x * 0.015) * Math.cos(z * 0.015);
    h += 1.2 * Math.sin(x * 0.05) * Math.sin(z * 0.05);
    
    if (distanceToCenter < 120) {
      const blend = (distanceToCenter - 60) / 60;
      h *= blend;
    }

    return h;
  }

  getGroundHeightAndNormal(x, z) {
    let height = this._calculateProceduralHeight(x, z);
    let pitch = 0;
    let roll = 0;

    // Check stunt ramps heights
    for (const ramp of this.ramps) {
      if (x >= ramp.xMin && x <= ramp.xMax && z <= ramp.zStart && z >= ramp.zEnd) {
        if (ramp.type === 'linear') {
          const progress = (z - ramp.zStart) / (ramp.zEnd - ramp.zStart);
          const rampHeight = progress * ramp.heightMax;
          if (rampHeight > height) {
            height = rampHeight;
            pitch = -Math.atan2(ramp.heightMax, Math.abs(ramp.zEnd - ramp.zStart));
            roll = 0;
            return { height, pitch, roll };
          }
        }
      }
      
      if (ramp.id === 'loop-de-loop') {
        if (x >= ramp.xMin && x <= ramp.xMax && z >= ramp.zStart && z <= ramp.zEnd) {
          const length = ramp.zEnd - ramp.zStart;
          const progress = (z - ramp.zStart) / length;
          const theta = progress * Math.PI * 2;
          const loopHeight = ramp.radius - ramp.radius * Math.cos(theta);
          
          height = loopHeight;
          pitch = -theta;
          roll = 0;
          return { height, pitch, roll };
        }
      }
    }

    // Bridge height override on West Highway (-180, 0)
    // Bridge spans Z in [-6.4, 6.4] over Lake (X in [-220, -140])
    if (Math.abs(z) < 6.4 && x > -220 && x < -140) {
      height = 0.42; // road bridge level
      pitch = 0;
      roll = 0;
      return { height, pitch, roll };
    }

    const delta = 1.0;
    const hL = this._calculateProceduralHeight(x - delta, z);
    const hR = this._calculateProceduralHeight(x + delta, z);
    const hD = this._calculateProceduralHeight(x, z - delta);
    const hU = this._calculateProceduralHeight(x, z + delta);

    pitch = Math.atan2(hD - hU, 2 * delta);
    roll = Math.atan2(hL - hR, 2 * delta);

    return { height, pitch, roll };
  }

  // ── PROCEDURAL ELEMENTS (CITY SCENE & VEGETATION) ─────────────────
  _generateProceduralElements() {
    // ── PHOTOREALISTIC BUILDING TEXTURE FACTORY ──
    const makeFacadeTex = (glassR, glassG, glassB, frameR, frameG, frameB, cols, rows, seed) => {
      const W = 256, H = 512;
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const cx = cv.getContext('2d');

      // Base curtain wall — tinted glass colour with subtle gradient
      const grad = cx.createLinearGradient(0, 0, W, H);
      const toHex = (r,g,b) => '#' + [r,g,b].map(v=>v.toString(16).padStart(2,'0')).join('');
      grad.addColorStop(0,   toHex(glassR,          glassG,          glassB));
      grad.addColorStop(0.5, toHex(Math.min(255,glassR+20), Math.min(255,glassG+20), Math.min(255,glassB+20)));
      grad.addColorStop(1,   toHex(glassR,          glassG,          glassB));
      cx.fillStyle = grad;
      cx.fillRect(0, 0, W, H);

      const cw = W / cols;
      const rh = H / rows;

      // Individual window panes with variety
      let rng = seed || 12345;
      const rand = () => { rng = (rng * 1664525 + 1013904223) & 0xffffffff; return (rng >>> 0) / 0xffffffff; };

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const wx = c * cw + 2;
          const wy = r * rh + 2;
          const ww = cw - 4;
          const wh = rh - 4;

          // Varied glass pane brightness per pane
          const bright = 0.85 + rand() * 0.3;
          const pr = Math.min(255, Math.round(glassR * bright));
          const pg = Math.min(255, Math.round(glassG * bright));
          const pb = Math.min(255, Math.round(glassB * bright));
          cx.fillStyle = toHex(pr, pg, pb);
          cx.fillRect(wx, wy, ww, wh);

          // Subtle sky reflection highlight stripe on upper pane
          const refGrad = cx.createLinearGradient(wx, wy, wx, wy + wh * 0.45);
          refGrad.addColorStop(0,   `rgba(200,220,255,0.22)`);
          refGrad.addColorStop(1,   `rgba(200,220,255,0)`);
          cx.fillStyle = refGrad;
          cx.fillRect(wx, wy, ww, wh * 0.45);
        }
      }

      // Structural spandrel bands (horizontal concrete bands between rows)
      cx.fillStyle = toHex(frameR, frameG, frameB);
      for (let r = 0; r <= rows; r++) {
        cx.fillRect(0, r * rh, W, 2);
      }
      // Vertical mullion grid
      for (let c = 0; c <= cols; c++) {
        cx.fillRect(c * cw, 0, 2, H);
      }

      // Random dark windows (blinds / office off)
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() < 0.15) {
            cx.fillStyle = 'rgba(0,0,0,0.55)';
            cx.fillRect(c * cw + 2, r * rh + 2, cw - 4, rh - 4);
          }
        }
      }

      const tex = new THREE.CanvasTexture(cv);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      return tex;
    };

    const makeEmissiveTex = (cols, rows, seed, warmth = 0.55) => {
      const W = 128, H = 256;
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const cx = cv.getContext('2d');
      cx.fillStyle = '#000';
      cx.fillRect(0, 0, W, H);

      const cw = W / cols, rh = H / rows;
      let rng = seed || 99999;
      const rand = () => { rng = (rng * 1664525 + 1013904223) & 0xffffffff; return (rng >>> 0) / 0xffffffff; };

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          if (rand() < warmth) {
            // Warm yellow-white office glow
            const t = rand();
            const cr = Math.round(255);
            const cg = Math.round(210 + t * 40);
            const cb = Math.round(100 + t * 60);
            cx.fillStyle = `rgb(${cr},${cg},${cb})`;
            cx.fillRect(c * cw + 1, r * rh + 1, cw - 2, rh - 2);
          }
        }
      }
      const tex = new THREE.CanvasTexture(cv);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      return tex;
    };

    // Concrete podium texture
    const makePodiumTex = () => {
      const W = 256, H = 128;
      const cv = document.createElement('canvas');
      cv.width = W; cv.height = H;
      const cx = cv.getContext('2d');
      cx.fillStyle = '#4a5568';
      cx.fillRect(0, 0, W, H);
      // Concrete noise
      for (let i = 0; i < 4000; i++) {
        const px = Math.random() * W, py = Math.random() * H;
        const v = 60 + Math.floor(Math.random() * 20 - 10);
        cx.fillStyle = `rgb(${v+68},${v+75},${v+90})`;
        cx.fillRect(px, py, 1 + Math.random() * 1.5, 1 + Math.random() * 1.5);
      }
      // Horizontal panel lines
      cx.strokeStyle = '#333a45';
      cx.lineWidth = 1;
      for (let y = 0; y < H; y += 16) {
        cx.beginPath(); cx.moveTo(0, y); cx.lineTo(W, y); cx.stroke();
      }
      const tex = new THREE.CanvasTexture(cv);
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      return tex;
    };

    const podiumTex = makePodiumTex();

    // 1. Advanced Architectural Skyscraper Builder
    const buildBuilding = (x, z, w, d, h, style = 'stepped', glassColor = 0, seed = 1) => {
      const bGroup = new THREE.Group();
      bGroup.position.set(x, 0, z);

      // ── Select glass tint palette per building ──
      const palettes = [
        { r: 15,  g: 30,  b: 65,  fr: 55, fg: 65, fb: 85  }, // Deep midnight blue
        { r: 10,  g: 45,  b: 35,  fr: 45, fg: 70, fb: 60  }, // Emerald green glass
        { r: 50,  g: 20,  b: 60,  fr: 65, fg: 50, fb: 75  }, // Dark amethyst
        { r: 60,  g: 40,  b: 15,  fr: 75, fg: 65, fb: 50  }, // Warm bronze
        { r: 10,  g: 35,  b: 55,  fr: 40, fg: 60, fb: 80  }, // Steel blue
        { r: 20,  g: 20,  b: 20,  fr: 50, fg: 50, fb: 55  }, // Gunmetal grey
      ];
      const pal = palettes[glassColor % palettes.length];
      const cols = 6 + (seed % 3);  // 6–8 columns
      const rows = 14 + (seed % 5); // 14–18 rows

      const facadeTex = makeFacadeTex(pal.r, pal.g, pal.b, pal.fr, pal.fg, pal.fb, cols, rows, seed * 7919);
      const emissiveTex = makeEmissiveTex(cols, rows, seed * 3571);

      // Glass curtain-wall material
      const glassMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(pal.r/255, pal.g/255, pal.b/255).multiplyScalar(1.6),
        roughness: 0.08,
        metalness: 0.92,
        map: facadeTex,
        emissiveMap: emissiveTex,
        emissive: new THREE.Color(1.0, 0.85, 0.5),
        emissiveIntensity: 0.0
      });

      // Structural concrete/steel frame
      const frameMat = new THREE.MeshStandardMaterial({
        color: new THREE.Color(pal.fr/255, pal.fg/255, pal.fb/255),
        roughness: 0.82,
        metalness: 0.18
      });

      // Podium / ground-level concrete material
      const podiumMat = new THREE.MeshStandardMaterial({
        color: 0x56657a,
        roughness: 0.88,
        metalness: 0.12,
        map: podiumTex.clone()
      });
      if (podiumMat.map) { podiumMat.map.repeat.set(w / 8, 1); }

      // ── CONCRETE PODIUM BASE (0 → 5 m) ──
      const podiumH = 5.0;
      const podGeo = new THREE.BoxGeometry(w + 2.0, podiumH, d + 2.0);
      const pod = new THREE.Mesh(podGeo, podiumMat);
      pod.position.y = podiumH / 2;
      pod.castShadow = true;
      pod.receiveShadow = true;
      bGroup.add(pod);

      // Podium corner pilasters (thick vertical fins)
      const pilasterMat = new THREE.MeshStandardMaterial({ color: 0x3d4a5c, roughness: 0.9, metalness: 0.1 });
      const pCorners = [[-1,-1],[1,-1],[-1,1],[1,1]];
      pCorners.forEach(([sx, sz]) => {
        const pilGeo = new THREE.BoxGeometry(1.2, podiumH, 1.2);
        const pil = new THREE.Mesh(pilGeo, pilasterMat);
        pil.position.set(sx * (w / 2 + 0.6), podiumH / 2, sz * (d / 2 + 0.6));
        pil.castShadow = true;
        bGroup.add(pil);
      });

      // Podium cornice cap slab
      const corniceGeo = new THREE.BoxGeometry(w + 2.8, 0.35, d + 2.8);
      const corniceSlab = new THREE.Mesh(corniceGeo, pilasterMat);
      corniceSlab.position.y = podiumH + 0.17;
      corniceSlab.castShadow = true;
      bGroup.add(corniceSlab);

      // Ground floor lobby glass curtain — full-height transparent panes
      const lobbyGlassMat = new THREE.MeshStandardMaterial({
        color: 0x9dd4f7,
        roughness: 0.04,
        metalness: 0.85,
        transparent: true,
        opacity: 0.62
      });
      const lobbyGlassGeo = new THREE.BoxGeometry(w + 1.6, podiumH - 0.4, d + 1.6);
      const lobbyGlass = new THREE.Mesh(lobbyGlassGeo, lobbyGlassMat);
      lobbyGlass.position.y = podiumH / 2;
      bGroup.add(lobbyGlass);

      // Lobby entrance canopy overhang
      const canopyGeo = new THREE.BoxGeometry(w * 0.55, 0.22, 3.2);
      const canopyMat = new THREE.MeshStandardMaterial({ color: 0x2d3a4a, roughness: 0.6, metalness: 0.6 });
      const canopy = new THREE.Mesh(canopyGeo, canopyMat);
      canopy.position.set(0, podiumH - 0.6, d / 2 + 1.6);
      canopy.castShadow = true;
      bGroup.add(canopy);
      // Canopy support rods
      for (let cx2 = -1; cx2 <= 1; cx2 += 2) {
        const rodGeo = new THREE.CylinderGeometry(0.07, 0.07, podiumH - 0.6, 6);
        const rod = new THREE.Mesh(rodGeo, new THREE.MeshStandardMaterial({ color: 0x8892a0, metalness: 0.95, roughness: 0.1 }));
        rod.position.set(cx2 * w * 0.2, (podiumH - 0.6) / 2, d / 2 + 1.6);
        bGroup.add(rod);
      }

      // ── HELPER: Curtain-wall tower section with per-floor spandrel slabs ──
      const buildTowerSection = (width, depth, height, startY, mat) => {
        facadeTex.repeat.set(width / 5, height / 6);
        emissiveTex.repeat.set(width / 5, height / 6);

        const towerGeo = new THREE.BoxGeometry(width, height, depth);
        const tower = new THREE.Mesh(towerGeo, mat);
        tower.position.y = startY + height / 2;
        tower.castShadow = true;
        tower.receiveShadow = true;
        bGroup.add(tower);
        this.buildings.push(tower);

        // Per-floor spandrel bands (thin concrete slabs at each floor)
        const floorSpacing = 3.6;
        const numFloors = Math.floor(height / floorSpacing);
        const spandrelGeo = new THREE.BoxGeometry(width + 0.15, 0.28, depth + 0.15);
        for (let f = 0; f <= numFloors; f++) {
          const sp = new THREE.Mesh(spandrelGeo, frameMat);
          sp.position.y = startY + f * floorSpacing;
          sp.receiveShadow = true;
          bGroup.add(sp);
        }

        // Vertical corner mullions (full-height fins)
        const mullW = 0.4;
        const corners4 = [
          [-width/2, -depth/2], [ width/2, -depth/2],
          [-width/2,  depth/2], [ width/2,  depth/2]
        ];
        const mullGeo = new THREE.BoxGeometry(mullW, height, mullW);
        corners4.forEach(([mx, mz]) => {
          const mull = new THREE.Mesh(mullGeo, frameMat);
          mull.position.set(mx, startY + height / 2, mz);
          mull.castShadow = true;
          bGroup.add(mull);
        });

        return tower;
      };

      // ── HELPER: Same but cylindrical ──
      const buildCylinderSection = (radius, height, startY, mat) => {
        const cylGeo = new THREE.CylinderGeometry(radius, radius, height, 28);
        const cyl = new THREE.Mesh(cylGeo, mat);
        cyl.position.y = startY + height / 2;
        cyl.castShadow = true;
        cyl.receiveShadow = true;
        bGroup.add(cyl);
        this.buildings.push(cyl);

        // Circular spandrel ring bands
        const ringSpacing = 3.6;
        const numRings = Math.floor(height / ringSpacing);
        for (let r = 0; r <= numRings; r++) {
          const ringGeo = new THREE.TorusGeometry(radius + 0.05, 0.12, 8, 28);
          const ring = new THREE.Mesh(ringGeo, frameMat);
          ring.rotation.x = Math.PI / 2;
          ring.position.y = startY + r * ringSpacing;
          bGroup.add(ring);
        }

        // Vertical fin ribs evenly distributed
        const numRibs = 12;
        const ribGeo = new THREE.BoxGeometry(0.3, height, 0.3);
        for (let rb = 0; rb < numRibs; rb++) {
          const ang = (rb / numRibs) * Math.PI * 2;
          const rib = new THREE.Mesh(ribGeo, frameMat);
          rib.position.set(Math.cos(ang) * (radius + 0.05), startY + height / 2, Math.sin(ang) * (radius + 0.05));
          rib.castShadow = true;
          bGroup.add(rib);
        }
      };

      const towerStartY = podiumH + 0.35; // above cornice
      const towerH = h - towerStartY;
      const matClone = glassMat.clone();

      if (style === 'cylindrical') {
        const r = Math.min(w, d) / 2 - 0.2;
        buildCylinderSection(r, towerH, towerStartY, matClone);

        // Cylindrical podium base wider skirt
        const skirtGeo = new THREE.CylinderGeometry(r + 1.8, r + 2.4, 1.2, 28);
        const skirt = new THREE.Mesh(skirtGeo, frameMat);
        skirt.position.y = towerStartY - 0.6;
        skirt.castShadow = true;
        bGroup.add(skirt);

      } else if (style === 'stepped') {
        // 3-tier setback skyscraper (Art Deco inspired)
        const t1H = towerH * 0.55;
        const t2H = towerH * 0.28;
        const t3H = towerH * 0.17;

        buildTowerSection(w,         d,         t1H, towerStartY,           matClone.clone());
        buildTowerSection(w * 0.75,  d * 0.75,  t2H, towerStartY + t1H,     matClone.clone());
        buildTowerSection(w * 0.50,  d * 0.50,  t3H, towerStartY + t1H + t2H, matClone.clone());

        // Step setback decorative ledge caps
        const ledgeMat = frameMat.clone();
        [[w + 0.5, d + 0.5, towerStartY + t1H],
         [w * 0.75 + 0.5, d * 0.75 + 0.5, towerStartY + t1H + t2H]].forEach(([lw, ld, ly]) => {
          const ledge = new THREE.Mesh(new THREE.BoxGeometry(lw, 0.45, ld), ledgeMat);
          ledge.position.y = ly + 0.22;
          ledge.castShadow = true;
          bGroup.add(ledge);
        });

      } else if (style === 'truss') {
        // John Hancock X-brace skyscraper
        buildTowerSection(w, d, towerH, towerStartY, matClone);

        const trussMat = new THREE.MeshStandardMaterial({ color: 0x1a2233, metalness: 0.97, roughness: 0.08 });
        const addBrace = (p1, p2) => {
          const dist = p1.distanceTo(p2);
          const rodGeo = new THREE.CylinderGeometry(0.22, 0.22, dist, 8);
          const rod = new THREE.Mesh(rodGeo, trussMat);
          rod.position.copy(p1).add(p2).multiplyScalar(0.5);
          const dir = new THREE.Vector3().subVectors(p2, p1).normalize();
          rod.quaternion.setFromUnitVectors(new THREE.Vector3(0,1,0), dir);
          rod.castShadow = true;
          bGroup.add(rod);
        };

        const hs = towerH, ys = towerStartY;
        const hw2 = w / 2, hd2 = d / 2;
        // Split into 3 X-panels vertically
        for (let seg = 0; seg < 3; seg++) {
          const y0 = ys + seg * hs / 3;
          const y1 = ys + (seg + 1) * hs / 3;
          addBrace(new THREE.Vector3(-hw2, y0, hd2), new THREE.Vector3(hw2, y1, hd2));
          addBrace(new THREE.Vector3( hw2, y0, hd2), new THREE.Vector3(-hw2, y1, hd2));
          addBrace(new THREE.Vector3(-hw2, y0, -hd2), new THREE.Vector3(hw2, y1, -hd2));
          addBrace(new THREE.Vector3( hw2, y0, -hd2), new THREE.Vector3(-hw2, y1, -hd2));
          addBrace(new THREE.Vector3(-hw2, y0, -hd2), new THREE.Vector3(-hw2, y1, hd2));
          addBrace(new THREE.Vector3(-hw2, y0,  hd2), new THREE.Vector3(-hw2, y1, -hd2));
          addBrace(new THREE.Vector3( hw2, y0, -hd2), new THREE.Vector3(hw2, y1, hd2));
          addBrace(new THREE.Vector3( hw2, y0,  hd2), new THREE.Vector3(hw2, y1, -hd2));
        }
      }

      // ── ROOFTOP PACKAGE ──
      const roofY = h;
      const roofMat = new THREE.MeshStandardMaterial({ color: 0x2d3748, roughness: 0.9, metalness: 0.15 });

      // Roof parapet wall
      const parapetGeo = new THREE.BoxGeometry(w + 0.5, 0.9, d + 0.5);
      const parapet = new THREE.Mesh(parapetGeo, frameMat);
      parapet.position.y = roofY + 0.45;
      parapet.castShadow = true;
      bGroup.add(parapet);

      // Roof deck (concrete)
      const roofDeckGeo = new THREE.BoxGeometry(w - 0.2, 0.22, d - 0.2);
      const roofDeck = new THREE.Mesh(roofDeckGeo, roofMat);
      roofDeck.position.y = roofY + 0.11;
      roofDeck.receiveShadow = true;
      bGroup.add(roofDeck);

      // Mechanical penthouse
      const phW = w * 0.45, phD = d * 0.45, phH = 3.5;
      const phGeo = new THREE.BoxGeometry(phW, phH, phD);
      const ph = new THREE.Mesh(phGeo, frameMat);
      ph.position.set(-w * 0.15, roofY + phH / 2 + 0.22, -d * 0.15);
      ph.castShadow = true;
      bGroup.add(ph);

      // HVAC cooling units (clustered)
      const hvacMat = new THREE.MeshStandardMaterial({ color: 0x64748b, roughness: 0.85 });
      for (let hv = 0; hv < 3; hv++) {
        const hvGeo = new THREE.BoxGeometry(1.4 + hv * 0.3, 1.1 + hv * 0.2, 2.0);
        const hvac = new THREE.Mesh(hvGeo, hvacMat);
        hvac.position.set(w * 0.25 - hv * 1.8, roofY + 0.55 + hv * 0.1, d * 0.22 - hv * 0.6);
        hvac.castShadow = true;
        bGroup.add(hvac);
        // HVAC fan grille circle
        const fanGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.08, 12);
        const fan = new THREE.Mesh(fanGeo, new THREE.MeshStandardMaterial({ color: 0x374151, roughness: 0.7, metalness: 0.6 }));
        fan.position.set(w * 0.25 - hv * 1.8, roofY + 1.15 + hv * 0.1, d * 0.22 - hv * 0.6);
        bGroup.add(fan);
      }

      // Water tower (cylindrical tank on legs)
      const tankR = 1.2, tankH = 2.2;
      const tankGeo = new THREE.CylinderGeometry(tankR, tankR * 0.9, tankH, 12);
      const tank = new THREE.Mesh(tankGeo, new THREE.MeshStandardMaterial({ color: 0x8b6914, roughness: 0.75, metalness: 0.3 }));
      tank.position.set(w * 0.3, roofY + tankH / 2 + 2.2, -d * 0.3);
      tank.castShadow = true;
      bGroup.add(tank);
      // Tank legs
      for (let tl = 0; tl < 4; tl++) {
        const ang = (tl / 4) * Math.PI * 2 + Math.PI / 4;
        const legGeo = new THREE.CylinderGeometry(0.07, 0.07, 2.2, 6);
        const leg = new THREE.Mesh(legGeo, new THREE.MeshStandardMaterial({ color: 0x5c4a1a, metalness: 0.8, roughness: 0.3 }));
        leg.position.set(
          w * 0.3 + Math.cos(ang) * (tankR * 0.7),
          roofY + 1.1,
          -d * 0.3 + Math.sin(ang) * (tankR * 0.7)
        );
        bGroup.add(leg);
      }

      // Helipad
      const heliR = Math.min(w, d) * 0.28;
      const heliGeo = new THREE.CylinderGeometry(heliR, heliR, 0.18, 20);
      const heli = new THREE.Mesh(heliGeo, new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.88 }));
      heli.position.set(w * 0.1, roofY + 0.31, d * 0.25);
      heli.castShadow = true;
      bGroup.add(heli);
      // Helipad "H" ring marking
      const heliRingGeo = new THREE.RingGeometry(heliR * 0.78, heliR * 0.85, 20);
      heliRingGeo.rotateX(-Math.PI / 2);
      const heliMark = new THREE.Mesh(heliRingGeo, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide }));
      heliMark.position.set(w * 0.1, roofY + 0.42, d * 0.25);
      bGroup.add(heliMark);

      // Communications spire
      const spireH = 8.0 + (seed % 4) * 2.0;
      const spireGeo = new THREE.CylinderGeometry(0.06, 0.22, spireH, 8);
      const spire = new THREE.Mesh(spireGeo, new THREE.MeshStandardMaterial({ color: 0x0f1a2b, metalness: 0.98, roughness: 0.05 }));
      spire.position.set(w * 0.28, roofY + spireH / 2 + 0.22, d * 0.28);
      spire.castShadow = true;
      bGroup.add(spire);

      // Spire mid-ring dish
      const dishGeo = new THREE.CylinderGeometry(0.6, 0.6, 0.12, 16, 1, true);
      const dish = new THREE.Mesh(dishGeo, new THREE.MeshStandardMaterial({ color: 0x1e293b, metalness: 0.9, roughness: 0.15 }));
      dish.position.set(w * 0.28, roofY + spireH * 0.55, d * 0.28);
      bGroup.add(dish);

      // Aviation warning beacon (red blinker at top of spire)
      const beacon = new THREE.Mesh(
        new THREE.SphereGeometry(0.22, 10, 10),
        new THREE.MeshBasicMaterial({ color: 0xff2200 })
      );
      beacon.position.set(w * 0.28, roofY + spireH + 0.22, d * 0.28);
      bGroup.add(beacon);
      this.blinkingLights.push(beacon);

      // Secondary roof beacon on penthouse
      const beacon2 = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 8, 8),
        new THREE.MeshBasicMaterial({ color: 0xff4400 })
      );
      beacon2.position.set(-w * 0.15, roofY + phH + 0.4, -d * 0.15);
      bGroup.add(beacon2);
      this.blinkingLights.push(beacon2);

      this.scene.add(bGroup);

      // Obstacle collision boundary
      this.obstacles.push({
        position: new THREE.Vector3(x, 0, z),
        radius: Math.max(w, d) / 1.5
      });
    };

    // Predefined city layout — each building has unique glass tint (0-5) and seed
    buildBuilding(-62, -62, 18, 18, 50, 'stepped',    0, 3);  // midnight blue stepped
    buildBuilding( 62, -62, 18, 18, 52, 'truss',      4, 7);  // steel-blue truss
    buildBuilding(-62,  62, 18, 18, 48, 'truss',      1, 11); // emerald truss
    buildBuilding( 62,  62, 18, 18, 55, 'stepped',    3, 5);  // bronze stepped
    buildBuilding(-95, -35, 18, 18, 68, 'cylindrical',2, 13); // amethyst cylinder
    buildBuilding( 95, -35, 18, 18, 68, 'cylindrical',5, 17); // gunmetal cylinder
    buildBuilding(-95,  35, 20, 16, 62, 'stepped',    4, 2);  // steel-blue stepped
    buildBuilding( 95,  35, 20, 16, 62, 'truss',      0, 9);  // midnight truss

    // 2. High-Quality Trees
    const createTree = (x, z) => {
      const terrainH = this._calculateProceduralHeight(x, z);
      const treeGroup = new THREE.Group();
      treeGroup.position.set(x, terrainH, z);

      // Trunk
      const trunkGeo = new THREE.CylinderGeometry(0.14, 0.26, 2.0, 8);
      const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4033, roughness: 0.9 });
      const trunk = new THREE.Mesh(trunkGeo, trunkMat);
      trunk.position.y = 1.0;
      trunk.castShadow = true;
      treeGroup.add(trunk);

      // Foliage
      const foliageMat = new THREE.MeshStandardMaterial({
        color: 0x14532d,
        roughness: 0.95,
        metalness: 0.05,
        flatShading: false
      });
      
      const sphereGeo = new THREE.SphereGeometry(1.2, 8, 8);
      
      const leafC = new THREE.Mesh(sphereGeo, foliageMat);
      leafC.position.set(0, 2.6, 0);
      leafC.castShadow = true;
      treeGroup.add(leafC);

      const leafL = new THREE.Mesh(sphereGeo, foliageMat.clone());
      leafL.material.color.setHex(0x15803d);
      leafL.position.set(-0.5, 2.3, 0.3);
      leafL.scale.setScalar(0.95);
      leafL.castShadow = true;
      treeGroup.add(leafL);

      const leafR = new THREE.Mesh(sphereGeo, foliageMat.clone());
      leafR.material.color.setHex(0x16a34a);
      leafR.position.set(0.5, 2.4, -0.3);
      leafR.scale.setScalar(0.9);
      leafR.castShadow = true;
      treeGroup.add(leafR);

      this.scene.add(treeGroup);

      this.obstacles.push({
        position: new THREE.Vector3(x, 0, z),
        radius: 0.6
      });
    };

    // Plant 180 trees
    for (let i = 0; i < 180; i++) {
      const dist = 72 + Math.random() * 238;
      const angle = Math.random() * Math.PI * 2;
      const x = Math.sin(angle) * dist;
      const z = Math.cos(angle) * dist;
      
      const onRoad = (Math.abs(x) < 18 && Math.abs(z) < 260) || (Math.abs(z) < 18 && Math.abs(x) < 260);
      const inStuntZone = (x > 5 && x < 25 && z > -70 && z < -35) || (x > -50 && x < -25 && z > -110 && z < -65) || (Math.abs(x) < 10 && z > 60 && z < 105);
      const inLakeZone = x > -230 && x < -130 && Math.abs(z) < 120;
      
      if (!onRoad && !inStuntZone && !inLakeZone) {
        createTree(x, z);
      }
    }

    // 3. Streetlights
    const createStreetlight = (x, z, angle) => {
      const lightGroup = new THREE.Group();
      lightGroup.position.set(x, 0, z);
      lightGroup.rotation.y = angle;

      const poleGeo = new THREE.CylinderGeometry(0.08, 0.12, 5.0, 8);
      const poleMat = new THREE.MeshStandardMaterial({ color: 0x475569, metalness: 0.8 });
      const pole = new THREE.Mesh(poleGeo, poleMat);
      pole.position.y = 2.5;
      pole.castShadow = true;
      lightGroup.add(pole);

      const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 1.2, 8), poleMat);
      arm.rotation.z = Math.PI / 2;
      arm.position.set(0.6, 4.9, 0);
      lightGroup.add(arm);

      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 8, 8), new THREE.MeshBasicMaterial({ color: 0x333333 }));
      bulb.position.set(1.2, 4.85, 0);
      lightGroup.add(bulb);

      const pl = new THREE.PointLight(0xfef08a, 0, 15, 1.2);
      pl.position.set(1.2, 4.6, 0);
      pl.castShadow = false;
      lightGroup.add(pl);

      this.scene.add(lightGroup);
      this.streetlights.push({ group: lightGroup, bulb, pointLight: pl });
    };

    for (let r = 60; r < 240; r += 32) {
      createStreetlight(-7.5, -r, 0);
      createStreetlight( 7.5, -r, Math.PI);
      createStreetlight(-7.5,  r, 0);
      createStreetlight( 7.5,  r, Math.PI);
      
      // West road crosses bridge (only add streetlights if not in lake zone)
      if (r < 140 || r > 220) {
        createStreetlight(-r, -7.5, -Math.PI/2);
        createStreetlight(-r,  7.5,  Math.PI/2);
      }
      createStreetlight( r, -7.5, -Math.PI/2);
      createStreetlight( r,  7.5,  Math.PI/2);
    }
  }

  // ── COLLECTIBLE RINGS ─────────────────────────────────────────────
  _createCollectibles() {
    const ringGeo = new THREE.TorusGeometry(1.6, 0.16, 8, 24);
    const ringMat = new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0284c7,
      roughness: 0.1,
      metalness: 0.95
    });

    const spawnRing = (x, y, z) => {
      const mesh = new THREE.Mesh(ringGeo, ringMat.clone());
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      this.scene.add(mesh);
      this.collectibles.push({
        mesh,
        position: new THREE.Vector3(x, y, z),
        radius: 2.2,
        collected: false
      });
    };

    spawnRing(15, 6.2, -68);
    spawnRing(-40, 10.5, -108);
    
    const loopZCenter = 82.5;
    spawnRing(0, 1.6, loopZCenter - 7.5);
    spawnRing(0, 7.5, loopZCenter);
    spawnRing(0, 1.6, loopZCenter + 7.5);

    // Lake bridge ring
    spawnRing(-180, 2.2, 0);

    spawnRing(0, 2.2, -120);
    spawnRing(0, 2.2, -220);
    spawnRing(0, 2.2, 120);
    spawnRing(0, 2.2, 220);
    spawnRing(-120, 2.2, 0);
    spawnRing(120, 2.2, 0);
  }

  // ── RENDER TICK ACTIONS ───────────────────────────────────────────
  update(dt, carPos, onCollectCallback) {
    if (this.starsMesh && this.starsMesh.visible) {
      this.starsMesh.rotation.y += 0.015 * dt;
    }

    this.clouds.forEach(cloud => {
      cloud.position.x += cloud.userData.speed * dt;
      if (cloud.position.x > 350) {
        cloud.position.x = -350;
      }
    });

    if (this.blinkingLights.length > 0) {
      const alpha = 0.5 + Math.sin(Date.now() * 0.005) * 0.5;
      this.blinkingLights.forEach(beacon => {
        beacon.material.opacity = alpha;
        beacon.material.color.setRGB(0.3 + alpha * 0.7, 0, 0);
      });
    }

    this.collectibles.forEach(ring => {
      if (!ring.collected) {
        ring.mesh.rotation.y += 2.0 * dt;
        ring.mesh.rotation.x += 0.5 * dt;
        const pulse = 1.0 + Math.sin(Date.now() * 0.006) * 0.08;
        ring.mesh.scale.set(pulse, pulse, pulse);

        const dist = carPos.distanceTo(ring.position);
        if (dist < ring.radius) {
          ring.collected = true;
          this.scene.remove(ring.mesh);
          ring.mesh.geometry.dispose();
          ring.mesh.material.dispose();
          onCollectCallback(ring);
        }
      }
    });

    this.collectibles = this.collectibles.filter(ring => !ring.collected);
  }

  // ── DYNAMIC TIME TRANSITIONS ──────────────────────────────────────
  setTimeOfDay(mode) {
    let skyColorGrad, sunColor, sunIntensity, sunY, ambientIntensity;
    let isNight = false;

    switch (mode) {
      case 'sunset':
        skyColorGrad = ['#1e1b4b', '#b45309', '#fdba74'];
        sunColor = 0xfc6a03;
        sunIntensity = 0.8;
        ambientIntensity = 0.45;
        sunY = 15;
        break;
        
      case 'night':
        skyColorGrad = ['#020617', '#090d16', '#020617'];
        sunColor = 0x8899aa;
        sunIntensity = 0.2;
        ambientIntensity = 0.15;
        sunY = -60;
        isNight = true;
        break;
        
      case 'day':
      default:
        skyColorGrad = ['#0284c7', '#38bdf8', '#e0f2fe'];
        sunColor = 0xfffcf0;
        sunIntensity = 1.4;
        ambientIntensity = 0.75;
        sunY = 160;
        break;
    }

    if (this.skyContext) {
      const grad = this.skyContext.createLinearGradient(0, 0, 0, 128);
      grad.addColorStop(0.0, skyColorGrad[0]);
      grad.addColorStop(0.65, skyColorGrad[1]);
      grad.addColorStop(1.0, skyColorGrad[2]);
      this.skyContext.fillStyle = grad;
      this.skyContext.fillRect(0, 0, 2, 128);
      this.skyTexture.needsUpdate = true;
    }

    this.ambientLight.intensity = ambientIntensity;
    this.hemiLight.color.setHex(isNight ? 0x090d16 : 0xdbeafe);
    this.hemiLight.groundColor.setHex(isNight ? 0x012c01 : 0x14532d);

    this.dirLight.intensity = sunIntensity;
    this.dirLight.color.setHex(sunColor);
    this.dirLight.position.y = sunY;
    
    // Fog transition
    const fogColorHex = isNight ? 0x020617 : (mode === 'sunset' ? 0xb45309 : 0xbae6fd);
    if (this.scene.fog) {
      this.scene.fog.color.setHex(fogColorHex);
      this.scene.fog.density = isNight ? 0.004 : 0.002;
    }

    if (this.starsMesh) {
      this.starsMesh.visible = isNight;
      this.starsMesh.material.opacity = isNight ? 0.8 : 0.0;
    }

    this.streetlights.forEach(sl => {
      if (isNight) {
        sl.bulb.material.color.setHex(0xfef08a);
        sl.pointLight.intensity = 8.0;
      } else {
        sl.bulb.material.color.setHex(0x333333);
        sl.pointLight.intensity = 0;
      }
    });

    this.buildings.forEach(building => {
      building.material.emissiveIntensity = isNight ? 1.5 : 0.0;
    });

    return isNight;
  }

  getCollidableObstacles() {
    return this.obstacles;
  }
}
