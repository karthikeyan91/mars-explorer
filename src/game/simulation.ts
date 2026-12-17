import { clamp, isInsideCave, STATION_BAY_POS, STATION_CENTER } from './terrainMath';
import { THRUSTER_POWER_WATTS } from './thrusterPhysics';
import {
  CollectibleCategory,
  DiscoverySite,
  InstrumentId,
  InstrumentResult,
  PersistedSaveState,
  SampleRecord,
  SpeedMode,
  StorageItem,
  UpgradeId,
  WeatherState,
  WorldCollectible,
} from './types';
import { DISCOVERY_SITES, MAX_ROVER_STORAGE, WORLD_COLLECTIBLES } from './worldData';

export const SAVE_STORAGE_KEY = 'mars_rover_search_for_life_v1';

// Length of 1 full Martian Sol in real-time seconds (~6.5 minutes for engaging day/sunset/night rhythm)
export const SOL_DURATION_SECONDS = 390;

export interface MarsEnvironmentState {
  solTime: number; // 0..1 (0 = midnight, 0.25 = sunrise, 0.5 = noon, 0.75 = sunset)
  sunElevationRad: number; // -PI/2 .. +PI/2
  sunElevationDeg: number;
  sunIntensity: number; // 0..1
  ambientTempC: number;
  clockLabel: string;
  phaseLabel: 'Night' | 'Dawn' | 'Daylight' | 'Sunset';
}

export function computeMarsEnvironment(solTime: number): MarsEnvironmentState {
  const t = ((solTime % 1) + 1) % 1;
  // Sun peaks at t = 0.5 (noon), rises ~0.25 (06:00), sets ~0.75 (18:00)
  const sunElevationRad = Math.sin((t - 0.25) * Math.PI * 2) * (Math.PI * 0.39);
  const sunElevationDeg = (sunElevationRad * 180) / Math.PI;
  const sunIntensity = clamp(Math.sin(Math.max(0, sunElevationRad)) * 1.15, 0, 1);

  // Martian diurnal temperature swing: -96°C pre-dawn to -11°C mid-afternoon
  const tempWave = Math.sin((t - 0.31) * Math.PI * 2);
  const ambientTempC = Math.round(-54 + tempWave * 42);

  const totalMinutes = Math.floor(t * 24 * 60);
  const hh = String(Math.floor(totalMinutes / 60) % 24).padStart(2, '0');
  const mm = String(totalMinutes % 60).padStart(2, '0');

  let phaseLabel: MarsEnvironmentState['phaseLabel'] = 'Night';
  if (sunElevationDeg > 12) phaseLabel = 'Daylight';
  else if (sunElevationDeg > -6) phaseLabel = t < 0.5 ? 'Dawn' : 'Sunset';

  return {
    solTime: t,
    sunElevationRad,
    sunElevationDeg,
    sunIntensity,
    ambientTempC,
    clockLabel: `${hh}:${mm} MTC`,
    phaseLabel,
  };
}

export function getBatteryCapacityWh(upgrades: UpgradeId[]): number {
  return upgrades.includes('battery_cell') ? 1050 : 600;
}

export function getMaxDriveSpeedMs(upgrades: UpgradeId[], speedMode: SpeedMode, powerSaving: boolean): number {
  if (powerSaving) return 2.2;
  const base = upgrades.includes('reinforced_wheels') ? 1.3 : 1.0;
  switch (speedMode) {
    case 'crawl':
      return 3.2 * base;
    case 'drive':
      return 7.4 * base;
    case 'boost':
      return 11.2 * base;
  }
}

export function getMaxClimbSlopeDeg(upgrades: UpgradeId[]): number {
  return upgrades.includes('reinforced_wheels') ? 36 : 27;
}

export function getScanRangeMultiplier(upgrades: UpgradeId[]): number {
  return upgrades.includes('precision_arm') ? 1.4 : 1.0;
}

export function computeSolarGenerationWatts(params: {
  sunIntensity: number;
  weatherIntensity: number;
  panelDust: number; // 0..1
  insideCave: boolean;
  upgrades: UpgradeId[];
  nearStationBay: boolean;
}): number {
  if (params.nearStationBay) {
    // Outpost Meridian-4 charging pad delivers steady 240 W umbilical trickle + array
    return 240;
  }
  if (params.insideCave || params.sunIntensity <= 0.01) {
    return 0;
  }
  const basePeakW = params.upgrades.includes('solar_array') ? 195 : 135;
  const dustFactor = clamp(1 - params.panelDust * 0.72, 0.22, 1);
  const weatherFactor = clamp(1 - params.weatherIntensity * 0.76, 0.2, 1);
  return basePeakW * params.sunIntensity * dustFactor * weatherFactor;
}

