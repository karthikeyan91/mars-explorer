import { clamp, MarsSurfaceType } from './terrainMath';
import { StuckReason, ThrusterStatus } from './types';

export const THRUSTER_MAX_FUEL = 100;
export const THRUSTER_BURN_PER_SEC = 28; // ~3.5s continuous thrust
export const THRUSTER_RECHARGE_PER_SEC = 22;
export const THRUSTER_BURNOUT_COOLDOWN_SEC = 1.65;
export const THRUSTER_PURGE_COOLDOWN_SEC = 0.45;
export const THRUSTER_POWER_WATTS = 165;
export const THRUSTER_MAX_HOVER_Y = 1.55; // Keeps rover close to Mars surface (no free flight)
export const MARS_GRAVITY_MS2 = 3.72;

export interface ThrusterState {
  active: boolean;
  status: ThrusterStatus;
  fuelPct: number;
  cooldownRemainingSec: number;
  hoverOffsetY: number;
  verticalVel: number;
  landingImpulse: number; // 0..1 triggers suspension cushion compression on touchdown
}

export function createInitialThrusterState(fuelPct = THRUSTER_MAX_FUEL): ThrusterState {
  return {
    active: false,
    status: 'ready',
    fuelPct: clamp(fuelPct, 0, THRUSTER_MAX_FUEL),
    cooldownRemainingSec: 0,
    hoverOffsetY: 0,
    verticalVel: 0,
    landingImpulse: 0,
  };
}

export function stepThrusterSystem(params: {
  dt: number;
  prev: ThrusterState;
  requested: boolean;
  batteryPct: number;
}): ThrusterState {
  const { dt, prev, requested, batteryPct } = params;
  const lowBattery = batteryPct <= 8;

  let fuel = prev.fuelPct;
  let cooldown = Math.max(0, prev.cooldownRemainingSec - dt);
  let active = false;
  let status: ThrusterStatus = 'ready';

  if (lowBattery) {
    active = false;
    status = 'low_battery';
    if (prev.active) {
      cooldown = Math.max(cooldown, THRUSTER_PURGE_COOLDOWN_SEC);
    }
  } else if (cooldown > 0) {
    active = false;
    status = 'cooling';
  } else if (requested && fuel > 0.5) {
    active = true;
    status = 'active';
    fuel = Math.max(0, fuel - THRUSTER_BURN_PER_SEC * dt);
    if (fuel <= 0.1) {
      fuel = 0;
      active = false;
      cooldown = THRUSTER_BURNOUT_COOLDOWN_SEC;
      status = 'cooling';
    }
  } else {
    if (prev.active && !requested) {
      cooldown = Math.max(cooldown, THRUSTER_PURGE_COOLDOWN_SEC);
      status = 'cooling';
    } else {
      fuel = Math.min(THRUSTER_MAX_FUEL, fuel + THRUSTER_RECHARGE_PER_SEC * dt);
      status = 'ready';
    }
  }

  // Vertical thruster lift & gradual Mars-gravity landing physics (bounded hover height)
  let hoverY = prev.hoverOffsetY;
  let vy = prev.verticalVel;
  let landingImpulse = Math.max(0, prev.landingImpulse - dt * 2.8);

  if (active) {
    // Lift quickly off pits/rocks toward target hover cushion (~1.15m) with soft ceiling at 1.55m
    const targetHover = 1.15;
    const headroom = clamp((targetHover - hoverY) / targetHover, -0.35, 1);
    const upwardAccel = 5.4 * headroom + 1.1 - vy * 2.4;
    vy += upwardAccel * dt;
    hoverY += vy * dt;
    if (hoverY > THRUSTER_MAX_HOVER_Y) {
      hoverY = THRUSTER_MAX_HOVER_Y;
      vy = Math.min(0, vy);
    }
    if (hoverY < 0) {
      hoverY = 0;
      vy = Math.max(0, vy);
    }
  } else if (hoverY > 0.001 || vy > 0) {
    vy -= MARS_GRAVITY_MS2 * dt;
    hoverY += vy * dt;
    if (hoverY <= 0) {
      const impact = clamp(Math.abs(vy) / 3.8, 0.12, 1.0);
      landingImpulse = Math.max(landingImpulse, impact);
      hoverY = 0;
      vy = 0;
    }
  } else {
    hoverY = 0;
    vy = 0;
  }

  return {
    active,
    status,
    fuelPct: fuel,
    cooldownRemainingSec: cooldown,
    hoverOffsetY: hoverY,
    verticalVel: vy,
    landingImpulse,
  };
}

export function detectRoverStuck(params: {
  dt: number;
  prevStuckTimerSec: number;
  speedMs: number;
  throttleInput: number;
  slopeDeg: number;
  dominantSurface: MarsSurfaceType;
  rockContactCount: number;
  hoverOffsetY: number;
  isBlockedByObstacle: boolean;
}): { nextStuckTimerSec: number; isStuck: boolean; reason: StuckReason } {
  const {
    dt,
    prevStuckTimerSec,
    speedMs,
    throttleInput,
    slopeDeg,
    dominantSurface,
    rockContactCount,
    hoverOffsetY,
    isBlockedByObstacle,
  } = params;

  // Rover hovering on thrusters is actively recovering
  if (hoverOffsetY > 0.22) {
    return { nextStuckTimerSec: 0, isStuck: false, reason: null };
  }

  // Dangerous tilt triggers immediate warning
  if (slopeDeg >= 24) {
    return {
      nextStuckTimerSec: Math.min(3, prevStuckTimerSec + dt),
      isStuck: true,
      reason: 'tilt',
    };
  }

  const tryingToMove = Math.abs(throttleInput) > 0.15;
  const stalled = Math.abs(speedMs) < 0.55;

  if (tryingToMove && (stalled || isBlockedByObstacle)) {
    const nextTimer = prevStuckTimerSec + dt;
    if (nextTimer >= 1.1) {
      let reason: StuckReason = 'pit';
      if (rockContactCount > 0 || isBlockedByObstacle) reason = 'rock';
      else if (slopeDeg >= 16) reason = 'slope';
      else if (dominantSurface === 'loose_sand') reason = 'sand';
      return { nextStuckTimerSec: Math.min(3, nextTimer), isStuck: true, reason };
    }
    return { nextStuckTimerSec: nextTimer, isStuck: false, reason: null };
  }

  const decayed = Math.max(0, prevStuckTimerSec - dt * 1.8);
  return {
    nextStuckTimerSec: decayed,
    isStuck: decayed >= 1.1,
    reason: null,
  };
}
