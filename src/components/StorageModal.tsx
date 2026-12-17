import React from 'react';
import { Check, Compass, Package, Trash2, X } from 'lucide-react';
import { getStorageCount } from '../game/simulation';
import { StorageItem } from '../game/types';
import { MAX_ROVER_STORAGE } from '../game/worldData';
import { CATEGORY_LABELS, SpecimenThumbnail } from './SpecimenThumbnail';

interface StorageModalProps {
  roverStorage: StorageItem[];
  stationVault: StorageItem[];
  highestStoryStage: number;
  onRemoveItem: (id: string) => void;
  onClose: () => void;
}

const CLUE_STEPS = [
  { stage: 1, label: 'Ancient River Water' },
  { stage: 2, label: 'Lakebed Life Clues' },
  { stage: 3, label: 'Tiny Rock Fossils' },
  { stage: 4, label: 'Methane Gas Leak' },
  { stage: 5, label: 'Hidden Ice Cave' },
  { stage: 6, label: 'Glowing Biofilm Wall' },
  { stage: 7, label: 'Living Alien Microbe!' },
];

export const StorageModal: React.FC<StorageModalProps> = ({
  roverStorage,
  stationVault,
  highestStoryStage,
  onRemoveItem,
  onClose,
}) => {
  const usedSlots = getStorageCount(roverStorage);
  const stationTotal = getStorageCount(stationVault);
  const isFull = usedSlots >= MAX_ROVER_STORAGE;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="storage-modal-title"
    >
      <div className="w-full max-w-3xl bg-[#0c111b] border border-slate-700/90 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#101624]">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
              <Package className="w-5 h-5 text-amber-400" aria-hidden="true" />
            </div>
            <div>
              <h2 id="storage-modal-title" className="font-display text-lg font-bold text-slate-100">
                Rover Storage Bag
              </h2>
              <div className="text-xs font-mono-tabular text-slate-300">
                <span className={isFull ? 'text-rose-400 font-semibold' : 'text-amber-300 font-semibold'}>
                  {usedSlots} / {MAX_ROVER_STORAGE} items
                </span>
                <span className="mx-2 text-slate-600">·</span>
                <span>Station Vault: {stationTotal} saved</span>
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close storage bag"
            className="p-2 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Capacity Bar */}
        <div className="px-5 py-3 bg-[#0e1420] border-b border-slate-800 space-y-1.5">
          <div className="h-2.5 w-full rounded-full bg-slate-900 overflow-hidden border border-slate-800">
            <div
              className={`h-full transition-all ${isFull ? 'bg-rose-500' : 'bg-amber-400'}`}
              style={{ width: `${Math.min(100, (usedSlots / MAX_ROVER_STORAGE) * 100)}%` }}
            />
          </div>
          <div className="flex items-center justify-between text-xs text-slate-300">
            <span>
              {isFull
                ? 'Storage is full! Drop an item or visit the Research Station to drop everything off.'
                : 'Drive up to glowing rocks & crystals and press [E] to pick them up!'}
            </span>
          </div>
        </div>

        <div className="p-5 overflow-y-auto mars-scroll space-y-6 flex-1">
          {/* Collected Items Grid */}
          {roverStorage.length === 0 ? (
            <div className="p-8 text-center rounded-xl border border-slate-800 bg-[#101624] space-y-2">
              <div className="text-sm font-semibold text-slate-200">Your Rover Storage is empty!</div>
              <div className="text-xs text-slate-400">
                Look for glowing rocks, crystals, and meteorites on the ground and press [E] to grab them.
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {roverStorage.map((item) => (
                <div
                  key={item.id}
                  className="p-3 rounded-xl border border-slate-800 bg-[#111827] flex items-center gap-3"
                >
                  <SpecimenThumbnail category={item.category} size={56} />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-100 truncate">
                        {item.name}
                      </span>
                      <span className="text-xs font-mono-tabular font-bold text-amber-300 shrink-0">
                        ×{item.count}
                      </span>
                    </div>
                    <div className="text-xs text-slate-400 mt-0.5">
                      {CATEGORY_LABELS[item.category]} · +{item.points} pts each
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => onRemoveItem(item.id)}
                    title="Drop 1 item to make space"
                    aria-label={`Drop one ${item.name}`}
                    className="p-2 rounded-lg bg-slate-800 hover:bg-rose-500/20 hover:text-rose-300 text-slate-300 border border-slate-700 transition-colors cursor-pointer shrink-0"
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Visual 7-Step Alien Life Clue Trail (kid-friendly, zero jargon) */}
          <div className="pt-2 border-t border-slate-800">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-teal-300 mb-3">
              <Compass className="w-4 h-4" aria-hidden="true" />
              Search for Life Trail ({highestStoryStage}/7 Clues Found)
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {CLUE_STEPS.map((step) => {
                const found = step.stage <= highestStoryStage;
                const next = step.stage === highestStoryStage + 1;
                return (
                  <div
                    key={step.stage}
                    className={`px-3 py-2.5 rounded-lg border text-xs flex items-center gap-2 ${
                      found
                        ? 'bg-teal-950/50 border-teal-600/70 text-teal-200'
                        : next
                          ? 'bg-amber-500/15 border-amber-400/70 text-amber-200'
                          : 'bg-[#0e1420] border-slate-800 text-slate-500'
                    }`}
                  >
                    <span
                      className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-bold shrink-0 ${
                        found
                          ? 'bg-teal-400 text-slate-950'
                          : next
                            ? 'bg-amber-400 text-slate-950'
                            : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {found ? <Check className="w-3.5 h-3.5" /> : step.stage}
                    </span>
                    <span className="truncate font-medium">
                      {found || next ? step.label : 'Mystery Clue'}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
