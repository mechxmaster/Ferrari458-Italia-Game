export class Controls {
  constructor() {
    this.forward = false;
    this.backward = false;
    this.left = false;
    this.right = false;
    this.handbrake = false;
    this.reset = false;
    this.cameraToggle = false;
    
    this._initKeyboardListeners();
    this._initTouchListeners();
  }

  _initKeyboardListeners() {
    window.addEventListener('keydown', (e) => {
      switch (e.code) {
        case 'ArrowUp':
        case 'KeyW':
          this.forward = true;
          break;
        case 'ArrowDown':
        case 'KeyS':
          this.backward = true;
          break;
        case 'ArrowLeft':
        case 'KeyA':
          this.left = true;
          break;
        case 'ArrowRight':
        case 'KeyD':
          this.right = true;
          break;
        case 'Space':
          this.handbrake = true;
          break;
        case 'KeyR':
          this.reset = true;
          break;
        case 'KeyC':
          this.cameraToggle = true;
          break;
      }
    });

    window.addEventListener('keyup', (e) => {
      switch (e.code) {
        case 'ArrowUp':
        case 'KeyW':
          this.forward = false;
          break;
        case 'ArrowDown':
        case 'KeyS':
          this.backward = false;
          break;
        case 'ArrowLeft':
        case 'KeyA':
          this.left = false;
          break;
        case 'ArrowRight':
        case 'KeyD':
          this.right = false;
          break;
        case 'Space':
          this.handbrake = false;
          break;
        case 'KeyR':
          this.reset = false;
          break;
        case 'KeyC':
          this.cameraToggle = false;
          break;
      }
    });
  }

  _initTouchListeners() {
    // Helper to map pointer events on an element to a controls property
    const mapButton = (elementId, propertyName) => {
      const btn = document.getElementById(elementId);
      if (!btn) return;

      const handlePress = (e) => {
        e.preventDefault();
        this[propertyName] = true;
      };

      const handleRelease = (e) => {
        e.preventDefault();
        this[propertyName] = false;
      };

      btn.addEventListener('pointerdown', handlePress);
      btn.addEventListener('pointerup', handleRelease);
      btn.addEventListener('pointercancel', handleRelease);
      btn.addEventListener('pointerleave', handleRelease);
    };

    // Delay binding until DOM content is loaded to ensure HTML elements exist
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => this._bindAllButtons(mapButton));
    } else {
      this._bindAllButtons(mapButton);
    }
  }

  _bindAllButtons(mapButton) {
    mapButton('btn-left', 'left');
    mapButton('btn-right', 'right');
    mapButton('btn-gas', 'forward');
    mapButton('btn-brake', 'backward');
    mapButton('btn-handbrake', 'handbrake');

    // Reset is a trigger action, handle it on down press
    const resetBtn = document.getElementById('btn-reset');
    if (resetBtn) {
      resetBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.reset = true;
      });
      resetBtn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        this.reset = false;
      });
    }

    // Camera toggle button if it exists
    const camBtn = document.getElementById('btn-camera');
    if (camBtn) {
      camBtn.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.cameraToggle = true;
      });
      camBtn.addEventListener('pointerup', (e) => {
        e.preventDefault();
        this.cameraToggle = false;
      });
    }
  }
}
