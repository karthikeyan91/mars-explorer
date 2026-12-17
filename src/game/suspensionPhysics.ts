import { clamp, MarsSurfaceType } from './terrainMath';
import { UpgradeId } from './types';

export const ROVER_WHEEL_RADIUS = 0.36;
export const ROVER_CHASSIS_NOMINAL_Y = 0.72; // Root-relative chassisGroup height when wheels rest at y = 0.36
export const ROVER_WHEEL_MAX_TRAVEL = 0.58; // Max suspension vertical compression/extension per wheel (m)
export const ROVER_MIN_BELLY_CLEARANCE = 0.38; // Minimum clearance between terrain under center & belly bottom

export interface WheelSpec {
  index: number;
  id: 'FL' | 'FR' | 'ML' | 'MR' | 'RL' | 'RR';
  side: -1 | 1;
  axle: 'front' | 'mid' | 'rear';
  localX: number;
  localZ: number;
}

export const ROVER_WHEEL_SPECS: readonly WheelSpec[] = [
  { index: 0, id: 'FL', side: -1, axle: 'front', localX: -1.12, localZ: -1.15 },
  { index: 1, id: 'FR', side: 1, axle: 'front', localX: 1.12, localZ: -1.15 },
  { index: 2, id: 'ML', side: -1, axle: 'mid', localX: -1.12, localZ: 0.05 },
  { index: 3, id: 'MR', side: 1, axle: 'mid', localX: 1.12, localZ: 0.05 },
  { index: 4, id: 'RL', side: -1, axle: 'rear', localX: -1.12, localZ: 1.25 },
  { index: 5, id: 'RR', side: 1, axle: 'rear', localX: 1.12, localZ: 1.25 },
] as const;

export interface WheelContactSample {
  rawGroundY: number;
  surfaceType: MarsSurfaceType;
  onRock: boolean;
}

export interface SuspensionState {
  initialized: boolean;
  smoothedContactY: [number, number, number, number, number, number];
  chassisRootY: number;
  chassisPitchRad: number;
  chassisRollRad: number;
  leftRockerRad: number;
  rightRockerRad: number;
  leftBogieRad: number;
  rightBogieRad: number;
  wheelCenterWorldY: [number, number, number, number, number, number];
  wheelSuspensionLocalY: [number, number, number, number, number, number]; // Offset from nominal wheel y=0.36
  wheelCompression: [number, number, number, number, number, number]; // -1 (extended) .. +1 (compressed)
  maxBodyPitchRad: number;
  maxBodyRollRad: number;
}

export function createInitialSuspensionState(initialGroundY = 0): SuspensionState {
  const c = initialGroundY;
  const wc = c + ROVER_WHEEL_RADIUS;
  return {
    initialized: false,
    smoothedContactY: [c, c, c, c, c, c],
    chassisRootY: c,
    chassisPitchRad: 0,
    chassisRollRad: 0,
    leftRockerRad: 0,
    rightRockerRad: 0,
    leftBogieRad: 0,
    rightBogieRad: 0,
    wheelCenterWorldY: [wc, wc, wc, wc, wc, wc],
    wheelSuspensionLocalY: [0, 0, 0, 0, 0, 0],
    wheelCompression: [0, 0, 0, 0, 0, 0],
    maxBodyPitchRad: (18 * Math.PI) / 180,
    maxBodyRollRad: (13 * Math.PI) / 180,
  };
}

function dampVal(current: number, target: number, lambda: number, dt: number): number {
  if (dt <= 0) return target;
  return current + (target - current) * (1 - Math.exp(-lambda * dt));
}

/**
 * Pure 6-wheel NASA Rocker-Bogie Kinematic Solver with Differential Chassis Stabilization.
 * Ensures every wheel maintains exact ground/rock contact while keeping the main chassis
 * as level as mechanically possible and allowing realistic gradual pitch/roll on slopes.
 */
