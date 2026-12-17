import React, { useState } from 'react';
import { BatteryCharging, Cpu, PackageCheck, Radio, Sparkles, X } from 'lucide-react';
import { getStorageCount } from '../game/simulation';
import { StorageItem, UpgradeId } from '../game/types';
import { ROVER_UPGRADES } from '../game/worldData';
import { SpecimenThumbnail } from './SpecimenThumbnail';

interface StationTerminalModalProps {
  batteryPct: number;
  panelDust: number;
  researchPoints: number;
  upgrades: UpgradeId[];
  roverStorage: StorageItem[];
  stationVault: StorageItem[];
  highestStoryStage: number;
  transmittedToEarth: boolean;
  onRechargeAndClean: () => void;
  onTransferStorage: () => void;
  onBuyUpgrade: (upgradeId: UpgradeId) => void;
  onTransmitToEarth: () => void;
  onClose: () => void;
}

export const StationTerminalModal: React.FC<StationTerminalModalProps> = ({
  batteryPct,
  panelDust,
  researchPoints,
  upgrades,
  roverStorage,
  stationVault,
  highestStoryStage,
  transmittedToEarth,
  onRechargeAndClean,
  onTransferStorage,
  onBuyUpgrade,
  onTransmitToEarth,
  onClose,
}) => {
  const [tab, setTab] = useState<'bay' | 'upgrades' | 'signal'>('bay');
  const roverBagCount = getStorageCount(roverStorage);
  const vaultCount = getStorageCount(stationVault);
  const bagPointsValue = roverStorage.reduce((acc, s) => acc + s.count * s.points, 0);
  const canTransmit = highestStoryStage >= 7 && upgrades.includes('deep_comms') && !transmittedToEarth;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="station-modal-title"
    >
      <div className="w-full max-w-3xl bg-[#0c111b] border border-slate-700/90 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#101624]">
          <div>
            <h2 id="station-modal-title" className="font-display text-lg font-bold text-slate-100">
              Mars Research Station
            </h2>
            <div className="text-xs font-mono-tabular text-amber-300">
              Upgrade Points: {researchPoints} pts
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Research Station"
            className="p-2 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* 3 Simple Tabs */}
        <div className="flex flex-wrap items-center gap-2 px-5 py-2.5 border-b border-slate-800 bg-[#0e1420]">
          <button
            type="button"
            onClick={() => setTab('bay')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'bay' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <BatteryCharging className="w-4 h-4" aria-hidden="true" />
            Charge & Drop Off
          </button>
          <button
            type="button"
            onClick={() => setTab('upgrades')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'upgrades' ? 'bg-amber-500 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Cpu className="w-4 h-4" aria-hidden="true" />
            Rover Upgrades ({upgrades.length}/{ROVER_UPGRADES.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('signal')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'signal' ? 'bg-teal-400 text-slate-950' : 'text-slate-300 hover:bg-slate-800'
            }`}
          >
            <Radio className="w-4 h-4" aria-hidden="true" />
            Earth Signal
          </button>
        </div>

        <div className="p-5 overflow-y-auto mars-scroll flex-1 space-y-4">
          {tab === 'bay' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {/* Charge & Clean Card */}
              <div className="p-4 rounded-xl border border-slate-800 bg-[#111827] flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
                    <Sparkles className="w-4 h-4 text-emerald-400" aria-hidden="true" />
                    Battery & Solar Wash
                  </div>
                  <div className="text-xs text-slate-300">
                    Battery: <span className="font-mono-tabular text-emerald-300 font-bold">{Math.round(batteryPct)}%</span>
                    {' · '}
                    Dust: <span className="font-mono-tabular text-amber-300 font-bold">{Math.round(panelDust * 100)}%</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Fill your rover battery all the way up and blow all Martian dust off the solar wings!
                  </p>
                </div>
                <button
                  type="button"
                  onClick={onRechargeAndClean}
                  className="w-full py-2.5 bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs rounded-lg transition-colors cursor-pointer"
                >
                  Charge 100% & Clean Panels
                </button>
              </div>

              {/* Drop Off Storage Items Card */}
              <div className="p-4 rounded-xl border border-slate-800 bg-[#111827] flex flex-col justify-between gap-4">
                <div className="space-y-2">
                  <div className="flex items-center gap-2 text-sm font-bold text-slate-100">
                    <PackageCheck className="w-4 h-4 text-amber-400" aria-hidden="true" />
                    Station Storage Drop-Off
                  </div>
                  <div className="text-xs text-slate-300">
                    In Rover Bag: <span className="font-mono-tabular text-amber-300 font-bold">{roverBagCount}</span>
                    {' · '}
                    Saved at Station: <span className="font-mono-tabular text-sky-300 font-bold">{vaultCount}</span>
                  </div>
                  <p className="text-xs text-slate-400">
                    Move all items out of your rover bag to earn upgrade points and make room for new finds!
                  </p>
                </div>
                <button
                  type="button"
                  disabled={roverBagCount === 0}
                  onClick={onTransferStorage}
                  className={`w-full py-2.5 font-bold text-xs rounded-lg transition-colors ${
                    roverBagCount > 0
                      ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                      : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                  }`}
                >
                  {roverBagCount > 0
                    ? `Drop Off ${roverBagCount} Items (+${bagPointsValue} pts)`
                    : 'Rover Bag Empty'}
                </button>
              </div>

              {stationVault.length > 0 && (
                <div className="md:col-span-2 pt-2">
                  <div className="text-xs font-semibold uppercase tracking-wider text-slate-400 mb-2">
                    Station Collection ({vaultCount} items)
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {stationVault.map((v) => (
                      <div
                        key={v.id}
                        className="flex items-center gap-2 px-2.5 py-1.5 rounded-lg bg-[#111827] border border-slate-800 text-xs text-slate-200"
                      >
                        <SpecimenThumbnail category={v.category} size={32} />
                        <span className="font-medium">{v.name}</span>
                        <span className="font-mono-tabular text-amber-300 font-bold">×{v.count}</span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === 'upgrades' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {ROVER_UPGRADES.map((u) => {
                const owned = upgrades.includes(u.id);
                const affordable = researchPoints >= u.cost;
                return (
                  <div
                    key={u.id}
                    className={`p-4 rounded-xl border flex flex-col justify-between gap-3 ${
                      owned ? 'bg-teal-950/30 border-teal-700/70' : 'bg-[#111827] border-slate-800'
                    }`}
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-bold text-slate-100">{u.name}</h3>
                        <span className="text-xs font-mono-tabular font-bold text-amber-300 shrink-0">
                          {owned ? 'Installed' : `${u.cost} pts`}
                        </span>
                      </div>
                      <div className="text-xs font-semibold text-sky-400 mt-0.5">{u.effectLabel}</div>
                      <p className="text-xs text-slate-300 mt-1.5 leading-relaxed">{u.summary}</p>
                    </div>
                    {!owned && (
                      <button
                        type="button"
                        disabled={!affordable}
                        onClick={() => onBuyUpgrade(u.id)}
                        className={`px-4 py-2 text-xs font-bold rounded-lg transition-colors ${
                          affordable
                            ? 'bg-amber-500 hover:bg-amber-400 text-slate-950 cursor-pointer'
                            : 'bg-slate-800 text-slate-500 cursor-not-allowed'
                        }`}
                      >
                        {affordable ? `Get Upgrade (${u.cost} pts)` : `Need ${u.cost - researchPoints} more pts`}
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          {tab === 'signal' && (
            <div className="p-6 rounded-xl border border-teal-700/70 bg-teal-950/25 text-center space-y-4">
              <Radio className="w-10 h-10 text-teal-400 mx-auto" aria-hidden="true" />
              <div className="space-y-1.5">
                <h3 className="text-lg font-bold text-slate-100">Send Alien Life Signal to Earth</h3>
                <p className="text-xs text-slate-300 max-w-md mx-auto leading-relaxed">
                  {transmittedToEarth
                    ? 'Signal sent! Everyone on Earth knows you discovered living microbes on Mars!'
                    : highestStoryStage < 7
                      ? `Find all 7 clues first (${highestStoryStage}/7 found). Follow the trail all the way into the deep cave!`
                      : !upgrades.includes('deep_comms')
                        ? 'You found living microbes! Install the Earth Signal Dish in Rover Upgrades to beam the news home!'
                        : 'Everything is ready! Press the button below to tell Earth you found living alien life!'}
                </p>
              </div>
              {canTransmit && (
                <button
                  type="button"
                  onClick={onTransmitToEarth}
                  className="px-6 py-3 bg-teal-400 hover:bg-teal-300 text-slate-950 font-bold text-sm rounded-lg transition-colors cursor-pointer"
                >
                  Send Signal to Earth!
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
