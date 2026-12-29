import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { TransitAudio } from './audio';
import { buildBusModel, type BusModelHandle } from './models/bus';
import { buildCityEnvironment, type CityBuildResult } from './models/city';
import { sampleTrackAtS, type RoadTrack, wrapS } from './road';
import {
  buildHudSnapshot,
  createEmptyInput,
  createInitialState,
  startGame,
  stepSimulation,
} from './sim';
import { createSkyGradientTexture } from './textures';
import {
  type CameraMode,
  type HudSnapshot,
  type InputState,
  LIVERY_PRESETS,
  type LiveryId,
  type RouteId,
  ROUTES,
  type SimulationState,
} from './types';

const BEST_SCORE_KEY = 'metroline_best_score_v1';

const TRAFFIC_COLORS = [0xeae7e0, 0x3b5978, 0xc98a6b, 0x2c343d, 0x628075];

const PARTICLE_COUNT = 48;

interface Particle {
  active: boolean;
  life: number;
  maxLife: number;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  color: THREE.Color;
  scale: number;
}

export interface EngineCallbacks {
  onHudUpdate: (snapshot: HudSnapshot) => void;
  onTrackChange: (track: RoadTrack) => void;
}

function detectSoftwareGl(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function readBestScore(): number {
  try {
    const raw = window.localStorage.getItem(BEST_SCORE_KEY);
    const num = raw ? Number(raw) : 0;
    return Number.isFinite(num) && num > 0 ? Math.round(num) : 0;
  } catch {
    return 0;
  }
}

function writeBestScore(score: number): void {
  try {
    window.localStorage.setItem(BEST_SCORE_KEY, String(Math.round(score)));
  } catch {
    // ignore storage errors
  }
}

// Pre-allocated module-scope scratch objects (zero GC inside render loop)
const _camTarget = new THREE.Vector3();
const _camDesired = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _pMat = new THREE.Matrix4();
const _pPos = new THREE.Vector3();
const _pScale = new THREE.Vector3();
const _pQuat = new THREE.Quaternion();

export class MetrolineEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private isSoftwareGl: boolean;
  private sunLight: THREE.DirectionalLight;
  private city: CityBuildResult | null = null;
  private busModel: BusModelHandle;
  private audio = new TransitAudio();
  private state: SimulationState;
  private track: RoadTrack;
  private input: InputState = createEmptyInput();
  private particleMesh: THREE.InstancedMesh;
  private particles: Particle[] = [];
  private particleCursor = 0;

  private frameId = 0;
  private disposed = false;
  private lastTime = 0;
  private elapsed = 0;
  private hudTimer = 0;
  private lastPhase = '';
  private lastScore = -1;
  private lastStop = -1;
  private skyTex: THREE.CanvasTexture;
  private resizeObserver: ResizeObserver;

  private currentCamPos = new THREE.Vector3();
  private currentLookAt = new THREE.Vector3();
  private cameraSnapped = false;

  constructor(container: HTMLElement, callbacks: EngineCallbacks, autostart = false) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();

    const width = Math.max(1, container.clientWidth || window.innerWidth);
    const height = Math.max(1, container.clientHeight || window.innerHeight);

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.08;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.setAttribute('data-testid', 'game-canvas');
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    // WebGL context loss safety
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.handleContextRestored);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xdce8f2);
    this.scene.fog = new THREE.Fog(0xdce8f2, 135, 340);

    // Procedural Studio Environment Reflections (active on every device)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();

    // Subtle sunlit gradient sky dome
    this.skyTex = createSkyGradientTexture();
    const skyGeo = new THREE.SphereGeometry(420, 20, 14);
    const skyMat = new THREE.MeshBasicMaterial({
      map: this.skyTex,
      side: THREE.BackSide,
      fog: false,
      depthWrite: false,
    });
    const skyDome = new THREE.Mesh(skyGeo, skyMat);
    this.scene.add(skyDome);

    // Balanced warm/cool outdoor studio lighting rig (1 shadow-casting directional key)
    const hemi = new THREE.HemisphereLight(0xcbe2fa, 0x857b6d, 0.92);
    this.scene.add(hemi);

    this.sunLight = new THREE.DirectionalLight(0xfff1d6, 2.05);
    this.sunLight.position.set(60, 88, 52);
    if (!this.isSoftwareGl) {
      this.sunLight.castShadow = true;
      this.sunLight.shadow.mapSize.width = 1024;
      this.sunLight.shadow.mapSize.height = 1024;
      this.sunLight.shadow.camera.near = 10;
      this.sunLight.shadow.camera.far = 220;
      const d = 58;
      this.sunLight.shadow.camera.left = -d;
      this.sunLight.shadow.camera.right = d;
      this.sunLight.shadow.camera.top = d;
      this.sunLight.shadow.camera.bottom = -d;
      this.sunLight.shadow.bias = -0.0005;
      this.sunLight.shadow.normalBias = 0.025;
    }
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Subtle cool rim backlight separating dark glass & bodywork from warm skyline
    const rim = new THREE.DirectionalLight(0x9ec5ea, 0.48);
    rim.position.set(-70, 35, -60);
    this.scene.add(rim);

    // Camera
    this.camera = new THREE.PerspectiveCamera(48, width / height, 0.4, 580);

    // Pooled instanced particle ring buffer (sparks, dust, celebration confetti)
    const pGeo = new THREE.BoxGeometry(0.28, 0.28, 0.28);
    const pMat = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.4,
      emissive: 0x333333,
    });
    this.particleMesh = new THREE.InstancedMesh(pGeo, pMat, PARTICLE_COUNT);
    this.particleMesh.frustumCulled = false;
    this.scene.add(this.particleMesh);
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      this.particles.push({
        active: false,
        life: 0,
        maxLife: 0.6,
        pos: new THREE.Vector3(0, -100, 0),
        vel: new THREE.Vector3(),
        color: new THREE.Color(0xffffff),
        scale: 0,
      });
      _pPos.set(0, -100, 0);
      _pScale.setScalar(0.001);
      _pMat.compose(_pPos, _pQuat, _pScale);
      this.particleMesh.setMatrixAt(i, _pMat);
      this.particleMesh.setColorAt(i, this.particles[i].color);
    }
    this.particleMesh.instanceMatrix.needsUpdate = true;
    if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;

    // Initial simulation & world geometry
    const init = createInitialState('civic', readBestScore(), 'vermilion', 'chase');
    this.state = init.state;
    this.track = init.track;
    this.callbacks.onTrackChange(this.track);

    const routeDef = ROUTES[this.state.routeId];
    this.busModel = buildBusModel(
      this.state.liveryId,
      `${routeDef.number} ${routeDef.name}`,
    );
    this.scene.add(this.busModel.root);

    this.rebuildCity();
    this.syncVisuals(0.016, true);

    if (autostart) {
      this.start();
    } else {
      document.body.dataset.state = 'title';
      this.pushHud(true);
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Bind listeners
    window.addEventListener('keydown', this.handleKeyDown);
    window.addEventListener('keyup', this.handleKeyUp);
    window.addEventListener('blur', this.handleBlur);
    document.addEventListener('visibilitychange', this.handleVisibility);

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastTime = performance.now();
    this.tick();
  }

  private rebuildCity(): void {
    if (this.city) {
      this.scene.remove(this.city.root);
      this.city.dispose();
      this.city = null;
    }
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.city = buildCityEnvironment(this.track, maxAniso, TRAFFIC_COLORS);
    this.scene.add(this.city.root);
  }

  private emitParticles(
    x: number,
    y: number,
    z: number,
    count: number,
    hex: number,
    speed: number,
    upward: number,
  ): void {
    for (let i = 0; i < count; i++) {
      const p = this.particles[this.particleCursor];
      this.particleCursor = (this.particleCursor + 1) % PARTICLE_COUNT;
      p.active = true;
      p.life = 0;
      p.maxLife = 0.4 + Math.random() * 0.42;
      p.pos.set(x + (Math.random() - 0.5) * 0.8, y, z + (Math.random() - 0.5) * 0.8);
      const ang = Math.random() * Math.PI * 2;
      const spd = (0.35 + Math.random() * 0.85) * speed;
      p.vel.set(Math.cos(ang) * spd, upward * (0.6 + Math.random() * 0.7), Math.sin(ang) * spd);
      p.color.setHex(hex);
      p.scale = 0.7 + Math.random() * 0.6;
    }
  }

  private updateParticles(dt: number): void {
    let anyChange = false;
    for (let i = 0; i < PARTICLE_COUNT; i++) {
      const p = this.particles[i];
      if (!p.active) continue;
      anyChange = true;
      p.life += dt;
      if (p.life >= p.maxLife) {
        p.active = false;
        _pPos.set(0, -100, 0);
        _pScale.setScalar(0.001);
        _pMat.compose(_pPos, _pQuat, _pScale);
        this.particleMesh.setMatrixAt(i, _pMat);
        continue;
      }
      p.vel.y -= 13.5 * dt;
      p.pos.addScaledVector(p.vel, dt);
      if (p.pos.y < 0.08) {
        p.pos.y = 0.08;
        p.vel.y *= -0.35;
      }
      const s = p.scale * (1 - p.life / p.maxLife);
      _pScale.setScalar(Math.max(0.01, s));
      _pMat.compose(p.pos, _pQuat, _pScale);
      this.particleMesh.setMatrixAt(i, _pMat);
      this.particleMesh.setColorAt(i, p.color);
    }
    if (anyChange) {
      this.particleMesh.instanceMatrix.needsUpdate = true;
      if (this.particleMesh.instanceColor) this.particleMesh.instanceColor.needsUpdate = true;
    }
  }

  private syncVisuals(dt: number, snapCamera = false): void {
    const bus = this.state.bus;
    this.busModel.root.position.set(bus.x, 0, bus.z);
    this.busModel.root.rotation.y = bus.heading;

    // Suspension roll/pitch + subtle idle micro-breath when parked
    const idleBounce = this.state.phase === 'title' ? Math.sin(this.elapsed * 2.1) * 0.012 : 0;
    this.busModel.bodyTilt.position.y = idleBounce;
    this.busModel.bodyTilt.rotation.x = bus.pitch;
    this.busModel.bodyTilt.rotation.z = bus.roll;

    // Wheels steer & spin
    for (const fw of this.busModel.frontWheels) {
      fw.rotation.y = bus.steerAngle;
    }
    for (const wm of this.busModel.allWheelMeshes) {
      wm.rotation.x = bus.wheelSpin;
    }

    // Animated pneumatic double sliding doors on curb side (-X)
    const slide = bus.doorOpen * 0.88;
    this.busModel.doorFront.position.z = 2.65 + slide;
    this.busModel.doorFront.position.x = -1.35 - Math.min(1, bus.doorOpen * 3) * 0.06;
    this.busModel.doorRear.position.z = 1.68 - slide;
    this.busModel.doorRear.position.x = -1.35 - Math.min(1, bus.doorOpen * 3) * 0.06;

    // Dynamic lights
    this.busModel.brakeLightMat.emissiveIntensity = bus.braking ? 2.4 : 0.45;
    this.busModel.reverseLightMat.emissiveIntensity = bus.reversing ? 2.2 : 0.05;

    // Keep shadow frustum centered snugly around the bus
    this.sunLight.position.set(bus.x + 56, 86, bus.z + 48);
    this.sunLight.target.position.set(bus.x, 0, bus.z);
    this.sunLight.target.updateMatrixWorld();

    // Traffic meshes
    if (this.city) {
      for (let i = 0; i < this.city.trafficMeshes.length; i++) {
        const car = this.state.traffic[i];
        const mesh = this.city.trafficMeshes[i];
        if (!car) continue;
        mesh.group.position.set(car.x, 0, car.z);
        mesh.group.rotation.y = car.heading;
        mesh.brakeMat.emissiveIntensity = car.braking ? 2.2 : 0.35;
      }

      // Stop bay indicators, rotating beacon diamond & animated boarding passengers
      const activeIdx = this.state.currentStopIndex;
      for (let i = 0; i < this.city.stopVisuals.length; i++) {
        const sv = this.city.stopVisuals[i];
        const isCurrent = i === activeIdx && this.state.phase !== 'title';
        const isCompleted = i < activeIdx || (this.state.endReason === 'completed');
        sv.bayFrame.visible = isCurrent;
        if (isCurrent) {
          sv.beacon.rotation.y = this.elapsed * 1.4;
          sv.beacon.position.y = 7.4 + Math.sin(this.elapsed * 2.6) * 0.45;
        }
        // Passengers smoothly walk toward bus door as they board, then disappear
        const boardingHere =
          this.state.boarding.active && this.state.boarding.stopIndex === i;
        for (let p = 0; p < sv.passengers.length; p++) {
          const fig = sv.passengers[p];
          if (isCompleted) {
            fig.visible = false;
            continue;
          }
          if (boardingHere && p < this.state.boarding.boarded) {
            fig.visible = false;
            continue;
          }
          fig.visible = true;
          if (boardingHere && p === this.state.boarding.boarded && bus.doorOpen > 0.35) {
            // Walk active passenger toward the bus door (-X side in bus frame)
            const doorX = bus.x + Math.sin(bus.heading) * 2.1 - Math.cos(bus.heading) * 1.45;
            const doorZ = bus.z + Math.cos(bus.heading) * 2.1 + Math.sin(bus.heading) * 1.45;
            const f = Math.min(1, this.state.boarding.timer / this.state.boarding.perPassengerSec);
            const home = sv.passengerHome[p];
            fig.position.lerpVectors(home, _pPos.set(doorX, 0.08, doorZ), f);
            fig.position.y += Math.abs(Math.sin(f * Math.PI * 3)) * 0.1;
          } else {
            fig.position.copy(sv.passengerHome[p]);
          }
        }
      }

      // Guide chevrons leading smoothly ahead along the road from bus toward next stop
      const nextStop = this.track.stops[Math.min(activeIdx, this.track.stops.length - 1)];
      const laneOff = this.track.route.roadHalfWidth * 0.42;
      const showChevrons = this.state.phase === 'playing' && nextStop !== undefined;
      for (let i = 0; i < this.city.guideChevronCount; i++) {
        if (!showChevrons) {
          _dummy.position.set(0, -50, 0);
          _dummy.scale.setScalar(0.001);
          _dummy.updateMatrix();
          this.city.guideChevrons.setMatrixAt(i, _dummy.matrix);
          continue;
        }
        const sDist = wrapS(bus.roadS + 10 + i * 11, this.track.totalLength);
        const sp = sampleTrackAtS(this.track, sDist);
        _dummy.position.set(sp.x + sp.nx * laneOff, 0.075, sp.z + sp.nz * laneOff);
        // Chevron shape tip points along -Z after rotateX(-PI/2), so +PI points forward
        _dummy.rotation.set(0, Math.atan2(sp.tx, sp.tz) + Math.PI, 0);
        const wave = 0.85 + Math.sin(this.elapsed * 4.5 - i * 0.65) * 0.18;
        _dummy.scale.set(wave, 1, wave);
        _dummy.updateMatrix();
        this.city.guideChevrons.setMatrixAt(i, _dummy.matrix);
      }
      this.city.guideChevrons.instanceMatrix.needsUpdate = true;
    }

    // Update camera rig
    this.updateCamera(dt, snapCamera || !this.cameraSnapped);
    this.cameraSnapped = true;
  }

  private updateCamera(dt: number, instant: boolean): void {
    const bus = this.state.bus;
    const fwdX = Math.sin(bus.heading);
    const fwdZ = Math.cos(bus.heading);
    const rightX = -Math.cos(bus.heading);
    const rightZ = Math.sin(bus.heading);

    if (this.state.phase === 'title') {
      // Dramatic front-3/4 architectural hero shot showcasing LED sign, headlights & curb door side
      const ang = bus.heading + 0.56 + Math.sin(this.elapsed * 0.22) * 0.1;
      _camDesired.set(
        bus.x + Math.sin(ang) * 15.2 - rightX * 1.8,
        4.45 + Math.sin(this.elapsed * 0.18) * 0.4,
        bus.z + Math.cos(ang) * 15.2 - rightZ * 1.8,
      );
      _camTarget.set(bus.x - rightX * 1.2 + fwdX * 0.8, 1.8, bus.z - rightZ * 1.2 + fwdZ * 0.8);
      this.camera.fov = 44;
      this.camera.updateProjectionMatrix();
    } else if (this.state.cameraMode === 'hood') {
      // Low panoramic driver windshield camera
      _camDesired.set(
        bus.x + fwdX * 3.85 - rightX * 0.38,
        2.32,
        bus.z + fwdZ * 3.85 - rightZ * 0.38,
      );
      _camTarget.set(bus.x + fwdX * 26, 1.85, bus.z + fwdZ * 26);
      const targetFov = 54 + Math.min(8, Math.abs(bus.speed) * 0.3);
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
    } else if (this.state.cameraMode === 'diorama') {
      // Crisp elevated architectural diorama 3/4 follow camera framing bus centrally
      _camDesired.set(
        bus.x - fwdX * 15 + rightX * 13,
        19.5,
        bus.z - fwdZ * 15 + rightZ * 13,
      );
      _camTarget.set(bus.x + fwdX * 4.5, 1.2, bus.z + fwdZ * 4.5);
      this.camera.fov += (40 - this.camera.fov) * (1 - Math.exp(-5 * dt));
      this.camera.updateProjectionMatrix();
    } else {
      // Smooth third-person transit chase camera with subtle turn framing & speed FOV kick
      const speedNorm = Math.min(1, Math.abs(bus.speed) / 24);
      const dist = 13.8 + speedNorm * 2.2;
      const height = 5.45 + speedNorm * 0.6;
      const sideLead = -bus.steerAngle * 3.2;
      _camDesired.set(
        bus.x - fwdX * dist + rightX * sideLead,
        height,
        bus.z - fwdZ * dist + rightZ * sideLead,
      );
      _camTarget.set(bus.x + fwdX * 8.5, 2.05, bus.z + fwdZ * 8.5);
      const targetFov = 48 + speedNorm * 8.5;
      this.camera.fov += (targetFov - this.camera.fov) * (1 - Math.exp(-6 * dt));
      this.camera.updateProjectionMatrix();
    }

    if (instant) {
      this.currentCamPos.copy(_camDesired);
      this.currentLookAt.copy(_camTarget);
    } else {
      const k = this.state.cameraMode === 'hood' ? 18 : 6.8;
      const alpha = 1 - Math.exp(-k * dt);
      this.currentCamPos.lerp(_camDesired, alpha);
      this.currentLookAt.lerp(_camTarget, alpha);
    }

    // Apply decaying trauma*trauma impact shake
    const shake = this.state.cameraTrauma * this.state.cameraTrauma;
    const sx = shake > 0.001 ? (Math.random() - 0.5) * shake * 0.95 : 0;
    const sy = shake > 0.001 ? (Math.random() - 0.5) * shake * 0.65 : 0;

    this.camera.position.set(
      this.currentCamPos.x + sx,
      this.currentCamPos.y + sy,
      this.currentCamPos.z,
    );
    this.camera.lookAt(this.currentLookAt);
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (gl && typeof gl.fenceSync === 'function') {
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const st = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (st === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    } else {
      this.frameId = window.setTimeout(cb, 90);
    }
  }

  private tick = (): void => {
    if (this.disposed) return;

    const now = performance.now();
    const rawDt = Math.max(0.001, (now - this.lastTime) / 1000);
    this.lastTime = now;
    const dt = Math.min(rawDt, 0.05);
    this.elapsed += dt;

    // Advance pure game simulation
    const events = stepSimulation(this.state, this.track, this.input, dt);

    // Handle audio & particle feedback events
    for (const ev of events) {
      switch (ev.type) {
        case 'door_open':
          this.audio.playDoorHiss(true);
          break;
        case 'door_close':
          this.audio.playDoorHiss(false);
          break;
        case 'board_passenger':
          this.audio.playBoardingChime(ev.intensity);
          this.emitParticles(ev.x, 1.8, ev.z, 5, 0x1b7f62, 4.2, 5.2);
          break;
        case 'stop_complete':
          this.audio.playStopComplete();
          this.emitParticles(ev.x, 2.2, ev.z, 14, 0xe8452c, 6.5, 7.5);
          break;
        case 'collision':
          this.audio.playCollision(ev.intensity);
          this.emitParticles(ev.x, 1.0, ev.z, 16, 0xf59e0b, 8.5, 6.2);
          break;
        case 'curb_scrape':
          this.audio.playCollision(ev.intensity * 0.45);
          this.emitParticles(ev.x, 0.35, ev.z, 6, 0xd8d5cc, 4.0, 3.0);
          break;
        case 'horn':
          this.audio.playHorn();
          break;
        case 'victory':
          this.audio.playVictory();
          this.emitParticles(ev.x, 3.2, ev.z, 24, 0xe8452c, 9.0, 10.0);
          writeBestScore(this.state.bestScore);
          break;
        case 'gameover':
          this.audio.playDefeat();
          writeBestScore(this.state.bestScore);
          break;
      }
    }

    // Update continuous electric motor hum
    this.audio.updateMotor(Math.abs(this.state.bus.speed), this.state.phase === 'playing');

    this.updateParticles(dt);
    this.syncVisuals(dt);

    // Sync body dataset state attribute for testing & styling
    if (document.body.dataset.state !== this.state.phase) {
      document.body.dataset.state = this.state.phase;
    }

    // Throttle React HUD updates (~12Hz or instant on major transitions)
    this.hudTimer += dt;
    const majorChange =
      this.state.phase !== this.lastPhase ||
      this.state.score !== this.lastScore ||
      this.state.currentStopIndex !== this.lastStop;
    if (majorChange || this.hudTimer >= 0.085) {
      this.pushHud(false);
    }

    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(this.tick);
    } else {
      this.frameId = requestAnimationFrame(this.tick);
    }
  };

  private pushHud(force: boolean): void {
    if (force || this.state.phase !== this.lastPhase || this.hudTimer >= 0 || true) {
      this.hudTimer = 0;
      this.lastPhase = this.state.phase;
      this.lastScore = this.state.score;
      this.lastStop = this.state.currentStopIndex;
      this.callbacks.onHudUpdate(buildHudSnapshot(this.state, this.track));
    }
  }

  public start(): void {
    this.audio.unlock();
    this.clearInputs();
    startGame(this.state, this.track);
    this.cameraSnapped = false;
    document.body.dataset.state = 'playing';
    this.pushHud(true);
  }

  public togglePause(): void {
    if (this.state.phase === 'playing') {
      this.state.phase = 'paused';
      this.clearInputs();
      this.audio.updateMotor(0, false);
      document.body.dataset.state = 'paused';
      this.pushHud(true);
    } else if (this.state.phase === 'paused') {
      this.state.phase = 'playing';
      this.clearInputs();
      document.body.dataset.state = 'playing';
      this.pushHud(true);
    }
  }

  public returnToTitle(): void {
    this.clearInputs();
    this.audio.updateMotor(0, false);
    const fresh = createInitialState(
      this.state.routeId,
      this.state.bestScore,
      this.state.liveryId,
      this.state.cameraMode,
    );
    this.state = fresh.state;
    this.track = fresh.track;
    this.cameraSnapped = false;
    document.body.dataset.state = 'title';
    this.pushHud(true);
  }

  public selectRoute(routeId: RouteId): void {
    if (this.state.routeId === routeId) return;
    const prevPhase = this.state.phase;
    const fresh = createInitialState(
      routeId,
      this.state.bestScore,
      this.state.liveryId,
      this.state.cameraMode,
    );
    this.state = fresh.state;
    this.track = fresh.track;
    this.callbacks.onTrackChange(this.track);
    const def = ROUTES[routeId];
    const livery = LIVERY_PRESETS.find((l) => l.id === this.state.liveryId) ?? LIVERY_PRESETS[0];
    this.busModel.setDestinationLabel(`${def.number} ${def.name}`, livery.primary);
    this.rebuildCity();
    this.cameraSnapped = false;
    if (prevPhase === 'playing') {
      this.start();
    } else {
      this.syncVisuals(0.016, true);
      this.pushHud(true);
    }
  }

  public setLivery(liveryId: LiveryId): void {
    this.state.liveryId = liveryId;
    this.busModel.setLivery(liveryId);
    this.pushHud(true);
  }

  public setCameraMode(mode: CameraMode): void {
    this.state.cameraMode = mode;
    this.pushHud(true);
  }

  public cycleCamera(): void {
    const order: CameraMode[] = ['chase', 'hood', 'diorama'];
    const idx = order.indexOf(this.state.cameraMode);
    this.setCameraMode(order[(idx + 1) % order.length]);
  }

  public toggleMute(): boolean {
    const next = !this.audio.isMuted();
    this.audio.setMuted(next);
    return next;
  }

  public triggerDoorToggle(): void {
    this.audio.unlock();
    this.input.doorTogglePressed = true;
  }

  public setVirtualInput(key: keyof Omit<InputState, 'doorTogglePressed' | 'hornPressed'>, down: boolean): void {
    this.audio.unlock();
    this.input[key] = down;
  }

  private clearInputs(): void {
    this.input.forward = false;
    this.input.backward = false;
    this.input.left = false;
    this.input.right = false;
    this.input.brake = false;
    this.input.doorTogglePressed = false;
    this.input.hornPressed = false;
  }

  private handleKeyDown = (e: KeyboardEvent): void => {
    this.audio.unlock();
    const code = e.code;

    if (
      ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)
    ) {
      e.preventDefault();
    }

    if (this.state.phase === 'title' && (code === 'Enter' || code === 'Space')) {
      this.start();
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.state.phase === 'playing' || this.state.phase === 'paused') {
        this.togglePause();
      }
      return;
    }

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (code === 'KeyC') {
      this.cycleCamera();
      return;
    }

    if (code === 'KeyR' && (this.state.phase === 'playing' || this.state.phase === 'paused' || this.state.phase === 'gameover')) {
      this.start();
      return;
    }

    if (this.state.phase !== 'playing') return;

    switch (code) {
      case 'KeyW':
      case 'ArrowUp':
        this.input.forward = true;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.input.backward = true;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.input.left = true;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.input.right = true;
        break;
      case 'Space':
        this.input.brake = true;
        break;
      case 'KeyB':
      case 'KeyE':
        if (!e.repeat) this.input.doorTogglePressed = true;
        break;
      case 'KeyH':
        if (!e.repeat) this.input.hornPressed = true;
        break;
    }
  };

  private handleKeyUp = (e: KeyboardEvent): void => {
    switch (e.code) {
      case 'KeyW':
      case 'ArrowUp':
        this.input.forward = false;
        break;
      case 'KeyS':
      case 'ArrowDown':
        this.input.backward = false;
        break;
      case 'KeyA':
      case 'ArrowLeft':
        this.input.left = false;
        break;
      case 'KeyD':
      case 'ArrowRight':
        this.input.right = false;
        break;
      case 'Space':
        this.input.brake = false;
        break;
    }
  };

  private handleBlur = (): void => {
    this.clearInputs();
  };

  private handleVisibility = (): void => {
    if (document.hidden) this.clearInputs();
  };

  private handleContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private handleContextRestored = (): void => {
    this.syncVisuals(0.016, true);
  };

  private handleResize(): void {
    const w = Math.max(1, this.container.clientWidth || window.innerWidth);
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('blur', this.handleBlur);
    document.removeEventListener('visibilitychange', this.handleVisibility);
    this.renderer.domElement.removeEventListener('webglcontextlost', this.handleContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.handleContextRestored);
    this.resizeObserver.disconnect();
    this.audio.dispose();
    this.city?.dispose();
    this.skyTex.dispose();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }
}