export function solveRockerBogieSuspension(params: {
  prev: SuspensionState;
  contacts: readonly WheelContactSample[];
  centerGroundY: number;
  hoverOffsetY?: number;
  thrusterActive?: boolean;
  landingImpulse?: number;
  dt: number;
}): SuspensionState {
  const {
    prev,
    contacts,
    centerGroundY,
    hoverOffsetY = 0,
    thrusterActive = false,
    landingImpulse = 0,
    dt,
  } = params;
  const nextContacts: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];

  for (let i = 0; i < 6; i++) {
    const rawY = contacts[i].rawGroundY;
    if (!prev.initialized || dt <= 0) {
      nextContacts[i] = rawY;
    } else {
      // Smooth upward compression & downward extension while clamping against sinking below terrain/rocks
      const lambda = rawY > prev.smoothedContactY[i] ? 24 : 15;
      const damped = dampVal(prev.smoothedContactY[i], rawY, lambda, dt);
      nextContacts[i] = Math.max(damped, rawY - 0.004);
    }
  }

  const [yFL, yFR, yML, yMR, yRL, yRR] = nextContacts;

  // 1. Bogie linkages average mid & rear wheel contacts on each side
  const leftBogieY = 0.5 * (yML + yRL);
  const rightBogieY = 0.5 * (yMR + yRR);
  const leftBogiePitch = clamp(Math.atan2(yML - yRL, 1.2), -0.48, 0.48);
  const rightBogiePitch = clamp(Math.atan2(yMR - yRR, 1.2), -0.48, 0.48);

  // 2. Rocker linkages connect Front wheel (-1.15) to Bogie pivot (+0.65) around Differential (+0.05)
  const leftRockerPitch = clamp(Math.atan2(yFL - leftBogieY, 1.8), -0.48, 0.48);
  const rightRockerPitch = clamp(Math.atan2(yFR - rightBogieY, 1.8), -0.48, 0.48);

  // Lever-arm height at differential pivot (z = +0.05: 1.20m to front, 0.60m to bogie)
  const leftDiffY = (0.6 * yFL + 1.2 * leftBogieY) / 1.8;
  const rightDiffY = (0.6 * yFR + 1.2 * rightBogieY) / 1.8;
  const balancedBaseY = 0.5 * (leftDiffY + rightDiffY);

  // 3. Differential Gearbox & Chassis Stabilization (levels further during active thruster boost)
  const avgRockerPitch = 0.5 * (leftRockerPitch + rightRockerPitch);
  const pitchAsymmetry = Math.abs(leftRockerPitch - rightRockerPitch);
  const pitchIsolation = clamp(1 - pitchAsymmetry * 1.35, 0.42, 0.85);
  const hoverLevelFactor = thrusterActive || hoverOffsetY > 0.15 ? 0.25 : 1.0;
  const targetPitch = clamp(
    avgRockerPitch * pitchIsolation * hoverLevelFactor,
    -prev.maxBodyPitchRad,
    prev.maxBodyPitchRad,
  );

  // Left vs Right side elevation (note: in Three.js YXZ, +Z rotation raises +X right side)
  const leftSideAvg = (yFL + yML + yRL) / 3;
  const rightSideAvg = (yFR + yMR + yRR) / 3;
  const rawRoll = Math.atan2(rightSideAvg - leftSideAvg, 2.24);
  const leftSpan = Math.max(yFL, yML, yRL) - Math.min(yFL, yML, yRL);
  const rightSpan = Math.max(yFR, yMR, yRR) - Math.min(yFR, yMR, yRR);
  const singleWheelBump = Math.abs(leftSpan - rightSpan);
  const rollCompliance = clamp(0.68 - singleWheelBump * 0.65, 0.28, 0.72);
  const targetRoll = clamp(
    rawRoll * rollCompliance * hoverLevelFactor,
    -prev.maxBodyRollRad,
    prev.maxBodyRollRad,
  );

  // Enforce minimum belly clearance above terrain directly under the rover center
  // Plus thruster hover altitude + brief landing cushion compression
  const minSafeRootY = centerGroundY + ROVER_MIN_BELLY_CLEARANCE - 0.64;
  const landingDip = hoverOffsetY <= 0.02 ? landingImpulse * 0.11 : 0;
  const targetRootY = Math.max(balancedBaseY, minSafeRootY) + hoverOffsetY - landingDip;

  const chassisRootY = !prev.initialized || dt <= 0
    ? targetRootY
    : dampVal(prev.chassisRootY, targetRootY, thrusterActive ? 14 : 12, dt);
  const chassisPitchRad = !prev.initialized || dt <= 0
    ? targetPitch
    : dampVal(prev.chassisPitchRad, targetPitch, thrusterActive ? 11 : 9, dt);
  const chassisRollRad = !prev.initialized || dt <= 0
    ? targetRoll
    : dampVal(prev.chassisRollRad, targetRoll, thrusterActive ? 11 : 9, dt);

  // 4. Solve exact local suspension offset for all 6 wheels.
  // When airborne (hoverOffsetY > 0.04), wheels extend slightly downward smoothly until touchdown!
  const sinP = Math.sin(chassisPitchRad);
  const cosP = Math.cos(chassisPitchRad);
  const sinR = Math.sin(chassisRollRad);
  const cosR = Math.cos(chassisRollRad);
  const denom = Math.max(0.5, cosP * cosR);

  const wheelCenterWorldY: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  const wheelSuspensionLocalY: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];
  const wheelCompression: [number, number, number, number, number, number] = [0, 0, 0, 0, 0, 0];

  for (let i = 0; i < 6; i++) {
    const spec = ROVER_WHEEL_SPECS[i];
    const desiredCenterY = nextContacts[i] + ROVER_WHEEL_RADIUS;
    const nominalWorldCenterY =
      chassisRootY + ROVER_WHEEL_RADIUS * denom - spec.localZ * sinP + spec.localX * sinR * cosP;

    let neededDeltaLocalY: number;
    if (hoverOffsetY > 0.03) {
      // Gently droop wheels slightly while hovering, clamped to ground clearance
      const groundFloorLocal = (desiredCenterY - nominalWorldCenterY) / denom;
      neededDeltaLocalY = Math.max(groundFloorLocal, -0.18 * clamp(hoverOffsetY, 0, 1));
    } else {
      neededDeltaLocalY = (desiredCenterY - nominalWorldCenterY) / denom;
    }
    const clampedLocalOffset = clamp(neededDeltaLocalY, -ROVER_WHEEL_MAX_TRAVEL, ROVER_WHEEL_MAX_TRAVEL);

    wheelSuspensionLocalY[i] = clampedLocalOffset;
    wheelCenterWorldY[i] = nominalWorldCenterY + clampedLocalOffset * denom;
    wheelCompression[i] = clamp(clampedLocalOffset / ROVER_WHEEL_MAX_TRAVEL, -1, 1);
  }

  return {
    initialized: true,
    smoothedContactY: nextContacts,
    chassisRootY,
    chassisPitchRad,
    chassisRollRad,
    leftRockerRad: leftRockerPitch - chassisPitchRad,
    rightRockerRad: rightRockerPitch - chassisPitchRad,
    leftBogieRad: leftBogiePitch - leftRockerPitch,
    rightBogieRad: rightBogiePitch - rightRockerPitch,
    wheelCenterWorldY,
    wheelSuspensionLocalY,
    wheelCompression,
    maxBodyPitchRad: prev.maxBodyPitchRad,
    maxBodyRollRad: prev.maxBodyRollRad,
  };
}

