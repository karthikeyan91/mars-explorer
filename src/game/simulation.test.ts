import test from 'node:test';
import assert from 'node:assert/strict';
import {
  groundHeightAt,
  terrainNormalAt,
  isInsideCave,
  caveCeilingAt,
  getBiomeAt,
  STATION_CENTER,
  STATION_BAY_POS,
  CAVE_CHAMBER_POS,
} from './terrainMath';
import {
  computeMarsEnvironment,
  computeSolarGenerationWatts,
  computePowerConsumptionWatts,
  stepEnergyAndDust,
  stepWeather,
  checkSiteAccess,
  serializeSaveState,
  deserializeSaveState,
} from './simulation';
import { DISCOVERY_SITES } from './worldData';
import {
  isDualSenseGamepad,
  readDualSenseInput,
  selectPreferredGamepad,
} from './gamepad';

test('terrain heightfield is continuous and station pad is flat & grounded', () => {
  const hCenter = groundHeightAt(STATION_CENTER.x, STATION_CENTER.z);
  const hBay = groundHeightAt(STATION_BAY_POS.x, STATION_BAY_POS.z);
  assert.ok(Math.abs(hCenter - hBay) < 0.15, 'Station pad and charging bay should sit at matching flat elevation');

  const spawnNormal = terrainNormalAt(0, 18);
  assert.ok(spawnNormal.slopeDeg < 8, `Spawn slope should be gentle, got ${spawnNormal.slopeDeg}`);
});

test('underground lavatube cave geometry creates interior floor and blocking ceiling', () => {
  assert.equal(isInsideCave(0, 18), false);
  assert.equal(caveCeilingAt(0, 18), null);

  assert.equal(isInsideCave(CAVE_CHAMBER_POS.x, CAVE_CHAMBER_POS.z), true);
  const ceiling = caveCeilingAt(CAVE_CHAMBER_POS.x, CAVE_CHAMBER_POS.z);
  const floor = groundHeightAt(CAVE_CHAMBER_POS.x, CAVE_CHAMBER_POS.z);
  assert.ok(ceiling !== null && ceiling - floor > 4.5, 'Cave chamber must have drivable clearance above floor');
  assert.equal(getBiomeAt(CAVE_CHAMBER_POS.x, CAVE_CHAMBER_POS.z), 'Noctis Subsurface Lavatube');
});

test('solar power drops to zero inside cave or night and responds to dust and weather', () => {
  const noon = computeMarsEnvironment(0.5);
  assert.equal(noon.phaseLabel, 'Daylight');
  assert.ok(noon.sunIntensity > 0.9);

  const midnight = computeMarsEnvironment(0.0);
  assert.equal(midnight.phaseLabel, 'Night');
  assert.equal(midnight.sunIntensity, 0);

  const cleanNoonW = computeSolarGenerationWatts({
    sunIntensity: 1,
    weatherIntensity: 0,
    panelDust: 0,
    insideCave: false,
    upgrades: [],
    nearStationBay: false,
  });
  const dustyStormW = computeSolarGenerationWatts({
    sunIntensity: 1,
    weatherIntensity: 0.9,
    panelDust: 0.8,
    insideCave: false,
    upgrades: [],
    nearStationBay: false,
  });
  const caveW = computeSolarGenerationWatts({
    sunIntensity: 1,
    weatherIntensity: 0,
    panelDust: 0,
    insideCave: true,
    upgrades: [],
    nearStationBay: false,
  });
  assert.ok(cleanNoonW > 120);
  assert.ok(dustyStormW < cleanNoonW * 0.3);
  assert.equal(caveW, 0);
});