export function computePowerConsumptionWatts(params: {
  throttleRatio: number; // 0..1
  speedMode: SpeedMode;
  headlightsOn: boolean;
  activeInstrument: InstrumentId | null;
  ambientTempC: number;
  upgrades: UpgradeId[];
  thrusterActive?: boolean;
}): number {
  // Base avionics standby
  let watts = 14;
  // Night survival heaters
  if (params.ambientTempC < -45) {
    watts += ((-45 - params.ambientTempC) / 55) * 18;
  }
  // Drive motors
  if (params.throttleRatio > 0.02) {
    const modeScale = params.speedMode === 'crawl' ? 0.55 : params.speedMode === 'boost' ? 1.55 : 1.0;
    watts += 42 * params.throttleRatio * modeScale;
  }
  // LED Headlights
  if (params.headlightsOn) {
    watts += params.upgrades.includes('deep_lights') ? 22 : 16;
  }
  // Emergency thrusters
  if (params.thrusterActive) {
    watts += THRUSTER_POWER_WATTS;
  }
  // Scientific instruments
  if (params.activeInstrument) {
    const instDraw =
      params.activeInstrument === 'drill'
        ? 54
        : params.activeInstrument === 'gpr'
          ? 38
          : params.activeInstrument === 'chemical'
            ? 32
            : 20;
    const armEfficiency = params.upgrades.includes('precision_arm') ? 0.7 : 1.0;
    watts += instDraw * armEfficiency;
  }
  return watts;
}

export function stepEnergyAndDust(params: {
  dt: number;
  batteryWh: number;
  panelDust: number;
  solarWatts: number;
  drawWatts: number;
  weather: WeatherState;
  speedMs: number;
  insideCave: boolean;
  upgrades: UpgradeId[];
}): {
  batteryWh: number;
  batteryPct: number;
  panelDust: number;
  powerSavingMode: boolean;
  remainingMinutes: number;
} {
  const cap = getBatteryCapacityWh(params.upgrades);
  const netWatts = params.solarWatts - params.drawWatts;
  // Scaled time factor so 1 Sol (~390s) feels strategic yet forgiving without tedious waiting
  const simHours = (params.dt / 3600) * 12;
  const nextBattery = clamp(params.batteryWh + netWatts * simHours, 0, cap);
  const batteryPct = (nextBattery / cap) * 100;

  // Dust accumulates faster during storms & high-speed driving, mitigated by dust coating
  const coatingFactor = params.upgrades.includes('dust_coating') ? 0.35 : 1.0;
  const stormDustRate = params.insideCave ? 0 : params.weather.intensity * 0.0085;
  const driveDustRate = (Math.abs(params.speedMs) / 10) * 0.0014;
  const nextDust = clamp(params.panelDust + (stormDustRate + driveDustRate) * coatingFactor * params.dt, 0, 1);

  const powerSavingMode = batteryPct <= 8;
  const drainNet = Math.max(4, params.drawWatts - params.solarWatts);
  const remainingMinutes =
    netWatts >= 0 ? 999 : Math.round(((nextBattery / drainNet) / 12) * 60);

  return {
    batteryWh: nextBattery,
    batteryPct,
    panelDust: nextDust,
    powerSavingMode,
    remainingMinutes,
  };
}