export interface SurfaceMobilityMetrics {
  dominantSurface: MarsSurfaceType;
  tractionMultiplier: number; // 0.65..1.05
  speedMultiplier: number; // 0.55..1.05
  dustKickIntensity: number; // 0..1
  rockContactCount: number;
}

const SURFACE_PROPS: Record<MarsSurfaceType, { traction: number; dragSpeed: number; dustiness: number }> = {
  station_pad: { traction: 1.05, dragSpeed: 1.04, dustiness: 0.04 },
  compact_soil: { traction: 0.98, dragSpeed: 1.0, dustiness: 0.35 },
  fine_dust: { traction: 0.88, dragSpeed: 0.9, dustiness: 0.85 },
  loose_sand: { traction: 0.74, dragSpeed: 0.78, dustiness: 0.95 },
  rocky: { traction: 0.84, dragSpeed: 0.82, dustiness: 0.42 },
  bedrock: { traction: 0.92, dragSpeed: 0.94, dustiness: 0.16 },
};

export function computeSurfaceMobility(params: {
  contacts: readonly WheelContactSample[];
  slopeDeg: number;
  climbingUphill: boolean;
  upgrades: UpgradeId[];
}): SurfaceMobilityMetrics {
  let tractionSum = 0;
  let speedSum = 0;
  let dustSum = 0;
  let rockContactCount = 0;
  const counts: Record<MarsSurfaceType, number> = {
    station_pad: 0,
    compact_soil: 0,
    fine_dust: 0,
    loose_sand: 0,
    rocky: 0,
    bedrock: 0,
  };

  for (const c of params.contacts) {
    counts[c.surfaceType] += 1;
    const p = SURFACE_PROPS[c.surfaceType];
    tractionSum += p.traction;
    speedSum += p.dragSpeed;
    dustSum += p.dustiness;
    if (c.onRock) rockContactCount += 1;
  }

  let dominantSurface: MarsSurfaceType = 'fine_dust';
  let bestCount = -1;
  for (const key of Object.keys(counts) as MarsSurfaceType[]) {
    if (counts[key] > bestCount) {
      bestCount = counts[key];
      dominantSurface = key;
    }
  }

  const n = Math.max(1, params.contacts.length);
  let tractionMultiplier = tractionSum / n;
  let speedMultiplier = speedSum / n;
  const dustKickIntensity = dustSum / n;

  // Reinforced titanium wheels mitigate loose sand & rocky drag
  if (params.upgrades.includes('reinforced_wheels')) {
    tractionMultiplier = clamp(tractionMultiplier + 0.1, 0.75, 1.08);
    speedMultiplier = clamp(speedMultiplier + 0.08, 0.72, 1.08);
  }

  // Slow down realistically when climbing rocks or steep slopes
  if (rockContactCount > 0) {
    speedMultiplier *= clamp(1 - rockContactCount * 0.06, 0.72, 1);
  }
  if (params.climbingUphill && params.slopeDeg > 8) {
    const slopeDrag = clamp(1 - ((params.slopeDeg - 8) / 28) * 0.42, 0.56, 1);
    speedMultiplier *= slopeDrag;
  }

  return {
    dominantSurface,
    tractionMultiplier,
    speedMultiplier,
    dustKickIntensity,
    rockContactCount,
  };
}