test('battery drains under night load, enters power-saving mode below 8%, and dust coating slows dust accumulation', () => {
  const nightDraw = computePowerConsumptionWatts({
    throttleRatio: 1,
    speedMode: 'boost',
    headlightsOn: true,
    activeInstrument: 'drill',
    ambientTempC: -90,
    upgrades: [],
  });
  assert.ok(nightDraw > 100);

  const lowStep = stepEnergyAndDust({
    dt: 10,
    batteryWh: 40,
    panelDust: 0.1,
    solarWatts: 0,
    drawWatts: nightDraw,
    weather: { phase: 'dust_storm', intensity: 0.9, windSpeedMs: 35, visibilityMeters: 50, timerSec: 5, durationSec: 40 },
    speedMs: 8,
    insideCave: false,
    upgrades: [],
  });
  assert.equal(lowStep.powerSavingMode, true);

  const coatedStep = stepEnergyAndDust({
    dt: 10,
    batteryWh: 400,
    panelDust: 0.1,
    solarWatts: 0,
    drawWatts: 20,
    weather: { phase: 'dust_storm', intensity: 0.9, windSpeedMs: 35, visibilityMeters: 50, timerSec: 5, durationSec: 40 },
    speedMs: 8,
    insideCave: false,
    upgrades: ['dust_coating'],
  });
  assert.ok(coatedStep.panelDust < lowStep.panelDust, 'Dust-repellent coating must accumulate less dust');
});

test('weather transitions cleanly and progression gates cave & final discovery properly', () => {
  const stormStart = stepWeather(
    { phase: 'clear', intensity: 0.05, windSpeedMs: 5, visibilityMeters: 250, timerSec: 80, durationSec: 80 },
    1,
    0.1,
  );
  assert.equal(stormStart.phase, 'dust_storm');

  const stage6Site = DISCOVERY_SITES.find((s) => s.storyStage === 6)!;
  const blocked = checkSiteAccess(stage6Site, [], 5);
  assert.equal(blocked.allowed, false);
  const allowed = checkSiteAccess(stage6Site, ['advanced_drill'], 5);
  assert.equal(allowed.allowed, true);
});

import {
  createInitialSuspensionState,
  solveRockerBogieSuspension,
  computeSurfaceMobility,
  ROVER_WHEEL_RADIUS,
  WheelContactSample,
} from './suspensionPhysics';

function makeContacts(heights: [number, number, number, number, number, number], onRockMask = [false, false, false, false, false, false]): WheelContactSample[] {
  return heights.map((h, i) => ({
    rawGroundY: h,
    surfaceType: onRockMask[i] ? 'rocky' : 'fine_dust',
    onRock: onRockMask[i],
  }));
}

test('TEST A: flat ground keeps all 6 wheels grounded and chassis level', () => {
  const prev = createInitialSuspensionState(1.2);
  const solved = solveRockerBogieSuspension({
    prev,
    contacts: makeContacts([1.2, 1.2, 1.2, 1.2, 1.2, 1.2]),
    centerGroundY: 1.2,
    dt: 0.016,
  });

  assert.ok(Math.abs(solved.chassisPitchRad) < 0.001);
  assert.ok(Math.abs(solved.chassisRollRad) < 0.001);
  for (let i = 0; i < 6; i++) {
    const bottomY = solved.wheelCenterWorldY[i] - ROVER_WHEEL_RADIUS;
    assert.ok(Math.abs(bottomY - 1.2) < 0.005, `Wheel ${i} bottom should sit at 1.2, got ${bottomY}`);
  }
});

test('TEST B: single front-left wheel climbs +0.42m rock while chassis remains relatively level', () => {
  let state = createInitialSuspensionState(0);
  const contacts = makeContacts([0.42, 0, 0, 0, 0, 0], [true, false, false, false, false, false]);
  for (let step = 0; step < 30; step++) {
    state = solveRockerBogieSuspension({ prev: state, contacts, centerGroundY: 0, dt: 0.03 });
  }

  // Front-left wheel bottom must climb onto the rock without sinking
  const flBottom = state.wheelCenterWorldY[0] - ROVER_WHEEL_RADIUS;
  assert.ok(flBottom >= 0.415 && flBottom <= 0.425, `FL bottom should track rock height 0.42, got ${flBottom}`);
  // Remaining wheels stay grounded at 0
  assert.ok(Math.abs(state.wheelCenterWorldY[1] - ROVER_WHEEL_RADIUS) < 0.01);
  // Chassis pitch & roll remain tightly stabilized (< 5 degrees despite 0.42m rock)
  const pitchDeg = Math.abs((state.chassisPitchRad * 180) / Math.PI);
  const rollDeg = Math.abs((state.chassisRollRad * 180) / Math.PI);
  assert.ok(pitchDeg < 5.0, `Chassis pitch should stay level (<5 deg), got ${pitchDeg.toFixed(2)}`);
  assert.ok(rollDeg < 5.0, `Chassis roll should stay level (<5 deg), got ${rollDeg.toFixed(2)}`);
  // FL suspension compresses visibly upward relative to FR
  assert.ok(state.wheelSuspensionLocalY[0] > state.wheelSuspensionLocalY[1] + 0.25);
});

