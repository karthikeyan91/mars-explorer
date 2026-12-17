import React from 'react';
import { CheckCircle2, Gamepad2, Wind, X } from 'lucide-react';
import { DustDensity } from '../game/types';
import { MicroscopeCanvas } from './MicroscopeCanvas';

interface PauseModalProps {
  discoveredCount: number;
  storageCount: number;
  dustDensity: DustDensity;
  onChangeDustDensity: (density: DustDensity) => void;
  onResume: () => void;
  onSave: () => void;
  onShowControls: () => void;
  onQuitToTitle: () => void;
}

export const PauseModal: React.FC<PauseModalProps> = ({
  discoveredCount,
  storageCount,
  dustDensity,
  onChangeDustDensity,
  onResume,
  onSave,
  onShowControls,
  onQuitToTitle,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pause-title"
    >
      <div className="w-full max-w-md bg-[#0c111b] border border-slate-700 rounded-xl shadow-2xl p-6 space-y-5">
        <div>
          <div className="text-xs font-semibold uppercase tracking-wider text-amber-400">
            Paused
          </div>
          <h2 id="pause-title" className="font-display text-2xl font-bold text-slate-100 mt-1">
            Rover Taking a Break
          </h2>
        </div>

        <div className="grid grid-cols-2 gap-3 text-center">
          <div className="p-3 rounded-lg bg-[#121927] border border-slate-800">
            <div className="text-xs text-slate-400">Places Found</div>
            <div className="text-xl font-mono-tabular font-bold text-slate-100">{discoveredCount}</div>
          </div>
          <div className="p-3 rounded-lg bg-[#121927] border border-slate-800">
            <div className="text-xs text-slate-400">Items Collected</div>
            <div className="text-xl font-mono-tabular font-bold text-amber-300">{storageCount}</div>
          </div>
        </div>

        <div className="p-3 rounded-lg bg-[#121927] border border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-slate-200">
            <Wind className="w-4 h-4 text-amber-400" aria-hidden="true" />
            <span>Dust Density</span>
          </div>
          <div className="flex items-center bg-slate-900 rounded-lg p-0.5 border border-slate-800">
            {(
              [
                ['off', 'Off'],
                ['low', 'Low'],
                ['normal', 'Full'],
              ] as Array<[DustDensity, string]>
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => onChangeDustDensity(val)}
                className={`px-3 py-1 text-xs font-semibold rounded-md transition-colors cursor-pointer ${
                  dustDensity === val
                    ? 'bg-amber-500 text-slate-950'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2.5">
          <button
            type="button"
            onClick={onResume}
            className="w-full py-3 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-sm rounded-lg transition-colors cursor-pointer"
          >
            Keep Playing
          </button>
          <button
            type="button"
            onClick={onSave}
            className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm rounded-lg transition-colors cursor-pointer"
          >
            Save Game
          </button>
          <button
            type="button"
            onClick={onShowControls}
            className="w-full py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-100 font-semibold text-sm rounded-lg transition-colors cursor-pointer"
          >
            How to Play & Controls
          </button>
          <button
            type="button"
            onClick={onQuitToTitle}
            className="w-full py-2.5 bg-transparent hover:bg-slate-900 border border-slate-700 text-slate-300 font-medium text-sm rounded-lg transition-colors cursor-pointer"
          >
            Title Screen
          </button>
        </div>
      </div>
    </div>
  );
};

interface ControlsModalProps {
  onClose: () => void;
}

export const ControlsModal: React.FC<ControlsModalProps> = ({ onClose }) => {
  const rows = [
    ['W / S  or  Up / Down', 'Drive Forward / Back'],
    ['A / D  or  Left / Right', 'Steer Left / Right'],
    ['Space', 'Brake / Stop'],
    ['Hold Shift', 'Fire Emergency Thrusters (escape sand, rocks, or pits!)'],
    ['E', 'Pick up glowing items, check clue spots, or open Station'],
    ['I  or  Tab', 'Open Rover Storage Bag (holds 20 items)'],
    ['M', 'Open Mars Map'],
    ['V', 'Switch 1st-Person / 3rd-Person Camera'],
    ['F', 'Turn Headlights On / Off'],
    ['Mouse Drag / Wheel', 'Look around & zoom camera'],
    ['Esc', 'Pause Game'],
  ];

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75"
      role="dialog"
      aria-modal="true"
      aria-labelledby="controls-title"
    >
      <div className="w-full max-w-lg bg-[#0c111b] border border-slate-700 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#101624]">
          <h2 id="controls-title" className="font-display text-lg font-bold text-slate-100">
            How to Play
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close controls guide"
            className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-2.5 max-h-[75vh] overflow-y-auto mars-scroll">
          {rows.map(([k, desc]) => (
            <div
              key={k}
              className="flex items-center justify-between gap-4 py-1.5 border-b border-slate-800/70 text-xs"
            >
              <span className="font-mono-tabular text-amber-300 font-bold shrink-0">{k}</span>
              <span className="text-slate-200 text-right">{desc}</span>
            </div>
          ))}

          <div className="pt-3 border-t border-slate-800 space-y-2">
            <div className="flex items-center gap-2 text-xs font-bold text-sky-300">
              <Gamepad2 className="w-4 h-4 shrink-0" aria-hidden="true" />
              <span>PS5 DualSense Controller Controls</span>
            </div>
            <div className="grid grid-cols-2 gap-x-4 gap-y-1.5 text-[11px]">
              {[
                ['Left Stick / R2 & L2', 'Drive & Steer'],
                ['Right Stick', 'Move Camera'],
                ['Hold ○ or L1', 'Blue Thrusters'],
                ['✕ (Cross)', 'Pick Up / Check / Start'],
                ['Touchpad / ◀', 'Rover Storage Bag'],
                ['Create / ▶', 'Mars Map'],
                ['△ (Triangle)', '1st / 3rd Camera'],
                ['□ (Square)', 'Headlights'],
                ['R1', 'Brake / Stop'],
                ['D-Pad ▲ / ▼', 'Slow / Fast / Turbo'],
                ['L3 / R3', 'Wipe Dust / Reset View'],
                ['Options', 'Pause Game'],
              ].map(([btn, action]) => (
                <div key={btn} className="flex items-center justify-between gap-2 text-slate-300">
                  <span className="font-mono-tabular text-sky-300 font-semibold">{btn}</span>
                  <span className="text-slate-400 text-right">{action}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

interface VictoryModalProps {
  discoveredCount: number;
  storageCount: number;
  onContinueExploring: () => void;
  onNewExpedition: () => void;
}

export const VictoryModal: React.FC<VictoryModalProps> = ({
  discoveredCount,
  storageCount,
  onContinueExploring,
  onNewExpedition,
}) => {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80"
      role="dialog"
      aria-modal="true"
      aria-labelledby="victory-title"
    >
      <div className="w-full max-w-lg bg-[#0c111b] border border-teal-400/75 rounded-xl shadow-2xl p-6 space-y-5 text-center">
        <div className="flex flex-col items-center gap-2">
          <CheckCircle2 className="w-10 h-10 text-teal-400" aria-hidden="true" />
          <h2 id="victory-title" className="font-display text-2xl font-bold text-slate-100">
            You Found Living Alien Life on Mars!
          </h2>
        </div>

        <MicroscopeCanvas pattern="living_microbe" size={185} />

        <p className="text-sm text-slate-200 leading-relaxed">
          Your rover discovered real swimming microbes deep inside the Mars cave and beamed the big news back to Earth!
        </p>

        <div className="grid grid-cols-2 gap-3 text-center">
          <div className="p-3 rounded-lg bg-[#121a28] border border-slate-800">
            <div className="text-xs text-slate-400">Spots Found</div>
            <div className="text-xl font-mono-tabular font-bold text-teal-300">{discoveredCount}/14</div>
          </div>
          <div className="p-3 rounded-lg bg-[#121a28] border border-slate-800">
            <div className="text-xs text-slate-400">Items Saved</div>
            <div className="text-xl font-mono-tabular font-bold text-slate-100">{storageCount}</div>
          </div>
        </div>

        <div className="flex flex-wrap justify-center gap-3 pt-1">
          <button
            type="button"
            onClick={onNewExpedition}
            data-start="true"
            className="px-5 py-2.5 bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-semibold rounded-lg transition-colors cursor-pointer"
          >
            Play Again
          </button>
          <button
            type="button"
            onClick={onContinueExploring}
            className="px-5 py-2.5 bg-teal-400 hover:bg-teal-300 text-slate-950 font-bold text-xs rounded-lg transition-colors cursor-pointer"
          >
            Keep Exploring Mars
          </button>
        </div>
      </div>
    </div>
  );
};
