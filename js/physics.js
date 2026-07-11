import * as THREE from 'three';

export class Physics {
  constructor(car) {
    this.car = car; // Reference to the 3D car class
    
    // Position and dynamics
    this.position = new THREE.Vector3(0, 0.5, 0);
    this.velocity = new THREE.Vector3(0, 0, 0);
    this.speed = 0; // Scalar speed (can be negative for reverse)
    
    // Rotations (radians)
    this.yaw = 0;   // Y rotation
    this.pitch = 0; // X rotation
    this.roll = 0;  // Z rotation
    
    // Physics constants
    this.gravity = 18.0; // Slightly higher gravity for arcade feel
    this.verticalVelocity = 0;
    this.isOnGround = true;
    
    // Car characteristics
    this.maxSpeed = 55;        // ~200 km/h
    this.maxReverseSpeed = -15; // ~54 km/h
    this.acceleration = 25;    // m/s^2
    this.braking = 40;         // m/s^2
    this.handbrakeDecel = 60;  // High friction when handbraking
    this.friction = 0.985;     // Natural deceleration / air drag
    this.steerSpeed = 2.4;     // Turning rate
    
    // Drifting metrics
    this.isDrifting = false;
    this.grip = 0.15;          // Alignment rate of velocity with heading
    
    // Dimensions for collision
    this.radius = 2.2;
    this.halfWidth = 1.0;
    this.halfLength = 2.2;
    this.carHoverOffset = 0.45; // Height of car origin above ground
  }

  update(dt, controls, world) {
    if (dt > 0.1) dt = 0.1; // Cap dt to avoid huge steps on frame lags

    // 1. Process Steering (Yaw)
    if (this.isOnGround) {
      // Steer responsiveness scales with speed: no steering if stopped,
      // steering reduces slightly at top speed to maintain stability
      const speedRatio = Math.min(1.0, Math.abs(this.speed) / 4.0);
      const highSpeedDamp = Math.max(0.4, 1.0 - (Math.abs(this.speed) / this.maxSpeed) * 0.45);
      let steeringInput = 0;
      
      if (controls.left) steeringInput += 1;
      if (controls.right) steeringInput -= 1;
      
      // Reverse steering flips direction
      const directionFactor = this.speed >= 0 ? 1 : -1;
      this.yaw += steeringInput * this.steerSpeed * speedRatio * highSpeedDamp * directionFactor * dt;
    } else {
      // Air controls: slide pitch and roll slightly using arrow keys for stunts!
      if (controls.forward) this.pitch += 1.5 * dt;
      if (controls.backward) this.pitch -= 1.5 * dt;
      if (controls.left) this.roll -= 1.5 * dt;
      if (controls.right) this.roll += 1.5 * dt;
    }

    // 2. Process Throttle & Braking (Speed)
    if (this.isOnGround) {
      if (controls.forward) {
        // Accelerate forward
        if (this.speed < 0) {
          // Braking while going backward
          this.speed += this.braking * dt;
        } else {
          this.speed += this.acceleration * dt;
        }
      } else if (controls.backward) {
        // Accelerate backward / Brake
        if (this.speed > 0) {
          // Braking while going forward
          this.speed -= this.braking * dt;
        } else {
          this.speed -= this.acceleration * 0.6 * dt; // slower in reverse
        }
      } else {
        // Idle friction
        this.speed *= Math.pow(this.friction, dt * 60);
        if (Math.abs(this.speed) < 0.05) this.speed = 0;
      }

      // Handbrake
      if (controls.handbrake) {
        const brakeDecel = Math.min(Math.abs(this.speed), this.handbrakeDecel * dt);
        this.speed -= Math.sign(this.speed) * brakeDecel;
        this.isDrifting = Math.abs(this.speed) > 10; // Only drift if moving fast
      } else {
        // Drifting happens under hard cornering at speed
        const hardSteer = (controls.left || controls.right) && Math.abs(this.speed) > 22;
        this.isDrifting = hardSteer;
      }

      // Clamp speed
      this.speed = THREE.MathUtils.clamp(this.speed, this.maxReverseSpeed, this.maxSpeed);
    } else {
      // Friction in the air is minimal
      this.speed *= Math.pow(0.995, dt * 60);
    }

    // 3. Translate Heading into 3D Velocity
    // Car forward vector in Three.js standard is local -Z (so we map yaw accordingly)
    const forwardDir = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
    
    if (this.isOnGround) {
      // Grip calculations (Drift slide vs hard grip)
      // If handbraking or drifting, the velocity vector slides (grip is very low)
      // Otherwise, the velocity quickly aligns to the car's heading
      let currentGrip = this.grip;
      if (controls.handbrake) {
        currentGrip = 0.02; // Slippery slide
      } else if (this.isDrifting) {
        currentGrip = 0.05; // Sliding turn
      }

      // Interpolate horizontal velocity towards the forward direction
      const targetVel = forwardDir.clone().multiplyScalar(this.speed);
      
      // Lerp horizontal components
      this.velocity.x = THREE.MathUtils.lerp(this.velocity.x, targetVel.x, currentGrip * (dt * 60));
      this.velocity.z = THREE.MathUtils.lerp(this.velocity.z, targetVel.z, currentGrip * (dt * 60));
      this.velocity.y = 0; // Ground constraint handled separately
    } else {
      // In the air, momentum is preserved. We only apply gravity
      this.verticalVelocity -= this.gravity * dt;
      this.velocity.y = this.verticalVelocity;
    }

    // 4. Update Position & Check Collisions
    // Apply velocity to position
    const nextPos = this.position.clone().addScaledVector(this.velocity, dt);

    // Get ground height and normal (includes terrain + ramps)
    const groundData = world.getGroundHeightAndNormal(nextPos.x, nextPos.z);
    const groundHeight = groundData.height;
    
    // Check if car is above or below ground
    const groundLimit = groundHeight + this.carHoverOffset;

    if (nextPos.y <= groundLimit + 0.05) {
      // Snapping to ground
      if (!this.isOnGround) {
        // Just landed!
        this.isOnGround = true;
        
        // Play landing effects
        const landingSpeed = -this.verticalVelocity;
        if (landingSpeed > 4.5 && this.car.audio) {
          this.car.audio.playLandingSound(landingSpeed);
        }
        
        this.verticalVelocity = 0;
      }
      
      nextPos.y = groundHeight + this.carHoverOffset;
      this.velocity.y = 0;
      
      // Ground orientation alignment
      // Align pitch and roll to the ground normal smoothly
      const targetPitch = groundData.pitch;
      const targetRoll = groundData.roll;
      
      this.pitch = THREE.MathUtils.lerp(this.pitch, targetPitch, 15 * dt);
      this.roll = THREE.MathUtils.lerp(this.roll, targetRoll, 15 * dt);
    } else {
      // In the air
      this.isOnGround = false;
      this.isDrifting = false;
      
      // In the air, slowly recover tilt towards flat ground unless pitch controlled
      if (!controls.forward && !controls.backward) {
        this.pitch = THREE.MathUtils.lerp(this.pitch, 0, 3 * dt);
      }
      if (!controls.left && !controls.right) {
        this.roll = THREE.MathUtils.lerp(this.roll, 0, 3 * dt);
      }
    }

    // Apply collision check with barriers and buildings
    this.position.copy(nextPos);
    this._handleObstacleCollisions(world);
    this._handleBoundaries(world);
  }

