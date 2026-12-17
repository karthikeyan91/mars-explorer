import React, { useState } from 'react';
import {
  AlertTriangle,
  Battery,
  BatteryWarning,
  ChevronDown,
  ChevronUp,
  Compass,
  Eye,
  Flame,
  Gamepad2,
  HelpCircle,
  Lightbulb,
  Map as MapIcon,
  Moon,
  Package,
  Pause,
  Save,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
  Wind,
} from 'lucide-react';
import { getSimpleClueText, getStorageCount } from '../game/simulation';
import {
  DustDensity,
  RoverTelemetry,
  SpeedMode,
  StorageItem,
  UpgradeId,
} from '../game/types';
import { DISCOVERY_SITES, MAX_ROVER_STORAGE } from '../game/worldData';

interface GameHudProps {
  telemetry: RoverTelemetry;
  highestStoryStage: number;
  upgrades: UpgradeId[];
  transmittedToEarth: boolean;
  roverStorage: StorageItem[];
  muted: boolean;
  dustDensity: DustDensity;
  interactPrompt: {
    action: 'collectible' | 'station' | 'site' | null;
    targetId: string | null;
    label: string | null;
  };
  waypointSiteId: string | null;
  toastMessage: string | null;
  onToggleMute: () => void;
  onChangeDustDensity: (density: DustDensity) => void;
  onOpenMap: () => void;
  onOpenStorage: () => void;
  onSaveGame: () => void;
  onOpenHelp: () => void;
  onOpenPause: () => void;
  onInteract: () => void;
  onToggleCamera: () => void;
  onToggleHeadlights: () => void;
  onSetSpeedMode: (mode: SpeedMode) => void;
  onCleanPanels: () => void;
  onWaitForMorning: () => void;
  onThrusterPressStart: () => void;
  onThrusterPressEnd: () => void;
}

const SPEED_LABELS: Record<SpeedMode, string> = {
  crawl: 'Slow',
  drive: 'Fast',
  boost: 'Turbo',
};

const STUCK_LABELS: Record<string, string> = {
  tilt: 'Tilted Steeply!',
  sand: 'Stuck in Deep Sand!',
  slope: 'Too Steep to Climb!',
  rock: 'Blocked by Rock!',
  pit: 'Wheels Spinning!',
};

