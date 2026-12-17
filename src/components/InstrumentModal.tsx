import React from 'react';
import { Sparkles, X } from 'lucide-react';
import { InstrumentResult } from '../game/types';
import { MicroscopeCanvas } from './MicroscopeCanvas';
import { SpecimenThumbnail } from './SpecimenThumbnail';

interface InstrumentModalProps {
  result: InstrumentResult;
  onClose: () => void;
}

export const InstrumentModal: React.FC<InstrumentModalProps> = ({ result, onClose }) => {
  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/65"
      role="dialog"
      aria-modal="true"
      aria-labelledby="inst-modal-title"
    >
      <div className="w-full max-w-lg bg-[#0c111b] border border-slate-700/90 rounded-xl shadow-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#101624]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-amber-400" aria-hidden="true" />
            <h2 id="inst-modal-title" className="font-display text-lg font-bold text-slate-100">
              {result.siteName}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close discovery card"
            className="p-1.5 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4">
          {result.microscopePattern && (
            <div className="py-1 flex flex-col items-center">
              <MicroscopeCanvas pattern={result.microscopePattern} size={210} />
              <div className="mt-2 text-xs font-medium text-teal-300">
                Close-Up Microscope View
              </div>
            </div>
          )}

          <p className="text-sm text-slate-200 leading-relaxed">{result.summary}</p>

          {result.itemRewarded && (
            <div className="p-3 rounded-xl bg-[#111827] border border-slate-800 flex items-center gap-3">
              <SpecimenThumbnail category={result.itemRewarded.category} size={50} />
              <div className="text-xs">
                <div className="font-bold text-slate-100">{result.itemRewarded.name}</div>
                <div className={result.itemRewarded.added ? 'text-emerald-300' : 'text-rose-300'}>
                  {result.itemRewarded.added
                    ? 'Added to your Rover Storage Bag!'
                    : 'Rover Bag is full (20/20)! Drop an item or visit the Station.'}
                </div>
              </div>
            </div>
          )}

          {result.bioCue && (
            <div className="px-3.5 py-2.5 rounded-lg bg-teal-950/60 border border-teal-700/60 text-xs font-semibold text-teal-200">
              Amazing Clue! You are getting closer to finding living life on Mars!
            </div>
          )}

          <div className="flex justify-end pt-1">
            <button
              type="button"
              onClick={onClose}
              className="px-6 py-2.5 bg-amber-500 hover:bg-amber-400 text-slate-950 font-bold text-xs rounded-lg transition-colors cursor-pointer"
            >
              Awesome!
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