  _handleObstacleCollisions(world) {
    const obstacles = world.getCollidableObstacles();
    const carPos2D = new THREE.Vector2(this.position.x, this.position.z);
    
    for (const obs of obstacles) {
      const obsPos2D = new THREE.Vector2(obs.position.x, obs.position.z);
      const dist = carPos2D.distanceTo(obsPos2D);
      const minDistance = this.radius + obs.radius;
      
      if (dist < minDistance) {
        // Collision detected! Calculate bounce vector
        const normal = new THREE.Vector3()
          .copy(this.position)
          .sub(obs.position);
        normal.y = 0; // keep horizontal
        normal.normalize();

        // Push car out of the collision
        const overlap = minDistance - dist;
        this.position.addScaledVector(normal, overlap);
        
        // Bounce physics: reflect velocity along collision normal
        const speedBefore = this.velocity.length();
        const dot = this.velocity.dot(normal);
        
        if (dot < 0) {
          // Reflect horizontal velocity
          const bounceFactor = 0.5; // bounce energy loss
          this.velocity.addScaledVector(normal, -2 * dot * bounceFactor);
          
          // Re-calculate scalar speed based on new velocity direction relative to heading
          const forwardDir = new THREE.Vector3(-Math.sin(this.yaw), 0, -Math.cos(this.yaw));
          this.speed = this.velocity.dot(forwardDir);
          
          // Trigger collision sound and visual effects
          if (speedBefore > 4 && this.car.audio) {
            this.car.audio.playCollisionSound(speedBefore);
          }
          if (obs.onCollide) {
            obs.onCollide(speedBefore);
          }
        }
      }
    }
  }

  _handleBoundaries(world) {
    const size = world.mapSize / 2;
    const boundaryBuffer = 5;
    
    // Check map boundaries (rectangular box)
    if (Math.abs(this.position.x) > size - boundaryBuffer) {
      this.position.x = Math.sign(this.position.x) * (size - boundaryBuffer);
      this.velocity.x *= -0.4;
      this.speed *= -0.4;
      if (this.car.audio && Math.abs(this.speed) > 2) this.car.audio.playCollisionSound(5);
    }
    
    if (Math.abs(this.position.z) > size - boundaryBuffer) {
      this.position.z = Math.sign(this.position.z) * (size - boundaryBuffer);
      this.velocity.z *= -0.4;
      this.speed *= -0.4;
      if (this.car.audio && Math.abs(this.speed) > 2) this.car.audio.playCollisionSound(5);
    }
  }

  resetPosition(x = 0, y = 0.5, z = 0, yaw = 0) {
    this.position.set(x, y + this.carHoverOffset, z);
    this.velocity.set(0, 0, 0);
    this.speed = 0;
    this.yaw = yaw;
    this.pitch = 0;
    this.roll = 0;
    this.verticalVelocity = 0;
    this.isOnGround = true;
    this.isDrifting = false;
  }
}
