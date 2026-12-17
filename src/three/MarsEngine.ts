import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { MarsSoundEngine } from '../audio/soundEngine';
import {
  buildInstrumentResult,
  checkSiteAccess,
  computeMarsEnvironment,
  computePowerConsumptionWatts,
  computeSolarGenerationWatts,
  findNearestCollectible,
  findNearestSite,
  getBatteryCapacityWh,
  getMaxClimbSlopeDeg,
  getMaxDriveSpeedMs,
  isNearStationBay,
  isNearStationTerminal,
  SOL_DURATION_SECONDS,
  stepEnergyAndDust,
  stepWeather,
} from '../game/simulation';
import {
  ROVER_WHEEL_RADIUS,
  ROVER_WHEEL_SPECS,
  SurfaceMobilityMetrics,
  SuspensionState,
  WheelContactSample,
  computeSurfaceMobility,
  createInitialSuspensionState,
  solveRockerBogieSuspension,
} from '../game/suspensionPhysics';
import {
  createInitialThrusterState,
  detectRoverStuck,
  stepThrusterSystem,
  ThrusterState,
} from '../game/thrusterPhysics';
import {
  caveProgress,
  clamp,
  getBiomeAt,
  getSurfaceTypeAt,
  groundHeightAt,
  isInsideCave,
  STATION_BAY_POS,
  terrainNormalAt,
} from '../game/terrainMath';
import {
  CameraMode,
  DustDensity,
  GamePhase,
  InstrumentId,
  InstrumentResult,
  PersistedSaveState,
  RoverTelemetry,
  SpeedMode,
  StuckReason,
  UpgradeId,
  WeatherState,
} from '../game/types';
import { DISCOVERY_SITES } from '../game/worldData';
import {
  ControllerKind,
  EMPTY_GAMEPAD_SNAPSHOT,
  GamepadButtonsState,
  GamepadControlSnapshot,
  isDualSenseGamepad,
  readDualSenseInput,
  selectPreferredGamepad,
} from '../game/gamepad';
import { LoadedMarsAssets, loadMarsRealAssets } from './assetLoader';
import { buildMarsWorld, MarsWorldHandle } from './marsWorldBuilder';
import { createProceduralTextures, ProceduralTextureSet } from './proceduralTextures';
import { buildMarsRover, RoverRig } from './roverBuilder';
import { buildAbandonedStation, StationBuildResult } from './stationBuilder';

export interface EngineCallbacks {
  onTelemetry: (telemetry: RoverTelemetry, solDay: number, solTime: number, clockLabel: string, ambientTempC: number, phaseLabel: string, weather: WeatherState) => void;
  onInstrumentComplete: (result: InstrumentResult, siteDiscoveredId: string | null) => void;
  onInteractPrompt: (action: 'collectible' | 'station' | 'site' | null, targetId: string | null, label?: string | null) => void;
  onShortcutKey: (key: 'map' | 'inventory' | 'pause' | 'help' | 'interact' | 'start' | 'close_modal') => void;
  onToast: (message: string) => void;
}

// Module-scope reusable scratch math objects (zero GC in render loop)
const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _quat = new THREE.Quaternion();
const _qAlign = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _skyDayTop = new THREE.Color(0xb67052);
const _skyDayHor = new THREE.Color(0xd58a5e);
const _skySunsetTop = new THREE.Color(0x3a2b58);
const _skySunsetHor = new THREE.Color(0xc9623e);
const _skyNightTop = new THREE.Color(0x060913);
const _skyNightHor = new THREE.Color(0x161421);
const _fogStorm = new THREE.Color(0xb66039);
const _tmpSkyTop = new THREE.Color();
const _tmpSkyHor = new THREE.Color();