export function stepWeather(weather: WeatherState, dt: number, rngValue = Math.random()): WeatherState {
  const nextTimer = weather.timerSec + dt;
  if (nextTimer < weather.durationSec) {
    // Smooth ramp inside current weather phase
    const progress = nextTimer / weather.durationSec;
    let targetIntensity = 0.05;
    let targetWind = 4.5;
    let targetVis = 260;

    if (weather.phase === 'dust_haze') {
      targetIntensity = 0.38 * Math.sin(progress * Math.PI) + 0.14;
      targetWind = 13 + targetIntensity * 10;
      targetVis = 140 - targetIntensity * 45;
    } else if (weather.phase === 'dust_storm') {
      targetIntensity = 0.25 + 0.72 * Math.sin(progress * Math.PI);
      targetWind = 22 + targetIntensity * 24;
      targetVis = 110 - targetIntensity * 72;
    }

    const blend = 1 - Math.exp(-dt * 0.5);
    return {
      ...weather,
      timerSec: nextTimer,
      intensity: weather.intensity + (targetIntensity - weather.intensity) * blend,
      windSpeedMs: weather.windSpeedMs + (targetWind - weather.windSpeedMs) * blend,
      visibilityMeters: weather.visibilityMeters + (targetVis - weather.visibilityMeters) * blend,
    };
  }

  // Transition to next weather phase
  let nextPhase: WeatherState['phase'] = 'clear';
  let nextDuration = 75 + rngValue * 60;

  if (weather.phase === 'clear') {
    nextPhase = rngValue > 0.42 ? 'dust_haze' : 'dust_storm';
    nextDuration = nextPhase === 'dust_storm' ? 42 + rngValue * 22 : 55 + rngValue * 30;
  } else if (weather.phase === 'dust_haze') {
    nextPhase = rngValue > 0.6 ? 'dust_storm' : 'clear';
    nextDuration = nextPhase === 'dust_storm' ? 45 : 85;
  } else {
    nextPhase = 'clear';
    nextDuration = 95 + rngValue * 45;
  }

  return {
    phase: nextPhase,
    intensity: weather.intensity,
    windSpeedMs: weather.windSpeedMs,
    visibilityMeters: weather.visibilityMeters,
    timerSec: 0,
    durationSec: nextDuration,
  };
}

export function isNearStationBay(x: number, z: number): boolean {
  return Math.hypot(x - STATION_BAY_POS.x, z - STATION_BAY_POS.z) < 7.2;
}

export function isNearStationTerminal(x: number, z: number): boolean {
  return Math.hypot(x - STATION_CENTER.x, z - STATION_CENTER.z) < 16.5;
}

export function findNearestSite(
  x: number,
  z: number,
  upgrades: UpgradeId[],
): { site: DiscoverySite | null; distance: number; inRange: boolean } {
  let best: DiscoverySite | null = null;
  let bestDist = Infinity;
  const rangeMult = getScanRangeMultiplier(upgrades);

  for (const site of DISCOVERY_SITES) {
    const d = Math.hypot(x - site.x, z - site.z);
    if (d < bestDist) {
      bestDist = d;
      best = site;
    }
  }
  if (!best) return { site: null, distance: Infinity, inRange: false };
  return {
    site: best,
    distance: bestDist,
    inRange: bestDist <= best.radius * rangeMult,
  };
}

export function findNearestCollectible(
  x: number,
  z: number,
  collectedIds: ReadonlySet<string>,
  upgrades: UpgradeId[],
): { item: WorldCollectible | null; distance: number; inRange: boolean } {
  let best: WorldCollectible | null = null;
  let bestDist = Infinity;
  const maxDist = 4.2 * getScanRangeMultiplier(upgrades);

  for (const item of WORLD_COLLECTIBLES) {
    if (collectedIds.has(item.id)) continue;
    const d = Math.hypot(x - item.x, z - item.z);
    if (d < bestDist) {
      bestDist = d;
      best = item;
    }
  }
  if (!best) return { item: null, distance: Infinity, inRange: false };
  return {
    item: best,
    distance: bestDist,
    inRange: bestDist <= maxDist,
  };
}

export function checkSiteAccess(
  site: DiscoverySite,
  upgrades: UpgradeId[],
  highestStoryStage: number,
): { allowed: boolean; reason?: string } {
  if (site.requiredUpgrade && !upgrades.includes(site.requiredUpgrade)) {
    const label =
      site.requiredUpgrade === 'deep_lights'
        ? 'Cave Spotlights'
        : site.requiredUpgrade === 'advanced_drill'
          ? 'Super Drill'
          : site.requiredUpgrade;
    return {
      allowed: false,
      reason: `Get the ${label} upgrade at the Research Station first!`,
    };
  }
  if (site.requiredStage && highestStoryStage < site.requiredStage) {
    return {
      allowed: false,
      reason: `Find Clue #${site.requiredStage} first before checking this spot!`,
    };
  }
  return { allowed: true };
}