test('TEST C & D & F: uneven 6-wheel terrain, wheel depression extension, and stationary contact', () => {
  let state = createInitialSuspensionState(0);
  // ML drops into -0.35m depression, FL climbs +0.25m, RR +0.18m
  const uneven = makeContacts([0.25, -0.05, -0.35, 0.1, -0.08, 0.18]);
  for (let step = 0; step < 60; step++) {
    state = solveRockerBogieSuspension({ prev: state, contacts: uneven, centerGroundY: 0, dt: 0.03 });
  }
  for (let i = 0; i < 6; i++) {
    const bottomY = state.wheelCenterWorldY[i] - ROVER_WHEEL_RADIUS;
    assert.ok(
      Math.abs(bottomY - uneven[i].rawGroundY) < 0.015,
      `Wheel ${i} should maintain ground contact (${uneven[i].rawGroundY}), got ${bottomY}`,
    );
  }
  // ML wheel extends downward cleanly (negative local suspension offset)
  assert.ok(state.wheelSuspensionLocalY[2] < -0.2, `ML should extend into depression, got ${state.wheelSuspensionLocalY[2]}`);

  // TEST F: Stationary stability check
  const stationary = solveRockerBogieSuspension({ prev: state, contacts: uneven, centerGroundY: 0, dt: 0 });
  for (let i = 0; i < 6; i++) {
    const bottomY = stationary.wheelCenterWorldY[i] - ROVER_WHEEL_RADIUS;
    assert.ok(Math.abs(bottomY - uneven[i].rawGroundY) < 0.01);
  }
});

test('TEST E: diagonal slope tilts chassis gradually within safe limits while keeping wheels planted', () => {
  let state = createInitialSuspensionState(0);
  // Front & right higher than rear & left (diagonal slope)
  const slopeContacts = makeContacts([0.35, 0.72, 0.0, 0.38, -0.35, 0.05]);
  for (let step = 0; step < 40; step++) {
    state = solveRockerBogieSuspension({ prev: state, contacts: slopeContacts, centerGroundY: 0.15, dt: 0.03 });
  }
  assert.ok(state.chassisPitchRad > 0.05 && state.chassisPitchRad <= state.maxBodyPitchRad);
  assert.ok(state.chassisRollRad > 0.02 && state.chassisRollRad <= state.maxBodyRollRad);
  for (let i = 0; i < 6; i++) {
    const bottomY = state.wheelCenterWorldY[i] - ROVER_WHEEL_RADIUS;
    assert.ok(Math.abs(bottomY - slopeContacts[i].rawGroundY) < 0.02);
  }
});

test('surface mobility differentiates sand, compact soil, rock contacts, and steep uphill slopes', () => {
  const compact = computeSurfaceMobility({
    contacts: Array(6).fill({ rawGroundY: 0, surfaceType: 'compact_soil', onRock: false }),
    slopeDeg: 2,
    climbingUphill: false,
    upgrades: [],
  });
  const sandSlope = computeSurfaceMobility({
    contacts: [
      { rawGroundY: 0.2, surfaceType: 'loose_sand', onRock: true },
      { rawGroundY: 0, surfaceType: 'loose_sand', onRock: false },
      { rawGroundY: 0, surfaceType: 'loose_sand', onRock: false },
      { rawGroundY: 0, surfaceType: 'loose_sand', onRock: false },
      { rawGroundY: 0, surfaceType: 'loose_sand', onRock: false },
      { rawGroundY: 0, surfaceType: 'loose_sand', onRock: false },
    ],
    slopeDeg: 22,
    climbingUphill: true,
    upgrades: [],
  });
  assert.ok(compact.speedMultiplier > sandSlope.speedMultiplier + 0.25);
  assert.ok(sandSlope.dustKickIntensity > compact.dustKickIntensity);
});

