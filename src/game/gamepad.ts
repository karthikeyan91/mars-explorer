import { clamp } from './terrainMath';

export type ControllerKind = 'dualsense' | 'generic';

export interface GamepadButtonsState {
  interact: boolean; // Cross / A
  thruster: boolean; // Circle / B or L1 / LB
  back: boolean; // Circle / B
  headlights: boolean; // Square / X
  cameraToggle: boolean; // Triangle / Y
  brake: boolean; // R1 / RB
  map: boolean; // Create / Share or D-Pad Right
  pause: boolean; // Options / Start
  bag: boolean; // Touchpad click or D-Pad Left
  speedUp: boolean; // D-Pad Up
  speedDown: boolean; // D-Pad Down
  wipeDust: boolean; // L3
  resetCamera: boolean; // R3
}

export interface GamepadControlSnapshot {
  connected: boolean;
  kind: ControllerKind | null;
  forward: number; // -1..1 (Left Stick Y + R2/L2 triggers)
  steer: number; // -1..1 (+1 left, -1 right)
  lookX: number; // -1..1 (Right Stick X)
  lookY: number; // -1..1 (Right Stick Y)
  buttons: GamepadButtonsState;
}

const EMPTY_BUTTONS: GamepadButtonsState = {
  interact: false,
  thruster: false,
  back: false,
  headlights: false,
  cameraToggle: false,
  brake: false,
  map: false,
  pause: false,
  bag: false,
  speedUp: false,
  speedDown: false,
  wipeDust: false,
  resetCamera: false,
};

export const EMPTY_GAMEPAD_SNAPSHOT: GamepadControlSnapshot = {
  connected: false,
  kind: null,
  forward: 0,
  steer: 0,
  lookX: 0,
  lookY: 0,
  buttons: EMPTY_BUTTONS,
};

export function isDualSenseGamepad(id: string | undefined | null): boolean {
  if (!id) return false;
  return /054c|0ce6|0df2|dualsense|ps5|wireless controller/i.test(id);
}

export function selectPreferredGamepad(pads: readonly (Gamepad | null)[] | ArrayLike<Gamepad | null>): Gamepad | null {
  let fallback: Gamepad | null = null;
  for (let i = 0; i < pads.length; i++) {
    const p = pads[i];
    if (!p || !p.connected) continue;
    if (isDualSenseGamepad(p.id)) {
      return p;
    }
    if (!fallback) {
      fallback = p;
    }
  }
  return fallback;
}

export function applyRadialDeadzone(
  rawX: number,
  rawY: number,
  deadzone = 0.16,
): { x: number; y: number } {
  const mag = Math.hypot(rawX, rawY);
  if (mag <= deadzone || !Number.isFinite(mag)) {
    return { x: 0, y: 0 };
  }
  const scaled = clamp((mag - deadzone) / (1 - deadzone), 0, 1);
  const inv = scaled / mag;
  return {
    x: clamp(rawX * inv, -1, 1),
    y: clamp(rawY * inv, -1, 1),
  };
}

function btnPressed(pad: Gamepad, index: number): boolean {
  const b = pad.buttons[index];
  return Boolean(b && (b.pressed || b.value > 0.5));
}

function btnValue(pad: Gamepad, index: number): number {
  const b = pad.buttons[index];
  if (!b) return 0;
  return clamp(typeof b.value === 'number' ? b.value : b.pressed ? 1 : 0, 0, 1);
}