export function buildInstrumentResult(params: {
  instrument: InstrumentId;
  site: DiscoverySite | null;
  solDay: number;
  ambientTempC: number;
  weather: WeatherState;
  x: number;
  z: number;
}): InstrumentResult {
  const { instrument, site, solDay, ambientTempC, weather, x, z } = params;

  if (!site) {
    // Ambient field scan anywhere on Mars
    if (instrument === 'atmospheric') {
      const ch4 = isInsideCave(x, z) ? '28 ppb (Subsurface)' : `${(5 + weather.intensity * 6).toFixed(1)} ppb`;
      return {
        instrument,
        siteId: null,
        siteName: 'Ambient Martian Field',
        timestampSol: solDay,
        headline: 'Atmospheric Composition & Wind Profile',
        summary: isInsideCave(x, z)
          ? 'Sheltered subterranean air pocket with elevated trace humidity and faint methane drift.'
          : 'Thin CO2-dominated atmosphere with suspended iron-oxide dust aerosols.',
        metrics: [
          { label: 'CO2', value: '95.32 %' },
          { label: 'N2 / Ar', value: '4.49 %' },
          { label: 'CH4 Trace', value: ch4, highlight: isInsideCave(x, z) },
          { label: 'Wind / Temp', value: `${weather.windSpeedMs.toFixed(1)} m/s · ${ambientTempC} °C` },
        ],
      };
    }

    if (instrument === 'gpr') {
      return {
        instrument,
        siteId: null,
        siteName: 'Ambient Regolith Scan',
        timestampSol: solDay,
        headline: 'Ground-Penetrating Radar Profile',
        summary: isInsideCave(x, z)
          ? 'Strong deep cavity echoes detected beneath the lavatube floor.'
          : 'Compacted regolith layer (1.4 m) over fractured volcanic bedrock.',
        metrics: [
          { label: 'Top Regolith', value: '1.4 m Loose Fines' },
          { label: 'Bedrock Depth', value: '1.4 – 8.0 m Basalt' },
          { label: 'Void Echo', value: isInsideCave(x, z) ? 'Cavern Active' : 'None Local' },
        ],
      };
    }

    return {
      instrument,
      siteId: null,
      siteName: 'Open Martian Regolith',
      timestampSol: solDay,
      headline: `${instrument.toUpperCase()} Baseline Reading`,
      summary: 'Standard oxidized basaltic dust and ferric oxide fines. Drive closer to a marked geological or anomalous outcrop for deep site telemetry.',
      metrics: [
        { label: 'SiO2 / Fe2O3', value: '46% / 19%' },
        { label: 'Organics', value: '< 0.01 ppm' },
        { label: 'Coordinates', value: `${x.toFixed(0)}E, ${(-z).toFixed(0)}N` },
      ],
    };
  }

  const customFinding = site.findings[instrument];
  const compEntries = Object.entries(site.composition).map(([k, v]) => ({
    label: k.replace(/_/g, ' '),
    value: `${v}%`,
    highlight: /Organic|Living|Bio|H2O|Methane/i.test(k),
  }));

  const defaultSummary =
    customFinding ??
    `${instrument.toUpperCase()} scan complete on ${site.name}. ${site.shortHint}`;

  return {
    instrument,
    siteId: site.id,
    siteName: site.name,
    timestampSol: solDay,
    headline: `${site.geologicalClass}`,
    summary: defaultSummary,
    metrics: compEntries.slice(0, 4),
    microscopePattern: instrument === 'microscope' ? site.microscopePattern : undefined,
    bioCue: site.category === 'biological_clue' || site.category === 'living_organism',
  };
}

export function createSampleFromSite(site: DiscoverySite, solDay: number, existingCount: number): SampleRecord {
  const num = String(existingCount + 1).padStart(2, '0');
  const bioScore =
    site.storyStage >= 7
      ? 99
      : site.storyStage === 6
        ? 88
        : site.storyStage === 3
          ? 62
          : site.storyStage === 2
            ? 45
            : site.storyStage === 5
              ? 35
              : site.storyStage === 1
                ? 20
                : 4;

  return {
    id: `MARS-S${num}`,
    siteId: site.id,
    name: site.sampleName,
    collectedAtSol: solDay,
    coordsLabel: `${site.x.toFixed(0)}m E, ${(-site.z).toFixed(0)}m N`,
    geologicalClass: site.geologicalClass,
    composition: { ...site.composition },
    analyzedInLab: false,
    labNotes: 'Pending Outpost Meridian-4 laboratory mass-spectrometry & bio-assay verification.',
    significance: site.significance,
    bioScore,
    microscopePattern: site.microscopePattern,
  };
}

export function formatCoordsLabel(x: number, z: number): string {
  // Map world meters to plausible Jezero/Ares local coordinates around 18.38°N 77.58°E
  const lat = 18.38 - z * 0.00045;
  const lon = 77.58 + x * 0.00045;
  return `${lat.toFixed(3)}°N ${lon.toFixed(3)}°E`;
}