test('save state round-trips through JSON serialization safely', () => {
  const sampleSave = {
    version: 1,
    savedAtIso: '2026-12-17T00:00:00.000Z',
    solDay: 4,
    solTime: 0.52,
    rover: {
      x: -44,
      z: 18,
      headingRad: 1.2,
      batteryWh: 480,
      panelDust: 0.25,
      headlightsOn: true,
      speedMode: 'drive' as const,
    },
    weather: { phase: 'clear' as const, intensity: 0.05, windSpeedMs: 6, visibilityMeters: 250, timerSec: 12, durationSec: 80 },
    researchPoints: 95,
    highestStoryStage: 2,
    transmittedToEarth: false,
    discoveredSiteIds: ['site_riverbed_clay'],
    scannedInstrumentsBySite: { site_riverbed_clay: ['spectrometer', 'drill'] as ('spectrometer' | 'drill')[] },
    samples: [],
    upgrades: ['battery_cell' as const],
    readLogIds: ['log_01_evacuation'],
    waypointSiteId: 'site_lakebed_organics',
  };
  const encoded = serializeSaveState(sampleSave);
  const decoded = deserializeSaveState(encoded);
  assert.deepEqual(decoded, sampleSave);
  assert.equal(deserializeSaveState('not-json'), null);
});

import {
  createInitialThrusterState,
  detectRoverStuck,
  stepThrusterSystem,
  THRUSTER_MAX_HOVER_Y,
  THRUSTER_POWER_WATTS,
} from './thrusterPhysics';
import {
  addStorageItem,
  findNearestCollectible,
  getStorageCount,
  removeOneStorageItem,
  transferStorageToStation,
} from './simulation';
import { MAX_ROVER_STORAGE } from './worldData';

test('emergency thrusters lift smoothly within bounded hover ceiling, consume fuel & battery, cool down, and lock on low battery', () => {
  let thr = createInitialThrusterState();
  // Fire thrusters continuously for 1.5 seconds
  for (let i = 0; i < 30; i++) {
    thr = stepThrusterSystem({ dt: 0.05, prev: thr, requested: true, batteryPct: 80 });
  }
  assert.equal(thr.active, true);
  assert.equal(thr.status, 'active');
  assert.ok(thr.hoverOffsetY > 0.6 && thr.hoverOffsetY <= THRUSTER_MAX_HOVER_Y, `Hover ${thr.hoverOffsetY} should stay bounded`);
  assert.ok(thr.fuelPct < 100);

  // Power draw rises significantly when thrusters fire
  const idleDraw = computePowerConsumptionWatts({
    throttleRatio: 0,
    speedMode: 'drive',
    headlightsOn: false,
    activeInstrument: null,
    ambientTempC: -20,
    upgrades: [],
    thrusterActive: false,
  });
  const boostDraw = computePowerConsumptionWatts({
    throttleRatio: 0,
    speedMode: 'drive',
    headlightsOn: false,
    activeInstrument: null,
    ambientTempC: -20,
    upgrades: [],
    thrusterActive: true,
  });
  assert.equal(boostDraw - idleDraw, THRUSTER_POWER_WATTS);

  // Releasing triggers short cooldown then gradual Martian-gravity touchdown with landing impulse
  thr = stepThrusterSystem({ dt: 0.05, prev: thr, requested: false, batteryPct: 80 });
  assert.equal(thr.active, false);
  assert.equal(thr.status, 'cooling');

  let maxLandingImpulse = 0;
  for (let i = 0; i < 50; i++) {
    thr = stepThrusterSystem({ dt: 0.05, prev: thr, requested: false, batteryPct: 80 });
    if (thr.landingImpulse > maxLandingImpulse) maxLandingImpulse = thr.landingImpulse;
  }
  assert.equal(thr.hoverOffsetY, 0);
  assert.ok(maxLandingImpulse > 0.1, 'Touchdown should produce positive suspension landing impulse');

  // Verify landing impulse compresses rocker-bogie suspension smoothly upon touchdown
  const resting = solveRockerBogieSuspension({
    prev: createInitialSuspensionState(0),
    contacts: makeContacts([0, 0, 0, 0, 0, 0]),
    centerGroundY: 0,
    hoverOffsetY: 0,
    landingImpulse: 0,
    dt: 0,
  });
  const cushioned = solveRockerBogieSuspension({
    prev: createInitialSuspensionState(0),
    contacts: makeContacts([0, 0, 0, 0, 0, 0]),
    centerGroundY: 0,
    hoverOffsetY: 0,
    landingImpulse: 0.9,
    dt: 0,
  });
  assert.ok(cushioned.chassisRootY < resting.chassisRootY, 'Landing impulse must cushion chassis downward');

  // Low battery (<= 8%) locks out thrusters
  const locked = stepThrusterSystem({
    dt: 0.05,
    prev: createInitialThrusterState(),
    requested: true,
    batteryPct: 6,
  });
  assert.equal(locked.active, false);
  assert.equal(locked.status, 'low_battery');
});