export const GameHud: React.FC<GameHudProps> = ({
  telemetry,
  highestStoryStage,
  upgrades,
  transmittedToEarth,
  roverStorage,
  muted,
  dustDensity,
  interactPrompt,
  waypointSiteId,
  toastMessage,
  onToggleMute,
  onChangeDustDensity,
  onOpenMap,
  onOpenStorage,
  onSaveGame,
  onOpenHelp,
  onOpenPause,
  onInteract,
  onToggleCamera,
  onToggleHeadlights,
  onSetSpeedMode,
  onCleanPanels,
  onWaitForMorning,
  onThrusterPressStart,
  onThrusterPressEnd,
}) => {
  const [controlsCollapsed, setControlsCollapsed] = useState(false);

  const clueText = getSimpleClueText(highestStoryStage, upgrades, transmittedToEarth);
  const waypointSite = waypointSiteId
    ? DISCOVERY_SITES.find((s) => s.id === waypointSiteId)
    : null;

  const waypointDist = waypointSite
    ? Math.hypot(waypointSite.x - telemetry.x, waypointSite.z - telemetry.z)
    : null;

  const storageUsed = getStorageCount(roverStorage);
  const storageFull = storageUsed >= MAX_ROVER_STORAGE;
  const lowBattery = telemetry.batteryPct <= 15;
  const dustyPanels = telemetry.panelDust > 0.38;

  const batteryColor = lowBattery
    ? 'text-rose-400'
    : telemetry.batteryPct <= 35
      ? 'text-amber-300'
      : 'text-emerald-300';

  const thrusterBadge =
    telemetry.thrusterStatus === 'active'
      ? { text: 'FIRING', color: 'text-sky-300', bar: 'bg-sky-400' }
      : telemetry.thrusterStatus === 'cooling'
        ? { text: 'Cooling', color: 'text-cyan-300', bar: 'bg-cyan-500' }
        : telemetry.thrusterStatus === 'low_battery'
          ? { text: 'Low Power', color: 'text-rose-400', bar: 'bg-rose-500' }
          : { text: 'Ready', color: 'text-emerald-300', bar: 'bg-sky-400' };

  const solarText = telemetry.solarCharging
    ? 'Charging'
    : dustyPanels
      ? 'Dusty'
      : telemetry.isDaylight
        ? 'Shaded'
        : 'Night';

  const interactKey = telemetry.gamepadConnected
    ? telemetry.gamepadType === 'dualsense'
      ? '[E / ✕]'
      : '[E / A]'
    : '[E]';
  const interactLabel =
    interactPrompt.action === 'collectible'
      ? `${interactKey} Pick Up ${interactPrompt.label ?? 'Item'}`
      : interactPrompt.action === 'station'
        ? `${interactKey} Open Research Station`
        : `${interactKey} Check ${interactPrompt.label ?? 'Spot'}`;

  return (
    <div className="fixed inset-0 z-20 pointer-events-none">
      {/* Clean First-Person Rover Viewfinder (no academic telemetry jargon) */}
      {telemetry.cameraMode === 'first' && (
        <div className="fixed inset-0 pointer-events-none" aria-hidden="true">
          <div className="absolute inset-6 border border-cyan-300/20 rounded-md" />
          <div className="fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-9 h-9">
            <div className="absolute left-1/2 top-0 w-px h-2.5 bg-cyan-300/65 -translate-x-1/2" />
            <div className="absolute left-1/2 bottom-0 w-px h-2.5 bg-cyan-300/65 -translate-x-1/2" />
            <div className="absolute top-1/2 left-0 h-px w-2.5 bg-cyan-300/65 -translate-y-1/2" />
            <div className="absolute top-1/2 right-0 h-px w-2.5 bg-cyan-300/65 -translate-y-1/2" />
          </div>
        </div>
      )}

      {/* Top Row: Compact Visual Status Strip (left) & Icon Utility Bar (right) */}
      <div className="fixed top-3 inset-x-3 flex items-start justify-between gap-2 pointer-events-none">
        {/* Compact Status Strip */}
        <div className="pointer-events-auto flex flex-col gap-1.5 max-w-[540px]">
          <div className="px-3 py-2 rounded-xl bg-[#0a0f18]/86 border border-slate-700/75 shadow-lg flex flex-wrap items-center gap-x-3.5 gap-y-1.5">
            {/* Day / Night Icon */}
            <div
              className="flex items-center gap-1.5 text-xs font-semibold"
              title={telemetry.isDaylight ? 'Daytime' : 'Night / Cave'}
            >
              {telemetry.isDaylight ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-indigo-300" aria-hidden="true" />
              )}
              <span className="text-slate-200">{telemetry.isDaylight ? 'Day' : 'Night'}</span>
            </div>

            {/* Battery Indicator (% + Wh + Low Alert) */}
            <div className={`flex items-center gap-1.5 text-xs font-mono-tabular ${batteryColor}`}>
              {lowBattery ? (
                <BatteryWarning className="w-4 h-4 text-rose-400 animate-pulse" aria-hidden="true" />
              ) : (
                <Battery className={`w-4 h-4 ${batteryColor}`} aria-hidden="true" />
              )}
              <span className="font-bold">{Math.round(telemetry.batteryPct)}%</span>
              <span className="text-slate-400 text-[11px]">
                ({Math.round(telemetry.batteryWh)} Wh)
              </span>
            </div>

            {/* Solar Charging Indicator */}
            <div className="flex items-center gap-1.5 text-xs">
              <Sparkles
                className={`w-3.5 h-3.5 ${
                  telemetry.solarCharging
                    ? 'text-emerald-400 animate-pulse'
                    : dustyPanels
                      ? 'text-amber-400'
                      : 'text-slate-500'
                }`}
                aria-hidden="true"
              />
              <span
                className={
                  telemetry.solarCharging
                    ? 'text-emerald-300 font-semibold'
                    : dustyPanels
                      ? 'text-amber-300 font-semibold'
                      : 'text-slate-400'
                }
              >
                {solarText}
              </span>
              {dustyPanels && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onCleanPanels();
                  }}
                  className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-[11px] font-semibold text-amber-300 border border-amber-400/40 cursor-pointer whitespace-nowrap"
                >
                  Wipe
                </button>
              )}
              {!telemetry.isDaylight && lowBattery && !telemetry.insideCave && (
                <button
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onWaitForMorning();
                  }}
                  className="px-1.5 py-0.5 rounded bg-amber-500/20 hover:bg-amber-500/35 text-[11px] font-semibold text-amber-200 border border-amber-400/40 cursor-pointer whitespace-nowrap"
                >
                  Morning
                </button>
              )}
            </div>

            {/* Storage Indicator (X / 20) */}
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onOpenStorage();
              }}
              title="Open Rover Storage [I]"
              className={`inline-flex items-center gap-1.5 text-xs font-mono-tabular cursor-pointer transition-colors ${
                storageFull ? 'text-rose-400 font-bold' : 'text-slate-200 hover:text-amber-300'
              }`}
            >
              <Package className="w-4 h-4 text-amber-400" aria-hidden="true" />
              <span>
                {storageUsed}/{MAX_ROVER_STORAGE}
              </span>
              {storageFull && <span className="text-[11px] text-rose-400">FULL</span>}
            </button>

            {/* Thruster Status + Fuel Bar */}
            <div className="flex items-center gap-1.5 text-xs">
              <Flame className={`w-4 h-4 ${thrusterBadge.color}`} aria-hidden="true" />
              <div className="w-12 h-2 rounded-full bg-slate-800 overflow-hidden border border-slate-700">
                <div
                  className={`h-full transition-all ${thrusterBadge.bar}`}
                  style={{ width: `${Math.round(telemetry.thrusterFuelPct)}%` }}
                />
              </div>
              <span className={`text-[11px] font-semibold ${thrusterBadge.color}`}>
                {thrusterBadge.text}
              </span>
            </div>

            {telemetry.gamepadConnected && (
              <div
                className="flex items-center gap-1 text-[11px] font-semibold text-sky-300"
                title={
                  telemetry.gamepadType === 'dualsense'
                    ? 'PS5 DualSense Controller Connected'
                    : 'Controller Connected'
                }
              >
                <Gamepad2 className="w-3.5 h-3.5" aria-hidden="true" />
                <span>{telemetry.gamepadType === 'dualsense' ? 'DualSense' : 'Pad'}</span>
              </div>
            )}
          </div>

          {/* Simple Clue Strip (plain English, no coordinates) */}
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenMap();
            }}
            className="px-3 py-1.5 rounded-lg bg-[#0a0f18]/80 hover:bg-[#0e1522] border border-slate-700/65 text-left text-xs text-slate-200 flex items-center gap-2 shadow cursor-pointer transition-colors"
          >
            <Compass className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
            <span className="leading-snug flex-1">{clueText}</span>
            {waypointDist !== null && (
              <span className="text-[11px] font-mono-tabular text-sky-300 font-semibold shrink-0">
                {Math.round(waypointDist)}m
              </span>
            )}
          </button>
        </div>

        {/* Top-Right Compact Action Icons */}
        <div className="pointer-events-auto flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onToggleMute();
            }}
            aria-label={muted ? 'Turn sound on' : 'Turn sound off'}
            className="p-2.5 rounded-lg bg-[#0a0f18]/86 hover:bg-slate-800 border border-slate-700/75 text-slate-200 cursor-pointer transition-colors"
          >
            {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenMap();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#0a0f18]/86 hover:bg-slate-800 border border-slate-700/75 text-xs font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
          >
            <MapIcon className="w-4 h-4 text-amber-400" aria-hidden="true" />
            Map
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenStorage();
            }}
            className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-lg bg-[#0a0f18]/86 hover:bg-slate-800 border border-slate-700/75 text-xs font-semibold text-slate-200 cursor-pointer whitespace-nowrap"
          >
            <Package className="w-4 h-4 text-sky-400" aria-hidden="true" />
            Bag ({storageUsed})
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onSaveGame();
            }}
            aria-label="Save game"
            title="Save Game"
            className="p-2.5 rounded-lg bg-[#0a0f18]/86 hover:bg-slate-800 border border-slate-700/75 text-slate-200 cursor-pointer transition-colors"
          >
            <Save className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenHelp();
            }}
            aria-label="Controls help"
            title="Controls [?]"
            className="p-2.5 rounded-lg bg-[#0a0f18]/86 hover:bg-slate-800 border border-slate-700/75 text-slate-200 cursor-pointer transition-colors"
          >
            <HelpCircle className="w-4 h-4" />
          </button>
          <button
            type="button"
            tabIndex={-1}
            onClick={(e) => {
              e.currentTarget.blur();
              onOpenPause();
            }}
            aria-label="Pause game"
            title="Pause [Esc]"
            className="p-2.5 rounded-lg bg-[#0a0f18]/86 hover:bg-slate-800 border border-slate-700/75 text-slate-200 cursor-pointer transition-colors"
          >
            <Pause className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Transient Event Toast */}
      {toastMessage && (
        <div className="fixed top-24 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg bg-[#0c1320]/95 border border-amber-400/70 text-xs font-medium text-slate-100 shadow-lg max-w-md text-center">
          {toastMessage}
        </div>
      )}

      {/* Simple Visual Stuck Warning Banner */}
      {telemetry.isStuck && (
        <div className="fixed bottom-44 left-1/2 -translate-x-1/2 px-4 py-2 rounded-lg bg-amber-950/92 border border-amber-400 text-amber-100 shadow-xl flex items-center gap-2 text-xs font-semibold animate-pulse">
          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" aria-hidden="true" />
          <span>
            {STUCK_LABELS[telemetry.stuckReason ?? 'pit'] ?? 'Rover Stuck!'}{' '}
            {telemetry.gamepadConnected
              ? telemetry.gamepadType === 'dualsense'
                ? 'Hold [Shift] or ○ / L1 to break free!'
                : 'Hold [Shift] or B / LB to break free!'
              : 'Hold [Shift] or Boost to break free!'}
          </span>
        </div>
      )}

      {/* Single Consistent [E] Interact Action Button */}
      {interactPrompt.action && (
        <div className="fixed bottom-28 left-1/2 -translate-x-1/2 pointer-events-auto">
          <button
            type="button"
            onClick={(e) => {
              e.currentTarget.blur();
              onInteract();
            }}
            className="px-5 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm shadow-xl transition-colors cursor-pointer whitespace-nowrap"
          >
            {interactLabel}
          </button>
        </div>
      )}

      {/* Hideable Touch/Mouse Bottom Controls Bar */}
      <div className="fixed bottom-3 left-1/2 -translate-x-1/2 pointer-events-auto flex flex-col items-center">
        <button
          type="button"
          tabIndex={-1}
          onClick={(e) => {
            e.currentTarget.blur();
            setControlsCollapsed((v) => !v);
          }}
          className="mb-1 inline-flex items-center gap-1 px-3 py-0.5 rounded-t-md bg-[#0a0f18]/88 border border-b-0 border-slate-700/75 text-[11px] font-medium text-slate-300 hover:text-white cursor-pointer"
        >
          {controlsCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          {controlsCollapsed ? 'Show Controls' : 'Hide Controls'}
        </button>

        {!controlsCollapsed && (
          <div className="px-3 py-2 rounded-xl bg-[#0a0f18]/90 border border-slate-700/80 shadow-2xl flex flex-wrap items-center justify-center gap-2">
            {/* Hold-to-Fire Emergency Thrusters Button (Mouse & Touch Compatible) */}
            <button
              type="button"
              tabIndex={-1}
              disabled={telemetry.thrusterStatus === 'low_battery'}
              onPointerDown={(e) => {
                e.preventDefault();
                onThrusterPressStart();
              }}
              onPointerUp={() => onThrusterPressEnd()}
              onPointerLeave={() => onThrusterPressEnd()}
              onPointerCancel={() => onThrusterPressEnd()}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-xs font-bold border transition-all select-none whitespace-nowrap ${
                telemetry.thrusterActive
                  ? 'bg-sky-500 border-sky-200 text-slate-950 scale-105 shadow-lg shadow-sky-500/40'
                  : telemetry.thrusterStatus === 'low_battery'
                    ? 'bg-slate-900 border-slate-800 text-slate-500 cursor-not-allowed'
                    : telemetry.thrusterStatus === 'cooling'
                      ? 'bg-sky-950/60 border-sky-500/50 text-sky-300 cursor-pointer'
                      : telemetry.isStuck
                        ? 'bg-sky-500/25 border-sky-400 text-sky-200 cursor-pointer animate-pulse'
                        : 'bg-slate-900 hover:bg-slate-800 border-slate-700 text-sky-300 cursor-pointer'
              }`}
            >
              <Flame className="w-4 h-4" aria-hidden="true" />
              <span>
                {telemetry.thrusterActive
                  ? 'THRUSTERS ON!'
                  : telemetry.thrusterStatus === 'cooling'
                    ? 'Cooling...'
                    : 'Hold [Shift] Thrusters'}
              </span>
            </button>

            {/* Speed Mode */}
            <div className="flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-800">
              {(['crawl', 'drive', 'boost'] as SpeedMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  tabIndex={-1}
                  onClick={(e) => {
                    e.currentTarget.blur();
                    onSetSpeedMode(mode);
                  }}
                  className={`px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    telemetry.speedMode === mode
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  {SPEED_LABELS[mode]}
                </button>
              ))}
            </div>

            {/* Lights */}
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleHeadlights();
              }}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                telemetry.headlightsOn
                  ? 'bg-sky-500/25 border-sky-400/70 text-sky-200'
                  : 'bg-slate-900 border-slate-800 text-slate-300 hover:bg-slate-800'
              }`}
            >
              <Lightbulb className="w-4 h-4" aria-hidden="true" />
              Lights [F]
            </button>

            {/* Camera View */}
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                onToggleCamera();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold bg-slate-900 border border-slate-800 text-slate-200 hover:bg-slate-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Eye className="w-4 h-4 text-cyan-400" aria-hidden="true" />
              {telemetry.cameraMode === 'first' ? '1st View [V]' : '3rd View [V]'}
            </button>

            {/* Dust Density */}
            <button
              type="button"
              tabIndex={-1}
              onClick={(e) => {
                e.currentTarget.blur();
                const next: DustDensity =
                  dustDensity === 'normal' ? 'low' : dustDensity === 'low' ? 'off' : 'normal';
                onChangeDustDensity(next);
              }}
              title="Change airborne & wheel dust density"
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
                dustDensity === 'off'
                  ? 'bg-slate-900 border-slate-800 text-slate-400 hover:bg-slate-800'
                  : dustDensity === 'low'
                    ? 'bg-amber-500/15 border-amber-400/50 text-amber-200 hover:bg-amber-500/25'
                    : 'bg-slate-900 border-slate-800 text-slate-200 hover:bg-slate-800'
              }`}
            >
              <Wind className="w-4 h-4 text-amber-300" aria-hidden="true" />
              Dust: {dustDensity === 'normal' ? 'Full' : dustDensity === 'low' ? 'Low' : 'Off'}
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