export function getSimpleClueText(highestStage: number, upgrades: UpgradeId[], transmitted: boolean): string {
  if (transmitted) {
    return 'You found living alien microbes and told Earth! Keep exploring Mars!';
  }
  switch (highestStage) {
    case 0:
      return 'Follow the orange arrow to the Dry Riverbed to look for old water clues.';
    case 1:
      return 'Drive north to the Old Lake to search for signs of life.';
    case 2:
      return 'Check the bumpy rocks in Kasei Gorge for tiny fossils.';
    case 3:
      return 'Scan the cave trail to find where methane gas is leaking out.';
    case 4:
      return upgrades.includes('deep_lights')
        ? 'Turn on Lights [F] and drive into the dark cave to inspect the ice wall!'
        : 'Visit the Research Station to unlock Cave Spotlights.';
    case 5:
      return upgrades.includes('advanced_drill')
        ? 'Go deeper into the cave to test the glowing wet wall!'
        : 'Visit the Research Station to unlock the Super Drill.';
    case 6:
      return 'Reach the glowing pool at the back of the cave to find living microbes!';
    default:
      return upgrades.includes('deep_comms')
        ? 'Visit the Research Station to send your alien life discovery to Earth!'
        : 'Get the Earth Signal Dish at the Research Station to message Earth!';
  }
}

export function getActiveMissionObjective(highestStage: number, upgrades: UpgradeId[], transmitted: boolean): string {
  return getSimpleClueText(highestStage, upgrades, transmitted);
}

export function getStorageCount(items: readonly StorageItem[]): number {
  let total = 0;
  for (const item of items) {
    total += item.count;
  }
  return total;
}

export function addStorageItem(
  items: readonly StorageItem[],
  item: {
    id: string;
    name: string;
    category: CollectibleCategory;
    points: number;
    microscopePattern?: DiscoverySite['microscopePattern'];
  },
  maxCapacity = MAX_ROVER_STORAGE,
): { items: StorageItem[]; added: boolean; full: boolean } {
  const currentTotal = getStorageCount(items);
  if (currentTotal >= maxCapacity) {
    return { items: [...items], added: false, full: true };
  }

  const idx = items.findIndex((entry) => entry.id === item.id);
  if (idx >= 0) {
    const updated = items.map((entry, i) =>
      i === idx ? { ...entry, count: entry.count + 1 } : entry,
    );
    return { items: updated, added: true, full: currentTotal + 1 >= maxCapacity };
  }

  return {
    items: [
      ...items,
      {
        id: item.id,
        name: item.name,
        category: item.category,
        count: 1,
        points: item.points,
        microscopePattern: item.microscopePattern,
      },
    ],
    added: true,
    full: currentTotal + 1 >= maxCapacity,
  };
}

export function removeOneStorageItem(items: readonly StorageItem[], id: string): StorageItem[] {
  const next: StorageItem[] = [];
  for (const item of items) {
    if (item.id !== id) {
      next.push(item);
    } else if (item.count > 1) {
      next.push({ ...item, count: item.count - 1 });
    }
  }
  return next;
}

export function transferStorageToStation(
  roverStorage: readonly StorageItem[],
  stationVault: readonly StorageItem[],
): {
  nextRoverStorage: StorageItem[];
  nextStationVault: StorageItem[];
  transferredCount: number;
  earnedPoints: number;
} {
  let transferredCount = 0;
  let earnedPoints = 0;
  const merged = stationVault.map((entry) => ({ ...entry }));

  for (const item of roverStorage) {
    transferredCount += item.count;
    earnedPoints += item.count * item.points;
    const existing = merged.find((v) => v.id === item.id);
    if (existing) {
      existing.count += item.count;
    } else {
      merged.push({ ...item });
    }
  }

  return {
    nextRoverStorage: [],
    nextStationVault: merged,
    transferredCount,
    earnedPoints,
  };
}

export function serializeSaveState(state: PersistedSaveState): string {
  return JSON.stringify(state);
}

export function deserializeSaveState(raw: string | null): PersistedSaveState | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as PersistedSaveState;
    if (
      !parsed ||
      typeof parsed !== 'object' ||
      typeof parsed.version !== 'number' ||
      !parsed.rover ||
      typeof parsed.rover.x !== 'number' ||
      typeof parsed.rover.z !== 'number'
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