test('stuck detection identifies steep tilt, sand stall, and rock blocks, and clears during hover recovery', () => {
  const tilted = detectRoverStuck({
    dt: 0.1,
    prevStuckTimerSec: 0,
    speedMs: 0,
    throttleInput: 0,
    slopeDeg: 26,
    dominantSurface: 'compact_soil',
    rockContactCount: 0,
    hoverOffsetY: 0,
    isBlockedByObstacle: false,
  });
  assert.equal(tilted.isStuck, true);
  assert.equal(tilted.reason, 'tilt');

  const sandStalled = detectRoverStuck({
    dt: 0.3,
    prevStuckTimerSec: 1.0,
    speedMs: 0.2,
    throttleInput: 1,
    slopeDeg: 6,
    dominantSurface: 'loose_sand',
    rockContactCount: 0,
    hoverOffsetY: 0,
    isBlockedByObstacle: false,
  });
  assert.equal(sandStalled.isStuck, true);
  assert.equal(sandStalled.reason, 'sand');

  const recovering = detectRoverStuck({
    dt: 0.1,
    prevStuckTimerSec: 2.0,
    speedMs: 0.2,
    throttleInput: 1,
    slopeDeg: 26,
    dominantSurface: 'loose_sand',
    rockContactCount: 1,
    hoverOffsetY: 0.5,
    isBlockedByObstacle: true,
  });
  assert.equal(recovering.isStuck, false);
});

test('rover storage holds up to 20 items, removes single items, transfers to Research Station, and detects nearby pickups', () => {
  let bag = addStorageItem([], { id: 'red_rock', name: 'Rusty Mars Rock', category: 'rock', points: 10 }).items;
  for (let i = 0; i < MAX_ROVER_STORAGE - 1; i++) {
    const res = addStorageItem(bag, { id: 'red_rock', name: 'Rusty Mars Rock', category: 'rock', points: 10 });
    assert.equal(res.added, true);
    bag = res.items;
  }
  assert.equal(getStorageCount(bag), MAX_ROVER_STORAGE);

  const overflow = addStorageItem(bag, { id: 'crystal', name: 'Quartz', category: 'crystal', points: 20 });
  assert.equal(overflow.added, false);
  assert.equal(overflow.full, true);

  const afterDrop = removeOneStorageItem(bag, 'red_rock');
  assert.equal(getStorageCount(afterDrop), MAX_ROVER_STORAGE - 1);

  const transferred = transferStorageToStation(afterDrop, []);
  assert.equal(getStorageCount(transferred.nextRoverStorage), 0);
  assert.equal(getStorageCount(transferred.nextStationVault), MAX_ROVER_STORAGE - 1);
  assert.equal(transferred.earnedPoints, (MAX_ROVER_STORAGE - 1) * 10);

  const nearPickup = findNearestCollectible(-7, 14, new Set(), []);
  assert.equal(nearPickup.inRange, true);
  assert.equal(nearPickup.item?.id, 'wc_01');
  const afterPickup = findNearestCollectible(-7, 14, new Set(['wc_01']), []);
  assert.notEqual(afterPickup.item?.id, 'wc_01');
});