export function readDualSenseInput(pad: Gamepad | null): GamepadControlSnapshot {
  if (!pad || !pad.connected) {
    return EMPTY_GAMEPAD_SNAPSHOT;
  }

  const dualsense = isDualSenseGamepad(pad.id);
  const kind: ControllerKind = dualsense ? 'dualsense' : 'generic';
  const useStandard = pad.mapping === 'standard' || !dualsense;

  const leftStick = applyRadialDeadzone(pad.axes[0] ?? 0, pad.axes[1] ?? 0, 0.16);

  if (useStandard) {
    const rightStick = applyRadialDeadzone(pad.axes[2] ?? 0, pad.axes[3] ?? 0, 0.16);
    const r2 = btnValue(pad, 7);
    const l2 = btnValue(pad, 6);
    const triggerDrive = (r2 > 0.08 ? r2 : 0) - (l2 > 0.08 ? l2 : 0);
    const forward = clamp(-leftStick.y + triggerDrive, -1, 1);

    const circle = btnPressed(pad, 1);
    const l1 = btnPressed(pad, 4);

    return {
      connected: true,
      kind,
      forward,
      steer: -leftStick.x,
      lookX: rightStick.x,
      lookY: rightStick.y,
      buttons: {
        interact: btnPressed(pad, 0), // Cross / A
        thruster: circle || l1, // Circle / B or L1
        back: circle, // Circle / B
        headlights: btnPressed(pad, 2), // Square / X
        cameraToggle: btnPressed(pad, 3), // Triangle / Y
        brake: btnPressed(pad, 5), // R1 / RB
        map: btnPressed(pad, 8) || btnPressed(pad, 15), // Create/Share or D-Pad Right
        pause: btnPressed(pad, 9), // Options / Start
        bag: btnPressed(pad, 17) || btnPressed(pad, 14), // Touchpad Press or D-Pad Left
        speedUp: btnPressed(pad, 12), // D-Pad Up
        speedDown: btnPressed(pad, 13), // D-Pad Down
        wipeDust: btnPressed(pad, 10), // L3
        resetCamera: btnPressed(pad, 11), // R3
      },
    };
  }

  // Raw Linux/Firefox DualSense HID fallback (pad.mapping !== 'standard')
  const rawRx = pad.axes[2] ?? 0;
  const rawRy = pad.axes.length >= 6 ? (pad.axes[5] ?? 0) : (pad.axes[3] ?? 0);
  const rightStick = applyRadialDeadzone(rawRx, rawRy, 0.16);

  // Raw HID L2/R2 sit on axes 3 & 4 (-1 released -> +1 fully pressed) or buttons 6 & 7
  const rawL2 = pad.axes.length >= 5 ? clamp(((pad.axes[3] ?? -1) + 1) * 0.5, 0, 1) : btnValue(pad, 6);
  const rawR2 = pad.axes.length >= 5 ? clamp(((pad.axes[4] ?? -1) + 1) * 0.5, 0, 1) : btnValue(pad, 7);
  const triggerDrive = (rawR2 > 0.08 ? rawR2 : 0) - (rawL2 > 0.08 ? rawL2 : 0);
  const forward = clamp(-leftStick.y + triggerDrive, -1, 1);

  // Linux HID DualSense D-pad hat on axis 9 (-1=Up, -0.43=Right, +0.14=Down, +0.71=Left, ~1.28=neutral)
  const hat = pad.axes.length >= 10 ? (pad.axes[9] ?? 1.28) : 1.28;
  const hatActive = hat >= -1.05 && hat <= 1.05;
  const dpadUp = hatActive && (hat < -0.78 || hat > 0.92);
  const dpadRight = hatActive && hat >= -0.78 && hat < -0.15;
  const dpadDown = hatActive && hat >= -0.15 && hat < 0.42;
  const dpadLeft = hatActive && hat >= 0.42 && hat <= 0.92;

  const circle = btnPressed(pad, 2);
  const l1 = btnPressed(pad, 4);

  return {
    connected: true,
    kind: 'dualsense',
    forward,
    steer: -leftStick.x,
    lookX: rightStick.x,
    lookY: rightStick.y,
    buttons: {
      interact: btnPressed(pad, 1), // Cross
      thruster: circle || l1,
      back: circle,
      headlights: btnPressed(pad, 0), // Square
      cameraToggle: btnPressed(pad, 3), // Triangle
      brake: btnPressed(pad, 5), // R1
      map: btnPressed(pad, 8) || dpadRight,
      pause: btnPressed(pad, 9),
      bag: btnPressed(pad, 13) || dpadLeft, // Touchpad
      speedUp: dpadUp,
      speedDown: dpadDown,
      wipeDust: btnPressed(pad, 10),
      resetCamera: btnPressed(pad, 11),
    },
  };
}