export function detectSoftwareWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export class MarsEngine {
  private container: HTMLElement;
  private callbacks: EngineCallbacks;
  private sound: MarsSoundEngine;
  private isSoftwareGl: boolean;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sunLight: THREE.DirectionalLight;
  private hemiLight: THREE.HemisphereLight;
  private fog: THREE.FogExp2;
  private textures: ProceduralTextureSet;
  private rover: RoverRig;
  private station: StationBuildResult;
  private world: MarsWorldHandle;
  private initialEnvMap: THREE.Texture | null = null;
  private realAssets: LoadedMarsAssets | null = null;

  // Tire tracks ring buffer (per-wheel contact stamping)
  private trackMesh: THREE.InstancedMesh;
  private trackIndex = 0;
  private readonly maxTracks = 840;
  private lastTrackWheelX = [0, 0, 0, 0, 0, 0];
  private lastTrackWheelZ = [18, 18, 18, 18, 18, 18];

  // Wheel dust & pebble scatter particle pool
  private wheelDustPoints: THREE.Points;
  private wheelDustMat: THREE.PointsMaterial;
  private wheelDustPositions: Float32Array;
  private wheelDustVelocities: Float32Array;
  private wheelDustLife: Float32Array;
  private wheelDustMaxLife: Float32Array;
  private readonly wheelDustCount = 160;
  private wheelDustCursor = 0;
  private wheelDustSpawnAccum = 0;

  // Rocker-Bogie suspension & wheel contact raycasting state
  private suspensionState: SuspensionState = createInitialSuspensionState(groundHeightAt(0, 18));
  private wheelContacts: WheelContactSample[] = Array.from({ length: 6 }, () => ({
    rawGroundY: groundHeightAt(0, 18),
    surfaceType: 'fine_dust' as const,
    onRock: false,
  }));
  private wheelWorldCoords: Array<{ x: number; z: number; steerYaw: number }> = Array.from(
    { length: 6 },
    () => ({ x: 0, z: 18, steerYaw: 0 }),
  );
  private wheelRaycaster = new THREE.Raycaster();
  private rayOrigin = new THREE.Vector3();
  private rayDown = new THREE.Vector3(0, -1, 0);
  private lastMobility: SurfaceMobilityMetrics = {
    dominantSurface: 'fine_dust',
    tractionMultiplier: 0.92,
    speedMultiplier: 0.95,
    dustKickIntensity: 0.5,
    rockContactCount: 0,
  };
  private headlightBounceLight: THREE.PointLight;

  // Animation loop state
  private frameId = 0;
  private disposed = false;
  private lastTimeMs = performance.now();
  private elapsedSec = 0;
  private lastTelemetryEmitMs = 0;

  // Simulation state
  private gamePhase: GamePhase = 'title';
  private modalOpen = false;
  private solDay = 1;
  private solTime = 0.42; // Pleasant mid-morning Martian sunlight at start
  private weather: WeatherState = {
    phase: 'clear',
    intensity: 0.05,
    windSpeedMs: 5.2,
    visibilityMeters: 250,
    timerSec: 15,
    durationSec: 75,
  };

  // Rover state
  private roverX = 0;
  private roverZ = 18;
  private roverHeading = 0; // 0 = facing North (-Z) toward Outpost Meridian-4
  private roverSpeed = 0;
  private steerAngle = 0;
  private wheelSpinRad = 0;
  private batteryWh = 540;
  private panelDust = 0.14;
  private headlightsOn = false;
  private speedMode: SpeedMode = 'drive';
  private cameraMode: CameraMode = 'third';
  private dustDensity: DustDensity = 'normal';
  private upgrades: UpgradeId[] = [];
  private highestStoryStage = 0;
  private discoveredSiteIds = new Set<string>();
  private collectedWorldIds = new Set<string>();

  // Emergency thruster recovery & stuck telemetry state
  private thrusterState: ThrusterState = createInitialThrusterState();
  private hudThrusterPressed = false;
  private thrusterDustAccum = 0;
  private stuckTimerSec = 0;
  private isStuck = false;
  private stuckReason: StuckReason = null;

  // Gamepad / DualSense state & edge-trigger memory
  private prevPadButtons: Partial<Record<keyof GamepadButtonsState, boolean>> = {};
  private gamepadConnected = false;
  private gamepadType: ControllerKind | null = null;
  private lastRumbleMs = 0;

  // Camera orbit & First-person NavCam look
  private orbitYaw = 0.35;
  private orbitPitch = 0.32;
  private orbitDist = 8.4;
  private navYaw = 0;
  private navPitch = -0.05;
  private navFov = 58;
  private camCurrentPos = new THREE.Vector3(3.5, 6.0, 26.0);
  private camCurrentLook = new THREE.Vector3(0, 2.2, 14.0);
  private isDragging = false;
  private dragStartX = 0;
  private dragStartY = 0;
  private dragMoved = false;

  // Active instrument scan / robotic arm animation
  private activeInstrument: InstrumentId | null = null;
  private instrumentTimer = 0;
  private instrumentDuration = 0;
  private instrumentSiteId: string | null = null;
  private armDeployAlpha = 0;

  // Input state
  private keys = new Set<string>();
  private raycaster = new THREE.Raycaster();
  private pointerNdc = new THREE.Vector2();

  constructor(container: HTMLElement, callbacks: EngineCallbacks, sound: MarsSoundEngine) {
    this.container = container;
    this.callbacks = callbacks;
    this.sound = sound;
    this.isSoftwareGl = detectSoftwareWebGL();

    const width = container.clientWidth || window.innerWidth;
    const height = container.clientHeight || window.innerHeight;

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.1;
    this.renderer.setPixelRatio(this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(width, height);
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.fog = new THREE.FogExp2(0xd58a5e, 0.0042);
    this.scene.fog = this.fog;
    this.scene.background = new THREE.Color(0xd58a5e);

    // Mandatory studio PBR environment map (upgraded asynchronously to Goegap arid desert HDRI)
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.initialEnvMap = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environment = this.initialEnvMap;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(56, width / height, 0.12, 700);
    this.camera.position.copy(this.camCurrentPos);

    // Warm/cool contrast lighting rig (Sun key light + cool Hemisphere fill)
    this.hemiLight = new THREE.HemisphereLight(0xd99b7e, 0x3b231d, 0.72);
    this.scene.add(this.hemiLight);

    this.sunLight = new THREE.DirectionalLight(0xffe7cb, 2.35);
    this.sunLight.castShadow = !this.isSoftwareGl;
    const shadowSize = this.isSoftwareGl ? 1024 : 2048;
    this.sunLight.shadow.mapSize.set(shadowSize, shadowSize);
    const d = 42;
    this.sunLight.shadow.camera.left = -d;
    this.sunLight.shadow.camera.right = d;
    this.sunLight.shadow.camera.top = d;
    this.sunLight.shadow.camera.bottom = -d;
    this.sunLight.shadow.camera.near = 2;
    this.sunLight.shadow.camera.far = 170;
    this.sunLight.shadow.bias = -0.00045;
    this.sunLight.shadow.normalBias = 0.02;
    this.scene.add(this.sunLight);
    this.scene.add(this.sunLight.target);

    // Build procedural textures, terrain world, station, and rover
    this.textures = createProceduralTextures(this.renderer.capabilities.getMaxAnisotropy());
    this.world = buildMarsWorld(this.scene, this.textures, this.isSoftwareGl);
    this.station = buildAbandonedStation(this.textures, this.isSoftwareGl);
    this.scene.add(this.station.group);

    this.rover = buildMarsRover(this.textures, this.isSoftwareGl);
    this.scene.add(this.rover.root);

    this.headlightBounceLight = new THREE.PointLight(0xffe7c8, 0, 14, 1.75);
    this.headlightBounceLight.position.set(0, 0.35, -1.7);
    this.rover.chassisGroup.add(this.headlightBounceLight);

    // Pooled instanced tire track decals (per-wheel contact width)
    const trackGeo = new THREE.PlaneGeometry(0.32, 0.52);
    trackGeo.rotateX(-Math.PI / 2);
    const trackMat = new THREE.MeshBasicMaterial({
      map: this.textures.trackDecalMap,
      transparent: true,
      opacity: 0.58,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.trackMesh = new THREE.InstancedMesh(trackGeo, trackMat, this.maxTracks);
    this.trackMesh.frustumCulled = false;
    _mat4.makeScale(0, 0, 0);
    for (let i = 0; i < this.maxTracks; i++) {
      this.trackMesh.setMatrixAt(i, _mat4);
    }
    this.trackMesh.instanceMatrix.needsUpdate = true;
    this.scene.add(this.trackMesh);

    // Pooled wheel-kick regolith dust & pebble scatter particles
    this.wheelDustPositions = new Float32Array(this.wheelDustCount * 3);
    this.wheelDustVelocities = new Float32Array(this.wheelDustCount * 3);
    this.wheelDustLife = new Float32Array(this.wheelDustCount);
    this.wheelDustMaxLife = new Float32Array(this.wheelDustCount);
    for (let i = 0; i < this.wheelDustCount; i++) {
      this.wheelDustPositions[i * 3 + 1] = -999;
      this.wheelDustLife[i] = 0;
      this.wheelDustMaxLife[i] = 1;
    }
    const wheelDustGeo = new THREE.BufferGeometry();
    wheelDustGeo.setAttribute('position', new THREE.BufferAttribute(this.wheelDustPositions, 3));
    this.wheelDustMat = new THREE.PointsMaterial({
      map: this.textures.dustSpriteMap,
      color: 0xe39464,
      size: 0.46,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
    });
    this.wheelDustPoints = new THREE.Points(wheelDustGeo, this.wheelDustMat);
    this.wheelDustPoints.frustumCulled = false;
    this.scene.add(this.wheelDustPoints);

    this.resetWheelTrackAnchors();
    this.syncRoverTransform(0);

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    // Load local NASA GLB models, Poly Haven photoscanned rocks, 1K PBR terrain maps & desert HDRI
    void loadMarsRealAssets(this.renderer, this.isSoftwareGl)
      .then((assets) => {
        if (this.disposed) {
          assets.dispose();
          return;
        }
        this.realAssets = assets;
        if (assets.skyEnvMap) {
          this.scene.environment = assets.skyEnvMap;
          this.initialEnvMap?.dispose();
          this.initialEnvMap = null;
        }
        this.world.applyRealWorldAssets(assets);
        this.station.applyRealStationModels(assets);
      })
      .catch(() => {
        // Fallback procedural assets remain active cleanly
      });

    this.bindEvents();
    this.startLoop();
  }

  private bindEvents(): void {
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('gamepadconnected', this.onGamepadConnected);
    window.addEventListener('gamepaddisconnected', this.onGamepadDisconnected);
    document.addEventListener('visibilitychange', this.onVisibilityChange);

    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    dom.addEventListener('wheel', this.onWheel, { passive: false });
    dom.addEventListener('webglcontextlost', this.onContextLost);
  }

  private onGamepadConnected = (e: GamepadEvent): void => {
    this.prevPadButtons = {};
    this.gamepadConnected = true;
    const isDs = isDualSenseGamepad(e.gamepad?.id);
    this.gamepadType = isDs ? 'dualsense' : 'generic';
    this.callbacks.onToast(
      isDs
        ? 'PS5 DualSense controller connected! Hold ○ or L1 for Blue Thrusters.'
        : 'Controller connected! Hold B or LB for Blue Thrusters.',
    );
  };

  private onGamepadDisconnected = (): void => {
    this.prevPadButtons = {};
    if (typeof navigator !== 'undefined' && navigator.getGamepads) {
      const remaining = selectPreferredGamepad(navigator.getGamepads());
      if (remaining) {
        this.gamepadConnected = true;
        this.gamepadType = isDualSenseGamepad(remaining.id) ? 'dualsense' : 'generic';
        return;
      }
    }
    this.gamepadConnected = false;
    this.gamepadType = null;
    this.callbacks.onToast('Controller disconnected.');
  };

  private onContextLost = (e: Event): void => {
    e.preventDefault();
  };

  private onResize = (): void => {
    if (this.disposed) return;
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  private onWindowBlur = (): void => {
    this.keys.clear();
    this.hudThrusterPressed = false;
    this.isDragging = false;
  };

  private onVisibilityChange = (): void => {
    if (document.hidden) {
      this.keys.clear();
      this.hudThrusterPressed = false;
      this.isDragging = false;
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (this.gamePhase !== 'playing') return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;

    this.keys.add(e.code);
    if (e.key === 'Shift') {
      this.keys.add('Shift');
    }

    if (e.code === 'Tab' || e.code === 'KeyI') {
      e.preventDefault();
      this.callbacks.onShortcutKey('inventory');
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      e.preventDefault();
      this.callbacks.onShortcutKey('pause');
      return;
    }
    if (this.modalOpen) return;

    if (e.code === 'KeyV') {
      this.toggleCameraMode();
    } else if (e.code === 'KeyF') {
      this.toggleHeadlights();
    } else if (e.code === 'KeyC') {
      this.cycleCameraPreset();
    } else if (e.code === 'KeyM') {
      this.callbacks.onShortcutKey('map');
    } else if (e.code === 'KeyE') {
      this.callbacks.onShortcutKey('interact');
    } else if (e.code === 'Slash' || e.key === '?') {
      this.callbacks.onShortcutKey('help');
    } else if (e.code === 'Digit1') {
      this.triggerInstrument('spectrometer');
    } else if (e.code === 'Digit2') {
      this.triggerInstrument('drill');
    } else if (e.code === 'Digit3') {
      this.triggerInstrument('microscope');
    } else if (e.code === 'Digit4') {
      this.triggerInstrument('gpr');
    } else if (e.code === 'Digit5') {
      this.triggerInstrument('atmospheric');
    } else if (e.code === 'Digit6') {
      this.triggerInstrument('chemical');
    } else if (e.code === 'Digit7') {
      this.triggerInstrument('camera');
    }
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
    if (e.key === 'Shift' || !e.shiftKey) {
      this.keys.delete('Shift');
    }
  };

  private onPointerDown = (e: PointerEvent): void => {
    this.sound.unlock();
    if (this.gamePhase !== 'playing' || this.modalOpen) return;
    this.isDragging = true;
    this.dragMoved = false;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (!this.isDragging || this.gamePhase !== 'playing' || this.modalOpen) return;
    const dx = e.clientX - this.dragStartX;
    const dy = e.clientY - this.dragStartY;
    if (Math.hypot(dx, dy) > 4) this.dragMoved = true;
    this.dragStartX = e.clientX;
    this.dragStartY = e.clientY;

    if (this.cameraMode === 'third') {
      this.orbitYaw -= dx * 0.0055;
      this.orbitPitch = clamp(this.orbitPitch + dy * 0.0045, 0.08, 1.15);
    } else {
      this.navYaw = clamp(this.navYaw - dx * 0.004, -1.25, 1.25);
      this.navPitch = clamp(this.navPitch - dy * 0.004, -0.55, 0.55);
    }
  };

  private onPointerUp = (e: PointerEvent): void => {
    if (!this.isDragging) return;
    this.isDragging = false;
    if (!this.dragMoved && this.gamePhase === 'playing' && !this.modalOpen) {
      this.handleSceneClick(e.clientX, e.clientY);
    }
  };

  private onWheel = (e: WheelEvent): void => {
    if (this.gamePhase !== 'playing' || this.modalOpen) return;
    e.preventDefault();
    if (this.cameraMode === 'third') {
      this.orbitDist = clamp(this.orbitDist + e.deltaY * 0.007, 4.2, 20.0);
    } else {
      this.navFov = clamp(this.navFov + e.deltaY * 0.03, 22, 68);
    }
  };

  private handleSceneClick(clientX: number, clientY: number): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNdc.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNdc.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNdc, this.camera);
    const hits = this.raycaster.intersectObjects(this.world.clickableTargets, false);
    if (hits.length > 0) {
      const siteId = hits[0].object.userData.siteId as string | undefined;
      if (siteId) {
        const nearest = findNearestSite(this.roverX, this.roverZ, this.upgrades);
        if (nearest.site?.id === siteId && nearest.inRange) {
          this.triggerInstrument(nearest.site.recommendedInstruments[0] ?? 'spectrometer');
        } else {
          const handle = this.world.siteHandles.find((s) => s.site.id === siteId);
          if (handle) {
            const dist = Math.hypot(handle.site.x - this.roverX, handle.site.z - this.roverZ);
            this.callbacks.onToast(`${handle.site.name} is ${dist.toFixed(0)}m away — drive closer!`);
          }
        }
      }
    }
  }

  // Public API for React UI
  public setGamePhase(phase: GamePhase): void {
    this.gamePhase = phase;
    if (phase !== 'playing') {
      this.keys.clear();
      this.hudThrusterPressed = false;
      this.isDragging = false;
    }
  }

  public setModalOpen(open: boolean): void {
    this.modalOpen = open;
    if (open) {
      this.keys.clear();
      this.hudThrusterPressed = false;
      this.isDragging = false;
    }
  }

  public setThrusterPressed(pressed: boolean): void {
    this.sound.unlock();
    this.hudThrusterPressed = pressed;
  }

  public setCollectedWorldIds(ids: string[]): void {
    this.collectedWorldIds = new Set(ids);
    this.world.syncCollectiblesVisibility(this.collectedWorldIds);
  }

  public playCollectChime(): void {
    this.sound.playCollectSound();
  }

  public setProgression(upgrades: UpgradeId[], highestStage: number, discoveredIds: string[]): void {
    this.upgrades = upgrades;
    this.highestStoryStage = highestStage;
    this.discoveredSiteIds = new Set(discoveredIds);
  }

  public toggleCameraMode(): void {
    this.cameraMode = this.cameraMode === 'third' ? 'first' : 'third';
    this.navYaw = 0;
    this.navPitch = -0.04;
    this.sound.playServoChime();
    this.emitTelemetryNow();
  }

  public cycleCameraPreset(): void {
    if (this.cameraMode === 'first') {
      this.navFov = this.navFov > 42 ? 28 : 58;
    } else {
      this.orbitYaw = 0;
      this.orbitPitch = 0.28;
      this.orbitDist = this.orbitDist > 10 ? 7.8 : 13.5;
    }
    this.sound.playServoChime();
  }

  public toggleHeadlights(): void {
    this.headlightsOn = !this.headlightsOn;
    this.sound.playServoChime();
    this.emitTelemetryNow();
  }

  public setSpeedMode(mode: SpeedMode): void {
    this.speedMode = mode;
    this.emitTelemetryNow();
  }

  public setDustDensity(density: DustDensity): void {
    this.dustDensity = density;
    const isOff = density === 'off';
    this.world.dustPoints.visible = !isOff;
    this.wheelDustPoints.visible = !isOff;
    this.world.dustPoints.geometry.setDrawRange(0, density === 'low' ? 360 : Infinity);
  }

  public cleanSolarPanels(): void {
    this.panelDust = 0.02;
    this.sound.playServoChime();
    this.callbacks.onToast('Solar panels wiped clean!');
    this.emitTelemetryNow();
  }

  public rechargeAtStation(): void {
    this.batteryWh = getBatteryCapacityWh(this.upgrades);
    this.panelDust = 0.0;
    this.sound.playDiscoveryFanfare(false);
    this.emitTelemetryNow();
  }

  public advanceSolToMorning(): void {
    this.solDay += 1;
    this.solTime = 0.34; // Sunny morning
    this.weather = {
      phase: 'clear',
      intensity: 0.04,
      windSpeedMs: 4.8,
      visibilityMeters: 260,
      timerSec: 0,
      durationSec: 85,
    };
    this.callbacks.onToast('Morning sunlight is back! Solar panels are charging.');
    this.emitTelemetryNow();
  }

  public triggerInstrument(instrument: InstrumentId): void {
    if (this.activeInstrument) return;
    if (this.batteryWh <= 5) {
      this.callbacks.onToast('Battery almost empty! Charge in sunlight or at the Research Station.');
      this.sound.playWarningBeep();
      return;
    }

    const nearest = findNearestSite(this.roverX, this.roverZ, this.upgrades);
    const targetSite = nearest.inRange ? nearest.site : null;

    if (targetSite) {
      const access = checkSiteAccess(targetSite, this.upgrades, this.highestStoryStage);
      if (!access.allowed) {
        this.callbacks.onToast(access.reason ?? 'Upgrade required.');
        this.sound.playWarningBeep();
        return;
      }
      if (instrument === 'drill' && !targetSite.drillable) {
        this.callbacks.onToast(`${targetSite.name} cannot be drilled directly — use Spectrometer, Camera, or GPR.`);
        return;
      }
    }

    this.activeInstrument = instrument;
    this.instrumentSiteId = targetSite?.id ?? null;
    this.instrumentDuration = instrument === 'drill' ? 0.95 : 0.55;
    this.instrumentTimer = 0;
    this.sound.playInstrumentSound(instrument);
  }

  public exportSavePayload(): Pick<PersistedSaveState, 'solDay' | 'solTime' | 'rover' | 'weather'> {
    return {
      solDay: this.solDay,
      solTime: this.solTime,
      rover: {
        x: this.roverX,
        z: this.roverZ,
        headingRad: this.roverHeading,
        batteryWh: this.batteryWh,
        panelDust: this.panelDust,
        headlightsOn: this.headlightsOn,
        speedMode: this.speedMode,
        thrusterFuelPct: this.thrusterState.fuelPct,
      },
      weather: { ...this.weather },
    };
  }

  public applyLoadedState(save: PersistedSaveState): void {
    this.solDay = save.solDay;
    this.solTime = save.solTime;
    this.roverX = save.rover.x;
    this.roverZ = save.rover.z;
    this.roverHeading = save.rover.headingRad;
    this.roverSpeed = 0;
    this.steerAngle = 0;
    this.batteryWh = save.rover.batteryWh;
    this.panelDust = save.rover.panelDust;
    this.headlightsOn = save.rover.headlightsOn;
    this.speedMode = save.rover.speedMode;
    this.weather = { ...save.weather };
    this.thrusterState = createInitialThrusterState(save.rover.thrusterFuelPct ?? 100);
    this.hudThrusterPressed = false;
    this.stuckTimerSec = 0;
    this.isStuck = false;
    this.stuckReason = null;
    this.collectedWorldIds = new Set(save.collectedWorldIds ?? []);
    this.world.syncCollectiblesVisibility(this.collectedWorldIds);
    this.suspensionState = createInitialSuspensionState(groundHeightAt(this.roverX, this.roverZ));
    this.resetWheelTrackAnchors();
    this.syncRoverTransform(0);
    this.emitTelemetryNow();
  }

  public resetToNewExpedition(): void {
    this.solDay = 1;
    this.solTime = 0.42;
    this.roverX = 0;
    this.roverZ = 18;
    this.roverHeading = 0;
    this.roverSpeed = 0;
    this.steerAngle = 0;
    this.batteryWh = 540;
    this.panelDust = 0.14;
    this.headlightsOn = false;
    this.speedMode = 'drive';
    this.cameraMode = 'third';
    this.weather = {
      phase: 'clear',
      intensity: 0.05,
      windSpeedMs: 5.2,
      visibilityMeters: 250,
      timerSec: 15,
      durationSec: 75,
    };
    this.thrusterState = createInitialThrusterState(100);
    this.hudThrusterPressed = false;
    this.stuckTimerSec = 0;
    this.isStuck = false;
    this.stuckReason = null;
    this.collectedWorldIds = new Set();
    this.world.syncCollectiblesVisibility(this.collectedWorldIds);
    this.suspensionState = createInitialSuspensionState(groundHeightAt(this.roverX, this.roverZ));
    this.resetWheelTrackAnchors();
    this.syncRoverTransform(0);
    this.emitTelemetryNow();
  }

  private resetWheelTrackAnchors(): void {
    const cosH = Math.cos(this.roverHeading);
    const sinH = Math.sin(this.roverHeading);
    for (let i = 0; i < 6; i++) {
      const spec = ROVER_WHEEL_SPECS[i];
      this.lastTrackWheelX[i] = this.roverX + spec.localX * cosH + spec.localZ * sinH;
      this.lastTrackWheelZ[i] = this.roverZ - spec.localX * sinH + spec.localZ * cosH;
    }
  }

  private startLoop(): void {
    const tick = () => {
      if (this.disposed) return;
      const now = performance.now();
      const rawDt = (now - this.lastTimeMs) / 1000;
      this.lastTimeMs = now;
      const dt = Math.min(Math.max(rawDt, 0.001), 0.05);
      const wallDt = Math.min(Math.max(rawDt, 0.001), 0.25);

      this.step(dt, now, wallDt);
      this.renderer.render(this.scene, this.camera);

      if (this.isSoftwareGl) {
        this.afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    // Render frame 0 synchronously so Title / initial mount never shows a blank canvas
    this.step(0.016, performance.now(), 0.016);
    this.renderer.render(this.scene, this.camera);

    if (this.isSoftwareGl) {
      this.afterDraw(tick);
    } else {
      this.frameId = requestAnimationFrame(tick);
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 16);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private step(dt: number, nowMs: number, wallDt = dt): void {
    this.elapsedSec += dt;

    // 1. Update Martian Sol & Weather (pause simulation when paused modal is active)
    if (this.gamePhase === 'playing') {
      this.solTime += dt / SOL_DURATION_SECONDS;
      if (this.solTime >= 1) {
        this.solTime -= 1;
        this.solDay += 1;
      }
      this.weather = stepWeather(this.weather, dt);
    }

    const env = computeMarsEnvironment(this.solTime);
    const insideCave = isInsideCave(this.roverX, this.roverZ);
    const nearBay = isNearStationBay(this.roverX, this.roverZ);
    const nearTerminal = isNearStationTerminal(this.roverX, this.roverZ);

    // Update sky, sun, fog, moons, and dust particles
    this.updateAtmosphereVisuals(env, insideCave, dt);

    // Rotate Outpost Meridian-4 comms radar dish + animate glowing collectibles & next clue beacon
    this.station.radarDish.rotation.y += dt * 0.35;
    const nextClue = DISCOVERY_SITES.find((s) => s.storyStage === this.highestStoryStage + 1);
    this.world.updateWorldMarkers(this.elapsedSec, this.discoveredSiteIds, nextClue?.id ?? null);

    // 2. Rover Driving, Emergency Thrusters, Surface Traction, Energy, and Arm Animation when playing
    let throttleRatio = 0;
    const pad = this.pollGamepad(wallDt, nowMs);
    const cap = getBatteryCapacityWh(this.upgrades);
    const curBatteryPct = (this.batteryWh / cap) * 100;

    if (this.gamePhase === 'playing' && !this.modalOpen) {
      const keyForward =
        (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
        (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
      const keySteer =
        (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0) -
        (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0);

      const forward = clamp(keyForward + pad.forward, -1, 1);
      const steerInput = clamp(keySteer + pad.steer, -1, 1);
      const braking = this.keys.has('Space') || pad.buttons.brake;
      const shiftHeld =
        this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.keys.has('Shift');
      const thrusterRequested =
        (shiftHeld || this.hudThrusterPressed || pad.buttons.thruster) && !this.activeInstrument;

      this.thrusterState = stepThrusterSystem({
        dt,
        prev: this.thrusterState,
        requested: thrusterRequested,
        batteryPct: curBatteryPct,
      });

      if (this.thrusterState.active) {
        this.triggerDualSenseRumble(0.4, 0.2, 120, nowMs);
      } else if (this.thrusterState.landingImpulse > 0.35) {
        this.triggerDualSenseRumble(0.18, 0.52, 140, nowMs);
      }

      if (thrusterRequested && this.thrusterState.status === 'low_battery') {
        this.sound.playWarningBeep();
      }

      const powerSaving = curBatteryPct <= 8;
      const canMove = this.batteryWh > 0.5 && !this.activeInstrument;
      const hoveringOrBoosting = this.thrusterState.active || this.thrusterState.hoverOffsetY > 0.12;

      const curNormal = terrainNormalAt(this.roverX, this.roverZ);
      const dirX = -Math.sin(this.roverHeading);
      const dirZ = -Math.cos(this.roverHeading);
      const movingSign = this.roverSpeed >= 0 ? 1 : -1;
      const probeX = this.roverX + dirX * movingSign * 0.6;
      const probeZ = this.roverZ + dirZ * movingSign * 0.6;
      const climbingUphill =
        Math.abs(this.roverSpeed) > 0.08 &&
        groundHeightAt(probeX, probeZ) > groundHeightAt(this.roverX, this.roverZ) + 0.015;

      this.lastMobility = computeSurfaceMobility({
        contacts: this.wheelContacts,
        slopeDeg: curNormal.slopeDeg,
        climbingUphill,
        upgrades: this.upgrades,
      });

      const baseMaxSpeed = getMaxDriveSpeedMs(this.upgrades, this.speedMode, powerSaving);
      // Thrusters relieve sand/rock/slope drag so player can steer & pull clear
      const effectiveMult = hoveringOrBoosting
        ? Math.max(0.86, this.lastMobility.speedMultiplier)
        : this.lastMobility.speedMultiplier;
      const maxSpeed = baseMaxSpeed * effectiveMult;
      const targetSpeed = braking || !canMove ? 0 : forward * maxSpeed;
      const accelLambda = braking
        ? 7.5
        : (forward !== 0 ? (hoveringOrBoosting ? 4.8 : 3.4) : 2.7) *
          (hoveringOrBoosting ? 1.0 : this.lastMobility.tractionMultiplier);
      this.roverSpeed = THREE.MathUtils.damp(this.roverSpeed, targetSpeed, accelLambda, dt);
      throttleRatio = Math.min(1, Math.abs(this.roverSpeed) / Math.max(0.1, maxSpeed));

      const targetSteer = steerInput * 0.44;
      this.steerAngle = THREE.MathUtils.damp(this.steerAngle, targetSteer, 8.5, dt);

      let isBlockedByObstacle = false;

      // Integrate heading & position with collision, climbable rocks, and slope limits
      if (Math.abs(this.roverSpeed) > 0.02 || Math.abs(steerInput) > 0) {
        const turnTraction = hoveringOrBoosting ? 0.95 : 0.72 + 0.28 * this.lastMobility.tractionMultiplier;
        const turnRate =
          steerInput *
          1.15 *
          turnTraction *
          (this.roverSpeed >= -0.2 ? 1 : -1) *
          (0.45 + 0.55 * Math.min(1, Math.abs(this.roverSpeed) / 3));
        this.roverHeading += turnRate * dt;

        const moveDirX = -Math.sin(this.roverHeading);
        const moveDirZ = -Math.cos(this.roverHeading);
        const nextX = this.roverX + moveDirX * this.roverSpeed * dt;
        const nextZ = this.roverZ + moveDirZ * this.roverSpeed * dt;

        const resolved = this.resolveCollisionsAndBounds(nextX, nextZ);
        if (Math.hypot(resolved.x - nextX, resolved.z - nextZ) > 0.008) {
          isBlockedByObstacle = true;
        }
        const nextNormal = terrainNormalAt(resolved.x, resolved.z);
        const maxSlope = getMaxClimbSlopeDeg(this.upgrades);

        if (
          hoveringOrBoosting ||
          nextNormal.slopeDeg <= maxSlope ||
          groundHeightAt(resolved.x, resolved.z) <= groundHeightAt(this.roverX, this.roverZ)
        ) {
          this.roverX = resolved.x;
          this.roverZ = resolved.z;
        } else {
          // Steep slope resistance
          isBlockedByObstacle = true;
          this.roverSpeed *= 0.65;
        }
      }

      const stuckOut = detectRoverStuck({
        dt,
        prevStuckTimerSec: this.stuckTimerSec,
        speedMs: this.roverSpeed,
        throttleInput: braking ? 0 : forward,
        slopeDeg: curNormal.slopeDeg,
        dominantSurface: this.lastMobility.dominantSurface,
        rockContactCount: this.lastMobility.rockContactCount,
        hoverOffsetY: this.thrusterState.hoverOffsetY,
        isBlockedByObstacle,
      });
      this.stuckTimerSec = stuckOut.nextStuckTimerSec;
      this.isStuck = stuckOut.isStuck;
      this.stuckReason = stuckOut.reason;

      // Instrument scan progress & robotic arm extension
      if (this.activeInstrument) {
        this.instrumentTimer += wallDt;
        this.armDeployAlpha = THREE.MathUtils.damp(this.armDeployAlpha, 1, 6, dt);
        this.rover.drillBit.rotation.z += dt * 18;
        this.rover.instrumentLaserBeam.visible =
          this.activeInstrument === 'spectrometer' ||
          this.activeInstrument === 'chemical' ||
          this.activeInstrument === 'gpr';

        if (this.instrumentTimer >= this.instrumentDuration) {
          const finishedInst = this.activeInstrument;
          const finishedSite =
            findNearestSite(this.roverX, this.roverZ, this.upgrades).site;
          const matchedSite =
            finishedSite && finishedSite.id === this.instrumentSiteId ? finishedSite : null;
          const result = buildInstrumentResult({
            instrument: finishedInst,
            site: matchedSite,
            solDay: this.solDay,
            ambientTempC: env.ambientTempC,
            weather: this.weather,
            x: this.roverX,
            z: this.roverZ,
          });

          this.activeInstrument = null;
          this.instrumentSiteId = null;
          this.rover.instrumentLaserBeam.visible = false;
          this.callbacks.onInstrumentComplete(result, matchedSite?.id ?? null);
        }
      } else {
        this.armDeployAlpha = THREE.MathUtils.damp(this.armDeployAlpha, 0, 5, dt);
        this.rover.instrumentLaserBeam.visible = false;
      }
    } else {
      // Smoothly cool/land thrusters if modal opened mid-hover
      this.thrusterState = stepThrusterSystem({
        dt,
        prev: this.thrusterState,
        requested: false,
        batteryPct: curBatteryPct,
      });
      this.isStuck = false;
      this.stuckReason = null;
    }

    // 3. Energy, Solar Charging & Dust Physics
    const solarWatts = computeSolarGenerationWatts({
      sunIntensity: env.sunIntensity,
      weatherIntensity: this.weather.intensity,
      panelDust: this.panelDust,
      insideCave,
      upgrades: this.upgrades,
      nearStationBay: nearBay,
    });
    const drawWatts = computePowerConsumptionWatts({
      throttleRatio,
      speedMode: this.speedMode,
      headlightsOn: this.headlightsOn,
      activeInstrument: this.activeInstrument,
      ambientTempC: env.ambientTempC,
      upgrades: this.upgrades,
      thrusterActive: this.thrusterState.active,
    });

    let energyOut = {
      batteryWh: this.batteryWh,
      batteryPct: curBatteryPct,
      panelDust: this.panelDust,
      powerSavingMode: false,
      remainingMinutes: 999,
    };

    if (this.gamePhase === 'playing') {
      energyOut = stepEnergyAndDust({
        dt,
        batteryWh: this.batteryWh,
        panelDust: this.panelDust,
        solarWatts,
        drawWatts,
        weather: this.weather,
        speedMs: this.roverSpeed,
        insideCave,
        upgrades: this.upgrades,
      });
      this.batteryWh = energyOut.batteryWh;
      this.panelDust = energyOut.panelDust;

      if (energyOut.powerSavingMode && this.batteryWh > 0.1) {
        this.sound.playWarningBeep();
      }
    }

    // Update rover visual transform, thruster flames, rocker-bogie suspension, dust particles & tracks
    this.syncRoverTransform(dt);
    this.rover.updateThrusterVisuals(
      this.gamePhase === 'playing' && this.thrusterState.active,
      0.85,
      this.elapsedSec,
    );
    this.updateWheelDustParticles(dt);
    this.updateCamera(dt);

    // Update sound engine
    this.sound.updateContinuous({
      active: this.gamePhase === 'playing',
      speedMs: this.roverSpeed,
      weatherIntensity: this.weather.intensity,
      insideCave,
      nearStation: nearTerminal,
      thrusterActive: this.gamePhase === 'playing' && this.thrusterState.active,
      timeSec: this.elapsedSec,
    });

    // Emit HUD telemetry at ~8 Hz to keep React reconciliation featherlight
    if (nowMs - this.lastTelemetryEmitMs > 125) {
      this.lastTelemetryEmitMs = nowMs;
      this.emitTelemetryNow(env, solarWatts, drawWatts, energyOut.batteryPct, energyOut.powerSavingMode, energyOut.remainingMinutes);
    }
  }

  private stepSpeedMode(delta: 1 | -1): void {
    const order: SpeedMode[] = ['crawl', 'drive', 'boost'];
    const idx = order.indexOf(this.speedMode);
    const nextIdx = clamp(idx + delta, 0, order.length - 1);
    if (nextIdx !== idx) {
      const next = order[nextIdx];
      this.setSpeedMode(next);
      const label = next === 'crawl' ? 'Slow' : next === 'drive' ? 'Fast' : 'Turbo';
      this.callbacks.onToast(`Speed: ${label}`);
    }
  }

  private triggerDualSenseRumble(
    weakMagnitude: number,
    strongMagnitude: number,
    durationMs: number,
    nowMs = performance.now(),
  ): void {
    if (nowMs - this.lastRumbleMs < 90) return;
    if (typeof navigator === 'undefined' || !navigator.getGamepads) return;
    const rawPad = selectPreferredGamepad(navigator.getGamepads());
    const actuator = (
      rawPad as (Gamepad & {
        vibrationActuator?: {
          playEffect?: (
            type: string,
            params: { startDelay: number; duration: number; weakMagnitude: number; strongMagnitude: number },
          ) => Promise<unknown>;
        };
      }) | null
    )?.vibrationActuator;
    if (!actuator?.playEffect) return;
    this.lastRumbleMs = nowMs;
    try {
      void actuator.playEffect('dual-rumble', {
        startDelay: 0,
        duration: durationMs,
        weakMagnitude: clamp(weakMagnitude, 0, 1),
        strongMagnitude: clamp(strongMagnitude, 0, 1),
      });
    } catch {
      // Ignore browsers where vibrationActuator throws on disconnected/idle pads
    }
  }

  private pollGamepad(dt: number, nowMs: number): GamepadControlSnapshot {
    if (typeof navigator === 'undefined' || !navigator.getGamepads) {
      this.gamepadConnected = false;
      this.gamepadType = null;
      return EMPTY_GAMEPAD_SNAPSHOT;
    }

    const rawPad = selectPreferredGamepad(navigator.getGamepads());
    const snap = readDualSenseInput(rawPad);
    this.gamepadConnected = snap.connected;
    this.gamepadType = snap.kind;

    if (!snap.connected) {
      this.prevPadButtons = {};
      return EMPTY_GAMEPAD_SNAPSHOT;
    }

    const justPressed = (key: keyof GamepadButtonsState): boolean => {
      const cur = snap.buttons[key];
      const prev = Boolean(this.prevPadButtons[key]);
      this.prevPadButtons[key] = cur;
      return cur && !prev;
    };

    const jpInteract = justPressed('interact');
    const jpBack = justPressed('back');
    const jpHeadlights = justPressed('headlights');
    const jpCamera = justPressed('cameraToggle');
    const jpMap = justPressed('map');
    const jpPause = justPressed('pause');
    const jpBag = justPressed('bag');
    const jpSpeedUp = justPressed('speedUp');
    const jpSpeedDown = justPressed('speedDown');
    const jpWipeDust = justPressed('wipeDust');
    const jpResetCamera = justPressed('resetCamera');

    if (this.gamePhase === 'title') {
      if (jpInteract || jpPause) {
        this.sound.unlock();
        this.callbacks.onShortcutKey('start');
      }
      return snap;
    }

    if (this.modalOpen || this.gamePhase === 'paused') {
      if (jpPause) {
        this.callbacks.onShortcutKey('pause');
      } else if (jpBack) {
        this.callbacks.onShortcutKey('close_modal');
      } else if (jpMap && this.gamePhase === 'playing') {
        this.callbacks.onShortcutKey('map');
      } else if (jpBag && this.gamePhase === 'playing') {
        this.callbacks.onShortcutKey('inventory');
      }
      return snap;
    }

    // Playing state with no modal open
    if (jpPause) this.callbacks.onShortcutKey('pause');
    if (jpMap) this.callbacks.onShortcutKey('map');
    if (jpBag) this.callbacks.onShortcutKey('inventory');

    if (jpInteract) {
      this.sound.unlock();
      this.callbacks.onShortcutKey('interact');
      this.triggerDualSenseRumble(0.32, 0.12, 85, nowMs);
    }
    if (jpHeadlights) this.toggleHeadlights();
    if (jpCamera) this.toggleCameraMode();
    if (jpSpeedUp) this.stepSpeedMode(1);
    if (jpSpeedDown) this.stepSpeedMode(-1);
    if (jpWipeDust) this.cleanSolarPanels();
    if (jpResetCamera) {
      this.orbitYaw = 0.35;
      this.orbitPitch = 0.32;
      this.navYaw = 0;
      this.navPitch = -0.05;
    }

    // Right analog stick smooth camera orbit / 1st-person look
    if (Math.abs(snap.lookX) > 0.01 || Math.abs(snap.lookY) > 0.01) {
      if (this.cameraMode === 'first') {
        this.navYaw = clamp(this.navYaw - snap.lookX * dt * 1.9, -1.5, 1.5);
        this.navPitch = clamp(this.navPitch - snap.lookY * dt * 1.4, -0.55, 0.72);
      } else {
        this.orbitYaw -= snap.lookX * dt * 2.2;
        this.orbitPitch = clamp(this.orbitPitch + snap.lookY * dt * 1.4, 0.1, 1.05);
      }
    }

    return snap;
  }

  private emitTelemetryNow(
    env = computeMarsEnvironment(this.solTime),
    solarWatts?: number,
    drawWatts?: number,
    batteryPct?: number,
    powerSavingMode?: boolean,
    remainingMinutes?: number,
  ): void {
    const insideCave = isInsideCave(this.roverX, this.roverZ);
    const nearBay = isNearStationBay(this.roverX, this.roverZ);
    const nearTerminal = isNearStationTerminal(this.roverX, this.roverZ);
    const normal = terrainNormalAt(this.roverX, this.roverZ);
    const nearest = findNearestSite(this.roverX, this.roverZ, this.upgrades);
    const nearestPickup = findNearestCollectible(this.roverX, this.roverZ, this.collectedWorldIds, this.upgrades);
    const cap = getBatteryCapacityWh(this.upgrades);

    const sW =
      solarWatts ??
      computeSolarGenerationWatts({
        sunIntensity: env.sunIntensity,
        weatherIntensity: this.weather.intensity,
        panelDust: this.panelDust,
        insideCave,
        upgrades: this.upgrades,
        nearStationBay: nearBay,
      });
    const dW =
      drawWatts ??
      computePowerConsumptionWatts({
        throttleRatio: Math.abs(this.roverSpeed) > 0.1 ? 0.5 : 0,
        speedMode: this.speedMode,
        headlightsOn: this.headlightsOn,
        activeInstrument: this.activeInstrument,
        ambientTempC: env.ambientTempC,
        upgrades: this.upgrades,
        thrusterActive: this.thrusterState.active,
      });

    const pct = batteryPct ?? (this.batteryWh / cap) * 100;
    const pSave = powerSavingMode ?? pct <= 8;
    const isDaylight = env.sunIntensity > 0.05 && !insideCave;

    this.callbacks.onTelemetry(
      {
        x: this.roverX,
        y: groundHeightAt(this.roverX, this.roverZ),
        z: this.roverZ,
        headingRad: this.roverHeading,
        speedMs: Math.abs(this.roverSpeed),
        slopeDeg: normal.slopeDeg,
        biome: getBiomeAt(this.roverX, this.roverZ),
        insideCave,
        nearStationBay: nearBay,
        nearStationTerminal: nearTerminal,
        nearestSiteId: nearest.inRange && nearest.site ? nearest.site.id : null,
        nearestSiteDistance: nearest.distance,
        nearestCollectibleId: nearestPickup.inRange && nearestPickup.item ? nearestPickup.item.id : null,
        nearestCollectibleName: nearestPickup.inRange && nearestPickup.item ? nearestPickup.item.name : null,
        batteryWh: this.batteryWh,
        batteryCapacityWh: cap,
        batteryPct: pct,
        solarWatts: sW,
        solarCharging: sW > 2,
        isDaylight,
        drawWatts: dW,
        netWatts: sW - dW,
        remainingMinutes: remainingMinutes ?? 999,
        panelDust: this.panelDust,
        powerSavingMode: pSave,
        headlightsOn: this.headlightsOn,
        speedMode: this.speedMode,
        cameraMode: this.cameraMode,
        navCamZoomFov: this.navFov,
        thrusterStatus: this.thrusterState.status,
        thrusterFuelPct: this.thrusterState.fuelPct,
        thrusterCooldownSec: this.thrusterState.cooldownRemainingSec,
        thrusterActive: this.thrusterState.active,
        hoverOffsetY: this.thrusterState.hoverOffsetY,
        isStuck: this.isStuck,
        stuckReason: this.stuckReason,
        gamepadConnected: this.gamepadConnected,
        gamepadType: this.gamepadType,
      },
      this.solDay,
      this.solTime,
      env.clockLabel,
      env.ambientTempC,
      env.phaseLabel,
      this.weather,
    );

    if (nearestPickup.inRange && nearestPickup.item) {
      this.callbacks.onInteractPrompt('collectible', nearestPickup.item.id, nearestPickup.item.name);
    } else if (nearTerminal) {
      this.callbacks.onInteractPrompt('station', null, 'Research Station');
    } else if (nearest.inRange && nearest.site) {
      this.callbacks.onInteractPrompt('site', nearest.site.id, nearest.site.name);
    } else {
      this.callbacks.onInteractPrompt(null, null, null);
    }
  }

  private resolveCollisionsAndBounds(nx: number, nz: number): { x: number; z: number } {
    let x = nx;
    let z = nz;
    const roverRadius = 1.65;

    // 1. World perimeter caldera rim boundary (186 m)
    const r = Math.hypot(x, z);
    if (r > 184) {
      const k = 184 / r;
      x *= k;
      z *= k;
    }

    // 2. Cave walls when inside the subsurface corridor
    const cave = caveProgress(x, z);
    if (cave.inCorridor && cave.t > 0.2) {
      const maxWidth = (cave.t > 0.65 ? 14.2 : 7.6) - roverRadius;
      if (cave.dist > maxWidth) {
        // Pull back toward cave centerline
        const cx = -86 + (-134 - -86) * cave.t;
        const cz = -85 + (-123 - -85) * cave.t;
        const dx = x - cx;
        const dz = z - cz;
        const d = Math.hypot(dx, dz) || 1;
        x = cx + (dx / d) * maxWidth;
        z = cz + (dz / d) * maxWidth;
      }
    }

    // 3. Station building colliders
    for (const c of this.station.colliders) {
      const dx = x - c.x;
      const dz = z - c.z;
      const minD = c.radius + roverRadius;
      const d = Math.hypot(dx, dz);
      if (d < minD && d > 0.001) {
        x = c.x + (dx / d) * minD;
        z = c.z + (dz / d) * minD;
      }
    }

    // 4. Large rock colliders
    for (const rc of this.world.rockColliders) {
      const dx = x - rc.x;
      const dz = z - rc.z;
      const minD = rc.radius + roverRadius;
      const dSq = dx * dx + dz * dz;
      if (dSq < minD * minD && dSq > 0.0001) {
        const d = Math.sqrt(dSq);
        x = rc.x + (dx / d) * minD;
        z = rc.z + (dz / d) * minD;
      }
    }

    return { x, z };
  }

  private sampleWheelContacts(): number {
    const cosH = Math.cos(this.roverHeading);
    const sinH = Math.sin(this.roverHeading);
    const centerGroundY = groundHeightAt(this.roverX, this.roverZ);
    const bayPadBaseY = groundHeightAt(STATION_BAY_POS.x, STATION_BAY_POS.z) + 0.12;
    const hasClimbTargets = this.world.climbableRaycastTargets.length > 0;

    for (let i = 0; i < 6; i++) {
      const spec = ROVER_WHEEL_SPECS[i];
      const wx = this.roverX + spec.localX * cosH + spec.localZ * sinH;
      const wz = this.roverZ - spec.localX * sinH + spec.localZ * cosH;

      const steerYaw =
        spec.axle === 'front'
          ? this.steerAngle
          : spec.axle === 'rear'
            ? -this.steerAngle * 0.85
            : 0;
      this.wheelWorldCoords[i].x = wx;
      this.wheelWorldCoords[i].z = wz;
      this.wheelWorldCoords[i].steerYaw = steerYaw;

      let rawY = groundHeightAt(wx, wz);
      let onRock = false;

      // Station charging bay deck check
      const onBayPad =
        Math.abs(wx - STATION_BAY_POS.x) <= 4.1 && Math.abs(wz - STATION_BAY_POS.z) <= 4.1;
      if (onBayPad && bayPadBaseY > rawY) {
        rawY = bayPadBaseY;
      }

      // Fast 2D proximity pre-filter before downward raycast against climbable boulders/strata
      if (hasClimbTargets) {
        let nearRock = false;
        const bounds = this.world.climbableRockBounds;
        for (let b = 0; b < bounds.length; b++) {
          const entry = bounds[b];
          const dx = wx - entry.x;
          const dz = wz - entry.z;
          const limit = entry.radius + 0.42;
          if (dx * dx + dz * dz <= limit * limit) {
            nearRock = true;
            break;
          }
        }
        if (nearRock) {
          this.rayOrigin.set(wx, rawY + 3.2, wz);
          this.wheelRaycaster.set(this.rayOrigin, this.rayDown);
          this.wheelRaycaster.near = 0.05;
          this.wheelRaycaster.far = 3.35;
          const hits = this.wheelRaycaster.intersectObjects(this.world.climbableRaycastTargets, false);
          if (hits.length > 0 && hits[0].point.y > rawY + 0.015) {
            rawY = hits[0].point.y;
            onRock = true;
          }
        }
      }

      const normal = terrainNormalAt(wx, wz);
      const surfaceType = onBayPad
        ? 'station_pad'
        : onRock
          ? 'rocky'
          : getSurfaceTypeAt(wx, wz, normal.slopeDeg);

      this.wheelContacts[i].rawGroundY = rawY;
      this.wheelContacts[i].surfaceType = surfaceType;
      this.wheelContacts[i].onRock = onRock;
    }

    return centerGroundY;
  }

  private syncRoverTransform(dt: number): void {
    const centerGroundY = this.sampleWheelContacts();

    // Solve NASA 6-wheel rocker-bogie kinematics + thruster hover lift & landing cushion
    this.suspensionState = solveRockerBogieSuspension({
      prev: this.suspensionState,
      contacts: this.wheelContacts,
      centerGroundY,
      hoverOffsetY: this.thrusterState.hoverOffsetY,
      thrusterActive: this.thrusterState.active,
      landingImpulse: this.thrusterState.landingImpulse,
      dt,
    });
    const susp = this.suspensionState;

    this.rover.root.position.set(this.roverX, susp.chassisRootY, this.roverZ);
    this.rover.root.rotation.order = 'YXZ';
    this.rover.root.rotation.y = this.roverHeading;
    this.rover.root.rotation.x = susp.chassisPitchRad;
    this.rover.root.rotation.z = susp.chassisRollRad;

    // Articulated wheel hubs, rocker-bogie linkage tubes, bogie drums & telescopic dampers
    this.rover.updateSuspensionVisuals(susp);

    // Wheel spin & Ackermann front/rear opposing steering (keep spinning during thruster burst too)
    const wheelSpinRate =
      Math.abs(this.roverSpeed) > 0.05
        ? this.roverSpeed
        : this.thrusterState.active && (this.keys.has('KeyW') || this.keys.has('ArrowUp'))
          ? 2.8
          : 0;
    this.wheelSpinRad -= (wheelSpinRate * dt) / ROVER_WHEEL_RADIUS;
    for (const w of this.rover.wheels) {
      w.spinGroup.rotation.x = this.wheelSpinRad;
      if (w.axle === 'front') {
        w.steerPivot.rotation.y = this.steerAngle;
      } else if (w.axle === 'rear') {
        w.steerPivot.rotation.y = -this.steerAngle * 0.85;
      }
    }

    // Mast camera gentle look-around & High-gain antenna Earth tracking
    this.rover.mastHead.rotation.y =
      this.cameraMode === 'first' ? this.navYaw : Math.sin(this.elapsedSec * 0.45) * 0.14;
    this.rover.mastHead.rotation.x =
      this.cameraMode === 'first' ? this.navPitch : 0;
    this.rover.highGainDish.rotation.y = this.elapsedSec * 0.18;

    // Robotic arm articulation
    this.rover.armShoulder.rotation.x = -0.35 * this.armDeployAlpha;
    this.rover.armElbow.rotation.x = 0.45 * this.armDeployAlpha;

    // Solar panel visible dust layer
    this.rover.solarDustOverlayMat.opacity = clamp(0.04 + this.panelDust * 0.72, 0.04, 0.76);

    // Headlight intensity + subtle near-field terrain bounce (brighter with deep_lights upgrade)
    const hasLights = this.headlightsOn && this.batteryWh > 1;
    const lightPower = hasLights
      ? this.upgrades.includes('deep_lights')
        ? 24
        : 14
      : 0;
    const lightDist = this.upgrades.includes('deep_lights') ? 88 : 54;
    for (const spot of this.rover.headlightSpots) {
      spot.intensity = lightPower;
      spot.distance = lightDist;
    }
    this.headlightBounceLight.intensity = hasLights
      ? this.upgrades.includes('deep_lights')
        ? 2.8
        : 1.75
      : 0;
    this.rover.headlightEmissiveMat.emissiveIntensity = lightPower > 0 ? 2.4 : 0.05;

    // Deposit per-wheel chevron tire tracks when wheels are resting on ground (skip while hovering!)
    let tracksUpdated = false;
    if (this.thrusterState.hoverOffsetY < 0.08) {
      for (const idx of [0, 1, 4, 5]) {
        const coord = this.wheelWorldCoords[idx];
        const dist = Math.hypot(coord.x - this.lastTrackWheelX[idx], coord.z - this.lastTrackWheelZ[idx]);
        if (dist >= 0.56) {
          this.lastTrackWheelX[idx] = coord.x;
          this.lastTrackWheelZ[idx] = coord.z;
          if (!this.wheelContacts[idx].onRock) {
            const ty = susp.smoothedContactY[idx] + 0.025;
            const n = terrainNormalAt(coord.x, coord.z);
            _v1.set(n.nx, n.ny, n.nz);
            _quat.setFromUnitVectors(_up, _v1);
            _qAlign.setFromAxisAngle(_up, this.roverHeading + coord.steerYaw);
            _quat.multiply(_qAlign);
            _v3.set(1, 1, 1);
            _v2.set(coord.x, ty, coord.z);
            _mat4.compose(_v2, _quat, _v3);
            this.trackMesh.setMatrixAt(this.trackIndex, _mat4);
            this.trackIndex = (this.trackIndex + 1) % this.maxTracks;
            tracksUpdated = true;
          }
        }
      }
    }
    if (tracksUpdated) {
      this.trackMesh.instanceMatrix.needsUpdate = true;
    }
  }

  private updateWheelDustParticles(dt: number): void {
    if (this.dustDensity === 'off') return;
    const densityMult = this.dustDensity === 'low' ? 0.35 : 1;

    const absSpeed = Math.abs(this.roverSpeed);
    const dirX = -Math.sin(this.roverHeading);
    const dirZ = -Math.cos(this.roverHeading);
    const cosH = Math.cos(this.roverHeading);
    const sinH = Math.sin(this.roverHeading);
    const moveSign = this.roverSpeed >= 0 ? 1 : -1;

    // 1. Wheel-kick regolith dust when driving on the surface
    if (this.gamePhase === 'playing' && absSpeed > 0.35 && this.thrusterState.hoverOffsetY < 0.14) {
      const rate = (12 + absSpeed * 7.5) * (0.45 + this.lastMobility.dustKickIntensity * 0.9) * densityMult;
      this.wheelDustSpawnAccum += rate * dt;
      while (this.wheelDustSpawnAccum >= 1) {
        this.wheelDustSpawnAccum -= 1;
        const wheelIdx = Math.floor(Math.random() * 6);
        const wCoord = this.wheelWorldCoords[wheelIdx];
        const groundY = this.suspensionState.smoothedContactY[wheelIdx];
        const pIdx = this.wheelDustCursor * 3;

        this.wheelDustPositions[pIdx] = wCoord.x + (Math.random() - 0.5) * 0.22 - dirX * moveSign * 0.24;
        this.wheelDustPositions[pIdx + 1] = groundY + 0.08 + Math.random() * 0.1;
        this.wheelDustPositions[pIdx + 2] = wCoord.z + (Math.random() - 0.5) * 0.22 - dirZ * moveSign * 0.24;

        const kickSpeed = 0.55 + absSpeed * 0.36;
        this.wheelDustVelocities[pIdx] = -dirX * moveSign * kickSpeed + (Math.random() - 0.5) * 0.85;
        this.wheelDustVelocities[pIdx + 1] = 0.65 + Math.random() * 0.85 + absSpeed * 0.08;
        this.wheelDustVelocities[pIdx + 2] = -dirZ * moveSign * kickSpeed + (Math.random() - 0.5) * 0.85;

        const maxL = 0.55 + Math.random() * 0.55;
        this.wheelDustLife[this.wheelDustCursor] = maxL;
        this.wheelDustMaxLife[this.wheelDustCursor] = maxL;
        this.wheelDustCursor = (this.wheelDustCursor + 1) % this.wheelDustCount;
      }
    }

    // 2. Radial ground dust clouds & scattering soil beneath all 4 corner thrusters
    const dustOpacityScale = this.dustDensity === 'low' ? 0.52 : 1;
    this.wheelDustMat.size = this.thrusterState.active ? 0.96 : 0.46;
    this.wheelDustMat.opacity = (this.thrusterState.active ? 0.84 : 0.66) * dustOpacityScale;
    if (this.gamePhase === 'playing' && this.thrusterState.active) {
      this.thrusterDustAccum += 85 * densityMult * dt;
      while (this.thrusterDustAccum >= 1) {
        this.thrusterDustAccum -= 1;
        const c = this.rover.thrusterCorners[Math.floor(Math.random() * this.rover.thrusterCorners.length)];
        const wx = this.roverX + c.localX * cosH + c.localZ * sinH;
        const wz = this.roverZ - c.localX * sinH + c.localZ * cosH;
        const gy = groundHeightAt(wx, wz);
        const angle = Math.random() * Math.PI * 2;
        const outSpeed = 2.6 + Math.random() * 2.8;
        const pIdx = this.wheelDustCursor * 3;

        this.wheelDustPositions[pIdx] = wx + (Math.random() - 0.5) * 0.25;
        this.wheelDustPositions[pIdx + 1] = gy + 0.12 + Math.random() * 0.15;
        this.wheelDustPositions[pIdx + 2] = wz + (Math.random() - 0.5) * 0.25;

        this.wheelDustVelocities[pIdx] = Math.cos(angle) * outSpeed;
        this.wheelDustVelocities[pIdx + 1] = 0.75 + Math.random() * 1.45;
        this.wheelDustVelocities[pIdx + 2] = Math.sin(angle) * outSpeed;

        const maxL = 0.55 + Math.random() * 0.45;
        this.wheelDustLife[this.wheelDustCursor] = maxL;
        this.wheelDustMaxLife[this.wheelDustCursor] = maxL;
        this.wheelDustCursor = (this.wheelDustCursor + 1) % this.wheelDustCount;
      }
    }

    // Integrate active particles under Martian gravity (-3.72 m/s^2)
    let anyChanged = false;
    for (let i = 0; i < this.wheelDustCount; i++) {
      if (this.wheelDustLife[i] <= 0) continue;
      anyChanged = true;
      this.wheelDustLife[i] -= dt;
      const pIdx = i * 3;
      if (this.wheelDustLife[i] <= 0) {
        this.wheelDustPositions[pIdx + 1] = -999;
        continue;
      }
      this.wheelDustVelocities[pIdx] *= 1 - dt * 1.4;
      this.wheelDustVelocities[pIdx + 1] -= 3.72 * dt;
      this.wheelDustVelocities[pIdx + 2] *= 1 - dt * 1.4;

      this.wheelDustPositions[pIdx] += this.wheelDustVelocities[pIdx] * dt;
      this.wheelDustPositions[pIdx + 1] += this.wheelDustVelocities[pIdx + 1] * dt;
      this.wheelDustPositions[pIdx + 2] += this.wheelDustVelocities[pIdx + 2] * dt;

      const floorY = groundHeightAt(this.wheelDustPositions[pIdx], this.wheelDustPositions[pIdx + 2]);
      if (this.wheelDustPositions[pIdx + 1] < floorY + 0.05) {
        this.wheelDustPositions[pIdx + 1] = floorY + 0.05;
        this.wheelDustVelocities[pIdx + 1] *= -0.25;
      }
    }
    if (anyChanged) {
      this.wheelDustPoints.geometry.attributes.position.needsUpdate = true;
    }
  }

  private updateAtmosphereVisuals(
    env: ReturnType<typeof computeMarsEnvironment>,
    insideCave: boolean,
    dt: number,
  ): void {
    // Sun arc from East (+X) through South (+Z) to West (-X)
    const sunAz = (env.solTime - 0.5) * Math.PI * 1.35;
    const elev = env.sunElevationRad;
    const sx = Math.sin(sunAz) * Math.cos(elev);
    const sy = Math.sin(elev);
    const sz = Math.cos(sunAz) * Math.cos(elev) * 0.55;

    const dustVisualScale = this.dustDensity === 'off' ? 0 : this.dustDensity === 'low' ? 0.45 : 1;
    this.world.skyUniforms.uSunDir.value.set(sx, sy, sz).normalize();
    this.world.skyUniforms.uStormFactor.value =
      this.weather.intensity * (this.dustDensity === 'off' ? 0.35 : this.dustDensity === 'low' ? 0.65 : 1);

    // Position sun shadow camera centered near rover so shadows stay crisp across the whole map
    this.sunLight.position.set(
      this.roverX + sx * 68,
      Math.max(12, groundHeightAt(this.roverX, this.roverZ) + Math.max(0.15, sy) * 68),
      this.roverZ + sz * 68,
    );
    this.sunLight.target.position.set(this.roverX, groundHeightAt(this.roverX, this.roverZ), this.roverZ);
    this.sunLight.target.updateMatrixWorld();

    // Blend day -> sunset -> night sky & fog
    const dayWeight = clamp(env.sunElevationDeg / 22, 0, 1);
    const sunsetWeight = clamp(1 - Math.abs(env.sunElevationDeg - 2) / 14, 0, 1);

    _tmpSkyTop.copy(_skyNightTop).lerp(_skyDayTop, dayWeight).lerp(_skySunsetTop, sunsetWeight * 0.75);
    _tmpSkyHor.copy(_skyNightHor).lerp(_skyDayHor, dayWeight).lerp(_skySunsetHor, sunsetWeight * 0.85);
    _tmpSkyHor.lerp(_fogStorm, this.weather.intensity * 0.65 * (0.4 + 0.6 * dustVisualScale));

    this.world.skyUniforms.uTopColor.value.copy(_tmpSkyTop);
    this.world.skyUniforms.uHorizonColor.value.copy(_tmpSkyHor);

    // Darken atmosphere & fog density when inside the subsurface lavatube or at night
    const caveDark = insideCave ? 0.92 : 0;
    const stormFogScale = this.dustDensity === 'off' ? 0.15 : this.dustDensity === 'low' ? 0.5 : 1;
    this.fog.color.copy(_tmpSkyHor).lerp(_skyNightTop, caveDark);
    this.fog.density = insideCave
      ? 0.026
      : 0.0028 + this.weather.intensity * 0.016 * stormFogScale;
    (this.scene.background as THREE.Color).copy(this.fog.color);

    this.sunLight.intensity = insideCave
      ? 0.04
      : clamp(env.sunIntensity * 2.45 * (1 - this.weather.intensity * 0.55), 0.04, 2.45);
    this.hemiLight.intensity = insideCave ? 0.1 : 0.16 + env.sunIntensity * 0.58;
    this.scene.environmentIntensity = insideCave ? 0.14 : 0.25 + env.sunIntensity * 0.75;

    // Night stars + Phobos & Deimos orbital positions
    this.world.starsMat.opacity = insideCave ? 0 : clamp((1 - dayWeight) * 0.92 * (1 - this.weather.intensity), 0, 0.92);

    const phobosAngle = this.elapsedSec * 0.022 + 0.9;
    this.world.phobosMesh.position.set(
      Math.cos(phobosAngle) * 310,
      115 + Math.sin(phobosAngle) * 90,
      Math.sin(phobosAngle) * 260,
    );
    const deimosAngle = -this.elapsedSec * 0.009 + 2.3;
    this.world.deimosMesh.position.set(
      Math.cos(deimosAngle) * 340,
      150 + Math.cos(deimosAngle * 0.7) * 55,
      Math.sin(deimosAngle) * 310,
    );

    // Dust particle stream centered around rover
    if (this.dustDensity !== 'off') {
      const pos = this.world.dustPositions;
      const vel = this.world.dustVelocities;
      const windScale = (1 + this.weather.intensity * 5.2) * dt * 8;
      for (let i = 0; i < pos.length; i += 3) {
        pos[i] += vel[i] * windScale;
        pos[i + 1] += vel[i + 1] * dt * 2;
        pos[i + 2] += vel[i + 2] * windScale;

        if (pos[i] - this.roverX > 70) pos[i] -= 140;
        if (pos[i] - this.roverX < -70) pos[i] += 140;
        if (pos[i + 2] - this.roverZ > 70) pos[i + 2] -= 140;
        if (pos[i + 2] - this.roverZ < -70) pos[i + 2] += 140;
        const gY = groundHeightAt(pos[i], pos[i + 2]);
        if (pos[i + 1] < gY + 0.2 || pos[i + 1] > gY + 18) {
          pos[i + 1] = gY + 0.4 + Math.random() * 14;
        }
      }
      this.world.dustPoints.geometry.attributes.position.needsUpdate = true;
    }
    this.world.dustMat.opacity = (insideCave ? 0.03 : 0.14 + this.weather.intensity * 0.58) * dustVisualScale;
  }

  private updateCamera(dt: number): void {
    if (this.gamePhase === 'title') {
      // Smooth orbital flyover framing rover + Outpost Meridian-4 + crater horizon
      const angle = this.elapsedSec * 0.16 + 0.55;
      _v1.set(
        this.roverX + Math.sin(angle) * 14.5,
        groundHeightAt(this.roverX, this.roverZ) + 5.2 + Math.sin(angle * 0.7) * 1.4,
        this.roverZ + Math.cos(angle) * 14.5,
      );
      _v2.set(0, groundHeightAt(0, 4) + 2.2, 0);
      this.camCurrentPos.lerp(_v1, 1 - Math.exp(-dt * 3));
      this.camCurrentLook.lerp(_v2, 1 - Math.exp(-dt * 3));
      this.camera.position.copy(this.camCurrentPos);
      this.camera.lookAt(this.camCurrentLook);
      if (Math.abs(this.camera.fov - 52) > 0.2) {
        this.camera.fov = 52;
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    if (this.cameraMode === 'first') {
      // NavCam First-Person Mast View
      this.rover.navCamAnchor.getWorldPosition(_v1);
      // Forward vector from mastHead
      this.rover.mastHead.getWorldQuaternion(_quat);
      _v2.set(0, 0, -1).applyQuaternion(_quat).add(_v1);
      this.camera.position.copy(_v1);
      this.camera.lookAt(_v2);
      if (Math.abs(this.camera.fov - this.navFov) > 0.1) {
        this.camera.fov = THREE.MathUtils.damp(this.camera.fov, this.navFov, 10, dt);
        this.camera.updateProjectionMatrix();
      }
      return;
    }

    // Third-person chase/orbit camera with terrain collision pull-in
    if (Math.abs(this.camera.fov - 56) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, 56, 8, dt);
      this.camera.updateProjectionMatrix();
    }

    const totalYaw = this.roverHeading + this.orbitYaw;
    const horizDist = this.orbitDist * Math.cos(this.orbitPitch);
    const vertDist = this.orbitDist * Math.sin(this.orbitPitch);

    const desiredX = this.roverX + Math.sin(totalYaw) * horizDist;
    const desiredZ = this.roverZ + Math.cos(totalYaw) * horizDist;
    const terrainUnderCam = groundHeightAt(desiredX, desiredZ);
    const desiredY = Math.max(
      this.rover.root.position.y + 1.2 + vertDist,
      terrainUnderCam + 1.15,
    );

    _v1.set(desiredX, desiredY, desiredZ);
    _v2.set(this.roverX, this.rover.root.position.y + 1.35, this.roverZ);

    const dampFactor = 1 - Math.exp(-8.5 * dt);
    this.camCurrentPos.lerp(_v1, dampFactor);
    this.camCurrentLook.lerp(_v2, dampFactor);

    this.camera.position.copy(this.camCurrentPos);
    this.camera.lookAt(this.camCurrentLook);
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('gamepadconnected', this.onGamepadConnected);
    window.removeEventListener('gamepaddisconnected', this.onGamepadDisconnected);
    document.removeEventListener('visibilitychange', this.onVisibilityChange);

    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    dom.removeEventListener('wheel', this.onWheel);
    dom.removeEventListener('webglcontextlost', this.onContextLost);

    this.rover.dispose();
    this.station.dispose();
    this.world.dispose();
    this.textures.dispose();
    this.realAssets?.dispose();
    this.initialEnvMap?.dispose();
    this.trackMesh.geometry.dispose();
    (this.trackMesh.material as THREE.Material).dispose();
    this.wheelDustPoints.geometry.dispose();
    this.wheelDustMat.dispose();
    this.renderer.dispose();
    if (dom.parentElement === this.container) {
      this.container.removeChild(dom);
    }
  }
}
