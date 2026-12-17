export type GamePhase = 'title' | 'playing' | 'paused' | 'gameover';

export type CameraMode = 'third' | 'first';

export type SpeedMode = 'crawl' | 'drive' | 'boost';

export type DustDensity = 'off' | 'low' | 'normal';

export type ThrusterStatus = 'ready' | 'active' | 'cooling' | 'low_battery';

export type StuckReason = 'pit' | 'sand' | 'slope' | 'rock' | 'tilt' | null;

export type CollectibleCategory =
  | 'rock'
  | 'mineral'
  | 'crystal'
  | 'meteorite'
  | 'soil'
  | 'unusual'
  | 'bio';

export type InstrumentId =
  | 'spectrometer'
  | 'drill'
  | 'microscope'
  | 'gpr'
  | 'atmospheric'
  | 'chemical'
  | 'camera';

export type UpgradeId =
  | 'battery_cell'
  | 'solar_array'
  | 'dust_coating'
  | 'deep_lights'
  | 'reinforced_wheels'
  | 'advanced_drill'
  | 'precision_arm'
  | 'deep_comms';

export type DiscoveryCategory =
  | 'geological'
  | 'biological_clue'
  | 'artifact'
  | 'subsurface'
  | 'living_organism';

export interface UpgradeDefinition {
  id: UpgradeId;
  name: string;
  cost: number;
  summary: string;
  effectLabel: string;
}

export interface StorageItem {
  id: string;
  name: string;
  category: CollectibleCategory;
  count: number;
  points: number;
  microscopePattern?: DiscoverySite['microscopePattern'];
}

export interface WorldCollectible {
  id: string;
  itemId: string;
  name: string;
  category: CollectibleCategory;
  x: number;
  z: number;
  points: number;
}

export interface DiscoverySite {
  id: string;
  name: string;
  region: string;
  x: number;
  z: number;
  radius: number;
  category: DiscoveryCategory;
  storyStage: number; // 0 for ambient discoveries, 1..7 for main Search for Life arc
  requiredUpgrade?: UpgradeId;
  requiredStage?: number;
  naturalExplanation: boolean;
  recommendedInstruments: InstrumentId[];
  drillable: boolean;
  researchReward: number;
  shortHint: string;
  geologicalClass: string;
  composition: Record<string, number>;
  findings: Partial<Record<InstrumentId, string>>;
  microscopePattern:
    | 'basalt_crystal'
    | 'clay_phyllosilicate'
    | 'organic_kerogen'
    | 'micro_filament'
    | 'ice_brine'
    | 'biofilm_colony'
    | 'living_microbe';
  sampleName: string;
  sampleCategory?: CollectibleCategory;
  significance: string;
}

export interface SampleRecord {
  id: string;
  siteId: string;
  name: string;
  collectedAtSol: number;
  coordsLabel: string;
  geologicalClass: string;
  composition: Record<string, number>;
  analyzedInLab: boolean;
  labNotes: string;
  significance: string;
  bioScore: number;
  microscopePattern: DiscoverySite['microscopePattern'];
}

export interface InstrumentResult {
  instrument: InstrumentId;
  siteId: string | null;
  siteName: string;
  timestampSol: number;
  headline: string;
  summary: string;
  metrics: Array<{ label: string; value: string; highlight?: boolean }>;
  microscopePattern?: DiscoverySite['microscopePattern'];
  bioCue?: boolean;
  itemRewarded?: {
    name: string;
    category: CollectibleCategory;
    added: boolean;
    storageFull?: boolean;
  };
}

export interface WeatherState {
  phase: 'clear' | 'dust_haze' | 'dust_storm';
  intensity: number; // 0..1
  windSpeedMs: number;
  visibilityMeters: number;
  timerSec: number;
  durationSec: number;
}

export interface RoverTelemetry {
  x: number;
  y: number;
  z: number;
  headingRad: number;
  speedMs: number;
  slopeDeg: number;
  biome: string;
  insideCave: boolean;
  nearStationBay: boolean;
  nearStationTerminal: boolean;
  nearestSiteId: string | null;
  nearestSiteDistance: number;
  nearestCollectibleId: string | null;
  nearestCollectibleName: string | null;
  batteryWh: number;
  batteryCapacityWh: number;
  batteryPct: number;
  solarWatts: number;
  solarCharging: boolean;
  isDaylight: boolean;
  drawWatts: number;
  netWatts: number;
  remainingMinutes: number;
  panelDust: number; // 0..1 (0 = clean, 1 = heavily coated)
  powerSavingMode: boolean;
  headlightsOn: boolean;
  speedMode: SpeedMode;
  cameraMode: CameraMode;
  navCamZoomFov: number;
  thrusterStatus: ThrusterStatus;
  thrusterFuelPct: number;
  thrusterCooldownSec: number;
  thrusterActive: boolean;
  hoverOffsetY: number;
  isStuck: boolean;
  stuckReason: StuckReason;
  gamepadConnected: boolean;
  gamepadType: 'dualsense' | 'generic' | null;
}

export interface MissionLogEntry {
  id: string;
  title: string;
  author: string;
  solStamp: string;
  summary: string;
  body: string;
  unlockHint?: string;
}

export interface PersistedSaveState {
  version: number;
  savedAtIso: string;
  solDay: number;
  solTime: number; // 0..1
  rover: {
    x: number;
    z: number;
    headingRad: number;
    batteryWh: number;
    panelDust: number;
    headlightsOn: boolean;
    speedMode: SpeedMode;
    thrusterFuelPct?: number;
  };
  weather: WeatherState;
  researchPoints: number;
  highestStoryStage: number; // 0..7
  transmittedToEarth: boolean;
  discoveredSiteIds: string[];
  scannedInstrumentsBySite: Record<string, InstrumentId[]>;
  samples: SampleRecord[];
  roverStorage?: StorageItem[];
  stationVault?: StorageItem[];
  collectedWorldIds?: string[];
  upgrades: UpgradeId[];
  readLogIds: string[];
  waypointSiteId: string | null;
}