function makeMockGamepad(overrides: Partial<Gamepad>): Gamepad {
  const buttons: GamepadButton[] = Array.from({ length: 18 }, () => ({
    pressed: false,
    touched: false,
    value: 0,
  }));
  return {
    axes: [0, 0, 0, 0],
    buttons,
    connected: true,
    hapticActuators: [],
    id: 'DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)',
    index: 0,
    mapping: 'standard',
    timestamp: 100,
    vibrationActuator: null as unknown as GamepadHapticActuator,
    ...overrides,
  };
}

test('DualSense selection and standard PS5 button, stick, trigger, and touchpad mapping work accurately', () => {
  assert.equal(isDualSenseGamepad('DualSense Wireless Controller (Vendor: 054c Product: 0ce6)'), true);
  assert.equal(isDualSenseGamepad('Xbox 360 Controller (Vendor: 045e Product: 028e)'), false);

  const genericPad = makeMockGamepad({ id: 'Generic USB Pad', index: 0 });
  const dualSensePad = makeMockGamepad({ index: 1 });
  const picked = selectPreferredGamepad([genericPad, dualSensePad]);
  assert.equal(picked?.index, 1);

  // Press R2 (analog gas), Right Stick look right/up, Circle (thruster), Cross (interact), Touchpad (bag)
  const btns = dualSensePad.buttons.map((b) => ({ ...b }));
  btns[0] = { pressed: true, touched: true, value: 1 }; // Cross
  btns[1] = { pressed: true, touched: true, value: 1 }; // Circle
  btns[7] = { pressed: true, touched: true, value: 0.8 }; // R2 analog gas
  btns[17] = { pressed: true, touched: true, value: 1 }; // Touchpad click
  btns[12] = { pressed: true, touched: true, value: 1 }; // D-Pad Up

  const snap = readDualSenseInput(
    makeMockGamepad({
      axes: [-0.5, 0, 0.7, -0.4],
      buttons: btns,
    }),
  );

  assert.equal(snap.connected, true);
  assert.equal(snap.kind, 'dualsense');
  assert.ok(snap.forward > 0.75, `R2 trigger should drive forward, got ${snap.forward}`);
  assert.ok(snap.steer > 0.3, `Left Stick left should steer positive (+1), got ${snap.steer}`);
  assert.ok(snap.lookX > 0.5 && snap.lookY < -0.2, 'Right Stick should control camera look');
  assert.equal(snap.buttons.interact, true);
  assert.equal(snap.buttons.thruster, true);
  assert.equal(snap.buttons.bag, true);
  assert.equal(snap.buttons.speedUp, true);
});

test('DualSense raw non-standard HID fallback maps axes, L2/R2 triggers, Cross/Circle, and hat D-pad', () => {
  const btns: GamepadButton[] = Array.from({ length: 14 }, () => ({
    pressed: false,
    touched: false,
    value: 0,
  }));
  btns[1] = { pressed: true, touched: true, value: 1 }; // Raw Cross
  btns[4] = { pressed: true, touched: true, value: 1 }; // Raw L1 thruster
  btns[13] = { pressed: true, touched: true, value: 1 }; // Raw Touchpad

  // Axes: [LX=0, LY=0, RX=0.8, L2=-1(off), R2=+1(full), RY=0, ..., Hat=-1(Up)]
  const rawPad = makeMockGamepad({
    mapping: '' as GamepadMappingType,
    axes: [0, 0, 0.8, -1, 1, 0, 0, 0, 0, -1],
    buttons: btns,
  });

  const snap = readDualSenseInput(rawPad);
  assert.equal(snap.kind, 'dualsense');
  assert.ok(snap.forward > 0.95, `Raw R2 axis=+1 should give full forward, got ${snap.forward}`);
  assert.ok(snap.lookX > 0.6, 'Raw Right Stick X should map cleanly');
  assert.equal(snap.buttons.interact, true);
  assert.equal(snap.buttons.thruster, true);
  assert.equal(snap.buttons.bag, true);
  assert.equal(snap.buttons.speedUp, true);
});


