import React from 'react';
import { Compass, Navigation, X } from 'lucide-react';
import { CAVE_MOUTH_POS, STATION_CENTER } from '../game/terrainMath';
import { DiscoverySite } from '../game/types';
import { DISCOVERY_SITES } from '../game/worldData';

interface MapModalProps {
  roverX: number;
  roverZ: number;
  roverHeadingRad: number;
  discoveredSiteIds: string[];
  highestStoryStage: number;
  waypointSiteId: string | null;
  onSelectWaypoint: (siteId: string | null) => void;
  onClose: () => void;
}

function toMapCoord(v: number): number {
  return ((v + 185) / 370) * 400;
}

export const MapModal: React.FC<MapModalProps> = ({
  roverX,
  roverZ,
  roverHeadingRad,
  discoveredSiteIds,
  highestStoryStage,
  waypointSiteId,
  onSelectWaypoint,
  onClose,
}) => {
  const discoveredSet = new Set(discoveredSiteIds);

  const visibleSites: DiscoverySite[] = DISCOVERY_SITES.filter((site) => {
    if (discoveredSet.has(site.id)) return true;
    if (site.storyStage === 0) return true;
    return site.storyStage <= highestStoryStage + 1;
  });

  const rx = toMapCoord(roverX);
  const rz = toMapCoord(roverZ);
  const deg = (-roverHeadingRad * 180) / Math.PI;

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center p-4 bg-black/70"
      role="dialog"
      aria-modal="true"
      aria-labelledby="map-modal-title"
    >
      <div className="w-full max-w-4xl bg-[#0c111b] border border-slate-700/90 rounded-xl shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-800 bg-[#101624]">
          <div className="flex items-center gap-2.5">
            <Compass className="w-5 h-5 text-amber-400" aria-hidden="true" />
            <div>
              <h2 id="map-modal-title" className="font-display text-lg font-bold text-slate-100">
                Mars Map
              </h2>
              <div className="text-xs text-slate-400">
                Tap any spot to point your compass there!
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close Mars Map"
            className="p-2 text-slate-400 hover:text-slate-100 rounded-lg hover:bg-slate-800 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[1.25fr_1fr] overflow-hidden flex-1">
          <div className="p-4 flex items-center justify-center bg-[#090d14] border-b md:border-b-0 md:border-r border-slate-800">
            <svg viewBox="0 0 400 400" className="w-full max-w-[390px] aspect-square rounded-lg border border-slate-800 bg-[#1c110d]">
              <circle cx={200} cy={200} r={180} fill="none" stroke="rgba(194,89,52,0.32)" strokeWidth="6" />

              {/* Ancient Riverbed */}
              <path
                d={`M ${toMapCoord(-115)} ${toMapCoord(48)} L ${toMapCoord(-46)} ${toMapCoord(22)} L ${toMapCoord(-32)} ${toMapCoord(-30)} L ${toMapCoord(-58)} ${toMapCoord(-85)}`}
                fill="none"
                stroke="rgba(210,164,124,0.36)"
                strokeWidth="12"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx={toMapCoord(-58)} cy={toMapCoord(-86)} r={24} fill="rgba(210,164,124,0.2)" />

              {/* Endurance Crater */}
              <circle
                cx={toMapCoord(78)}
                cy={toMapCoord(45)}
                r={36}
                fill="rgba(82,49,39,0.45)"
                stroke="rgba(217,119,6,0.35)"
                strokeWidth="2"
              />

              {/* Kasei Gorge */}
              <line
                x1={toMapCoord(52)}
                y1={toMapCoord(-45)}
                x2={toMapCoord(118)}
                y2={toMapCoord(-108)}
                stroke="rgba(136,56,33,0.5)"
                strokeWidth="18"
                strokeLinecap="round"
              />

              {/* Cave Corridor */}
              {highestStoryStage >= 4 && (
                <line
                  x1={toMapCoord(CAVE_MOUTH_POS.x)}
                  y1={toMapCoord(CAVE_MOUTH_POS.z)}
                  x2={toMapCoord(-132)}
                  y2={toMapCoord(-121)}
                  stroke="rgba(45,212,191,0.45)"
                  strokeWidth="10"
                  strokeDasharray="4 3"
                  strokeLinecap="round"
                />
              )}

              {/* Research Station */}
              <g transform={`translate(${toMapCoord(STATION_CENTER.x)}, ${toMapCoord(STATION_CENTER.z)})`}>
                <rect x="-8" y="-8" width="16" height="16" rx="3" fill="#0284c7" stroke="#e0f2fe" strokeWidth="1.5" />
                <text x="12" y="4" fill="#bae6fd" fontSize="10" fontWeight="bold">
                  STATION
                </text>
              </g>

              {/* Spots */}
              {visibleSites.map((site) => {
                const sx = toMapCoord(site.x);
                const sz = toMapCoord(site.z);
                const done = discoveredSet.has(site.id);
                const isWaypoint = waypointSiteId === site.id;
                const fill =
                  site.category === 'living_organism'
                    ? '#2dd4bf'
                    : site.storyStage > 0
                      ? '#f59e0b'
                      : '#94a3b8';

                return (
                  <g
                    key={site.id}
                    transform={`translate(${sx}, ${sz})`}
                    onClick={() => onSelectWaypoint(isWaypoint ? null : site.id)}
                    className="cursor-pointer"
                  >
                    {isWaypoint && (
                      <circle r="11" fill="none" stroke="#38bdf8" strokeWidth="2" strokeDasharray="3 2" />
                    )}
                    <circle
                      r={site.storyStage > 0 ? 6 : 4.5}
                      fill={done ? '#1e293b' : fill}
                      stroke={fill}
                      strokeWidth="2"
                    />
                  </g>
                );
              })}

              {/* Rover Arrow */}
              <g transform={`translate(${rx}, ${rz}) rotate(${deg})`}>
                <polygon points="0,-10 7,8 0,4 -7,8" fill="#fef08a" stroke="#0f172a" strokeWidth="1.5" />
              </g>
            </svg>
          </div>

          <div className="p-4 overflow-y-auto mars-scroll space-y-2.5">
            <div className="flex items-center justify-between text-xs font-semibold text-slate-400 pb-1 border-b border-slate-800">
              <span>PLACES TO VISIT ({visibleSites.length})</span>
              {waypointSiteId && (
                <button
                  type="button"
                  onClick={() => onSelectWaypoint(null)}
                  className="text-sky-400 hover:text-sky-300 cursor-pointer"
                >
                  Clear Pin
                </button>
              )}
            </div>

            {visibleSites.map((site) => {
              const done = discoveredSet.has(site.id);
              const dist = Math.hypot(site.x - roverX, site.z - roverZ);
              const isWp = waypointSiteId === site.id;

              return (
                <button
                  key={site.id}
                  type="button"
                  onClick={() => onSelectWaypoint(isWp ? null : site.id)}
                  className={`w-full text-left p-3 rounded-xl border transition-colors cursor-pointer ${
                    isWp
                      ? 'bg-sky-950/50 border-sky-500/70'
                      : 'bg-[#121826] border-slate-800 hover:border-slate-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-slate-100 truncate">
                      {site.storyStage > 0 ? `Clue ${site.storyStage}: ` : ''}
                      {site.name}
                    </span>
                    <span className="text-xs font-mono-tabular text-slate-400 shrink-0">
                      {dist.toFixed(0)}m
                    </span>
                  </div>
                  <div className="flex items-center justify-between mt-1 text-xs text-slate-400">
                    <span>
                      {done ? 'Visited!' : 'New Spot'}
                    </span>
                    {isWp && (
                      <span className="inline-flex items-center gap-1 text-sky-300 font-semibold">
                        <Navigation className="w-3 h-3" aria-hidden="true" />
                        Target
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
