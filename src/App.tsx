import { useCallback, useEffect, useRef, useState } from 'react';
import { MarsSoundEngine } from './audio/soundEngine';
import { GameHud } from './components/GameHud';
import { InstrumentModal } from './components/InstrumentModal';
import { MapModal } from './components/MapModal';
import { ControlsModal, PauseModal, VictoryModal } from './components/PauseAndVictoryModals';
import { StationTerminalModal } from './components/StationTerminalModal';
import { StorageModal } from './components/StorageModal';
import { TitleOverlay } from './components/TitleOverlay';
import {
  addStorageItem,
  deserializeSaveState,
  getStorageCount,
  removeOneStorageItem,
  SAVE_STORAGE_KEY,
  serializeSaveState,
  transferStorageToStation,
} from './game/simulation';
import {
  DustDensity,
  GamePhase,
  InstrumentId,
  InstrumentResult,
  PersistedSaveState,
  RoverTelemetry,
  SpeedMode,
  StorageItem,
  UpgradeId,
} from './game/types';
import { DISCOVERY_SITES, MAX_ROVER_STORAGE, ROVER_UPGRADES, WORLD_COLLECTIBLES } from './game/worldData';
import { EngineCallbacks, MarsEngine } from './three/MarsEngine';

type ActiveModal =
  | null
  | 'map'
  | 'storage'
  | 'station'
  | 'help'
  | 'instrument';

const INITIAL_TELEMETRY: RoverTelemetry = {
  x: 0,
  y: 1.35,
  z: 18,
  headingRad: 0,
  speedMs: 0,
  slopeDeg: 0,
  biome: 'Syrtis Regolith Plains',
  insideCave: false,
  nearStationBay: false,
  nearStationTerminal: false,
  nearestSiteId: null,
  nearestSiteDistance: 99,
  nearestCollectibleId: null,
  nearestCollectibleName: null,
  batteryWh: 540,
  batteryCapacityWh: 600,
  batteryPct: 90,
  solarWatts: 112,
  solarCharging: true,
  isDaylight: true,
  drawWatts: 14,
  netWatts: 98,
  remainingMinutes: 999,
  panelDust: 0.14,
  powerSavingMode: false,
  headlightsOn: false,
  speedMode: 'drive',
  cameraMode: 'third',
  navCamZoomFov: 58,
  thrusterStatus: 'ready',
  thrusterFuelPct: 100,
  thrusterCooldownSec: 0,
  thrusterActive: false,
  hoverOffsetY: 0,
  isStuck: false,
  stuckReason: null,
  gamepadConnected: false,
  gamepadType: null,
};

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<MarsEngine | null>(null);
  const soundRef = useRef<MarsSoundEngine | null>(null);
  const toastTimerRef = useRef<number>(0);

  const [savedSnapshot, setSavedSnapshot] = useState<PersistedSaveState | null>(() => {
    try {
      return deserializeSaveState(localStorage.getItem(SAVE_STORAGE_KEY));
    } catch {
      return null;
    }
  });

  const [gamePhase, setGamePhase] = useState<GamePhase>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('autostart') === '1' ? 'playing' : 'title';
  });

  const [activeModal, setActiveModal] = useState<ActiveModal>(null);
  const [instrumentResult, setInstrumentResult] = useState<InstrumentResult | null>(null);
  const [telemetry, setTelemetry] = useState<RoverTelemetry>(INITIAL_TELEMETRY);
  const [solDay, setSolDay] = useState(1);
  const [interactPrompt, setInteractPrompt] = useState<{
    action: 'collectible' | 'station' | 'site' | null;
    targetId: string | null;
    label: string | null;
  }>({
    action: null,
    targetId: null,
    label: null,
  });
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [muted, setMuted] = useState(false);
  const [dustDensity, setDustDensity] = useState<DustDensity>(() => {
    try {
      const saved = localStorage.getItem('mars_rover_dust_density_v1');
      if (saved === 'off' || saved === 'low' || saved === 'normal') return saved;
    } catch {
      // ignore storage errors
    }
    return 'normal';
  });

  // Progression & 20-Item Storage State
  const [researchPoints, setResearchPoints] = useState(25);
  const [highestStoryStage, setHighestStoryStage] = useState(0);
  const [transmittedToEarth, setTransmittedToEarth] = useState(false);
  const [discoveredSiteIds, setDiscoveredSiteIds] = useState<string[]>([]);
  const [scannedInstrumentsBySite, setScannedInstrumentsBySite] = useState<Record<string, InstrumentId[]>>({});
  const [roverStorage, setRoverStorage] = useState<StorageItem[]>([]);
  const [stationVault, setStationVault] = useState<StorageItem[]>([]);
  const [collectedWorldIds, setCollectedWorldIds] = useState<string[]>([]);
  const [upgrades, setUpgrades] = useState<UpgradeId[]>([]);
  const [waypointSiteId, setWaypointSiteId] = useState<string | null>('site_riverbed_clay');

  const showToast = useCallback((msg: string) => {
    setToastMessage(msg);
    window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
    }, 3600);
  }, []);

  // Keep latest state refs for engine callbacks without recreating WebGL
  const stateRef = useRef({
    gamePhase,
    activeModal,
    interactPrompt,
    discoveredSiteIds,
    highestStoryStage,
    roverStorage,
    upgrades,
  });
  stateRef.current = {
    gamePhase,
    activeModal,
    interactPrompt,
    discoveredSiteIds,
    highestStoryStage,
    roverStorage,
    upgrades,
  };

  useEffect(() => {
    document.body.dataset.state = gamePhase;
    engineRef.current?.setGamePhase(gamePhase);
  }, [gamePhase]);

  useEffect(() => {
    engineRef.current?.setModalOpen(activeModal !== null);
  }, [activeModal]);

  useEffect(() => {
    engineRef.current?.setProgression(upgrades, highestStoryStage, discoveredSiteIds);
  }, [upgrades, highestStoryStage, discoveredSiteIds]);

  useEffect(() => {
    engineRef.current?.setCollectedWorldIds(collectedWorldIds);
  }, [collectedWorldIds]);

  const handleCollectWorldItem = useCallback(
    (collectibleId: string) => {
      const worldItem = WORLD_COLLECTIBLES.find((c) => c.id === collectibleId);
      if (!worldItem) return;

      const addedRes = addStorageItem(
        stateRef.current.roverStorage,
        {
          id: worldItem.itemId,
          name: worldItem.name,
          category: worldItem.category,
          points: worldItem.points,
        },
        MAX_ROVER_STORAGE,
      );

      if (!addedRes.added) {
        soundRef.current?.playWarningBeep();
        showToast('Rover Storage is full (20/20)! Open Bag [I] or visit the Station.');
        return;
      }

      setRoverStorage(addedRes.items);
      setCollectedWorldIds((prev) => (prev.includes(collectibleId) ? prev : [...prev, collectibleId]));
      engineRef.current?.playCollectChime();
      const countNow = getStorageCount(addedRes.items);
      showToast(`Picked up ${worldItem.name}! (${countNow}/${MAX_ROVER_STORAGE})`);
    },
    [showToast],
  );

  const handleUnifiedInteract = useCallback(() => {
    const prompt = stateRef.current.interactPrompt;
    if (prompt.action === 'collectible' && prompt.targetId) {
      handleCollectWorldItem(prompt.targetId);
    } else if (prompt.action === 'station') {
      setActiveModal('station');
    } else if (prompt.action === 'site' && prompt.targetId) {
      const site = DISCOVERY_SITES.find((s) => s.id === prompt.targetId);
      const inst: InstrumentId = site?.recommendedInstruments.includes('microscope')
        ? 'microscope'
        : (site?.recommendedInstruments[0] ?? 'spectrometer');
      engineRef.current?.triggerInstrument(inst);
    }
  }, [handleCollectWorldItem]);

  const handleInstrumentComplete = useCallback(
    (result: InstrumentResult, siteDiscoveredId: string | null) => {
      const site = siteDiscoveredId
        ? DISCOVERY_SITES.find((s) => s.id === siteDiscoveredId)
        : null;

      let enrichedResult = result;
      if (site) {
        setScannedInstrumentsBySite((prev) => {
          const list = prev[site.id] ?? [];
          if (list.includes(result.instrument)) return prev;
          return { ...prev, [site.id]: [...list, result.instrument] };
        });

        const isNewSite = !stateRef.current.discoveredSiteIds.includes(site.id);
        if (isNewSite) {
          const category =
            site.category === 'living_organism' || site.category === 'biological_clue'
              ? 'bio'
              : site.category === 'artifact'
                ? 'unusual'
                : site.category === 'subsurface'
                  ? 'crystal'
                  : 'rock';

          const bagRes = addStorageItem(
            stateRef.current.roverStorage,
            {
              id: `site_${site.id}`,
              name: site.sampleName,
              category,
              points: site.researchReward,
              microscopePattern: site.microscopePattern,
            },
            MAX_ROVER_STORAGE,
          );
          if (bagRes.added) {
            setRoverStorage(bagRes.items);
          }

          enrichedResult = {
            ...result,
            microscopePattern: site.microscopePattern,
            bioCue: site.category === 'biological_clue' || site.category === 'living_organism',
            itemRewarded: {
              name: site.sampleName,
              category,
              added: bagRes.added,
              storageFull: bagRes.full,
            },
          };

          setDiscoveredSiteIds((prev) => (prev.includes(site.id) ? prev : [...prev, site.id]));
          setResearchPoints((rp) => rp + site.researchReward);
          soundRef.current?.playDiscoveryFanfare(site.storyStage >= 5);

          if (site.storyStage > stateRef.current.highestStoryStage) {
            setHighestStoryStage(site.storyStage);
            const nextStageSite = DISCOVERY_SITES.find((s) => s.storyStage === site.storyStage + 1);
            if (nextStageSite) {
              setWaypointSiteId(nextStageSite.id);
            }
            showToast(`Clue #${site.storyStage} Found! (+${site.researchReward} pts)`);
          } else {
            showToast(`Found ${site.name}! (+${site.researchReward} pts)`);
          }
        }
      }

      setInstrumentResult(enrichedResult);
      setActiveModal('instrument');
    },
    [showToast],
  );

  // Initialize Three.js MarsEngine once
  useEffect(() => {
    const mount = canvasMountRef.current;
    if (!mount) return;

    const sound = new MarsSoundEngine();
    soundRef.current = sound;

    const callbacks: EngineCallbacks = {
      onTelemetry: (t, sDay) => {
        setTelemetry(t);
        setSolDay(sDay);
      },
      onInstrumentComplete: handleInstrumentComplete,
      onInteractPrompt: (action, targetId, label = null) => {
        setInteractPrompt({ action, targetId, label: label ?? null });
      },
      onShortcutKey: (key) => {
        if (key === 'start') {
          if (stateRef.current.gamePhase === 'title') {
            if (savedSnapshot) handleContinueSaved();
            else handleStartNew();
          }
          return;
        }
        if (key === 'close_modal') {
          if (stateRef.current.activeModal) {
            setActiveModal(null);
          } else if (stateRef.current.gamePhase === 'paused') {
            setGamePhase('playing');
          }
          return;
        }
        if (key === 'pause') {
          if (stateRef.current.activeModal) {
            setActiveModal(null);
            return;
          }
          setGamePhase((p) => (p === 'playing' ? 'paused' : p === 'paused' ? 'playing' : p));
          return;
        }
        if (key === 'map') {
          setActiveModal((m) => (m === 'map' ? null : 'map'));
        } else if (key === 'inventory') {
          setActiveModal((m) => (m === 'storage' ? null : 'storage'));
        } else if (key === 'help') {
          setActiveModal((m) => (m === 'help' ? null : 'help'));
        } else if (key === 'interact') {
          handleUnifiedInteract();
        }
      },
      onToast: showToast,
    };

    const engine = new MarsEngine(mount, callbacks, sound);
    engineRef.current = engine;
    engine.setGamePhase(stateRef.current.gamePhase);

    return () => {
      engine.dispose();
      sound.dispose();
      engineRef.current = null;
      soundRef.current = null;
    };
  }, [handleInstrumentComplete, handleUnifiedInteract, showToast]);

  useEffect(() => {
    engineRef.current?.setDustDensity(dustDensity);
  }, [dustDensity]);

  // Global keyboard shortcuts for Title start, Pause resume, Mute
  useEffect(() => {
    const onGlobalKey = (e: KeyboardEvent) => {
      if (gamePhase === 'title' && (e.code === 'Enter' || e.code === 'Space')) {
        e.preventDefault();
        soundRef.current?.unlock();
        if (savedSnapshot) handleContinueSaved();
        else handleStartNew();
        return;
      }
      if (gamePhase === 'paused' && (e.code === 'Escape' || e.code === 'KeyP')) {
        e.preventDefault();
        setGamePhase('playing');
        return;
      }
      if (gamePhase === 'playing' && e.code === 'KeyU' && !activeModal) {
        setMuted((prev) => {
          const next = !prev;
          soundRef.current?.setMuted(next);
          return next;
        });
      }
    };
    window.addEventListener('keydown', onGlobalKey);
    return () => window.removeEventListener('keydown', onGlobalKey);
  });

  const handleStartNew = () => {
    soundRef.current?.unlock();
    engineRef.current?.resetToNewExpedition();
    setResearchPoints(25);
    setHighestStoryStage(0);
    setTransmittedToEarth(false);
    setDiscoveredSiteIds([]);
    setScannedInstrumentsBySite({});
    setRoverStorage([]);
    setStationVault([]);
    setCollectedWorldIds([]);
    setUpgrades([]);
    setWaypointSiteId('site_riverbed_clay');
    setActiveModal(null);
    setGamePhase('playing');
    (document.activeElement as HTMLElement | null)?.blur?.();
    showToast('Rover ready! Look for glowing rocks [E] or follow the orange arrow!');
  };

  const handleContinueSaved = () => {
    if (!savedSnapshot) {
      handleStartNew();
      return;
    }
    soundRef.current?.unlock();
    engineRef.current?.applyLoadedState(savedSnapshot);
    setResearchPoints(savedSnapshot.researchPoints);
    setHighestStoryStage(savedSnapshot.highestStoryStage);
    setTransmittedToEarth(savedSnapshot.transmittedToEarth);
    setDiscoveredSiteIds(savedSnapshot.discoveredSiteIds);
    setScannedInstrumentsBySite(savedSnapshot.scannedInstrumentsBySite);
    setRoverStorage(savedSnapshot.roverStorage ?? []);
    setStationVault(savedSnapshot.stationVault ?? []);
    setCollectedWorldIds(savedSnapshot.collectedWorldIds ?? []);
    setUpgrades(savedSnapshot.upgrades);
    setWaypointSiteId(savedSnapshot.waypointSiteId);
    setActiveModal(null);
    setGamePhase('playing');
    (document.activeElement as HTMLElement | null)?.blur?.();
    showToast('Welcome back to Mars!');
  };

  const handleSaveGame = () => {
    const enginePayload = engineRef.current?.exportSavePayload();
    if (!enginePayload) return;
    const payload: PersistedSaveState = {
      version: 2,
      savedAtIso: new Date().toISOString(),
      solDay: enginePayload.solDay,
      solTime: enginePayload.solTime,
      rover: enginePayload.rover,
      weather: enginePayload.weather,
      researchPoints,
      highestStoryStage,
      transmittedToEarth,
      discoveredSiteIds,
      scannedInstrumentsBySite,
      samples: [],
      roverStorage,
      stationVault,
      collectedWorldIds,
      upgrades,
      readLogIds: [],
      waypointSiteId,
    };
    try {
      localStorage.setItem(SAVE_STORAGE_KEY, serializeSaveState(payload));
      setSavedSnapshot(payload);
      showToast('Game Saved!');
    } catch {
      showToast('Could not save right now.');
    }
  };

  const handleRemoveStorageItem = (itemId: string) => {
    setRoverStorage((prev) => removeOneStorageItem(prev, itemId));
    showToast('Removed 1 item from Rover Bag.');
  };

  const handleTransferToStation = () => {
    const res = transferStorageToStation(roverStorage, stationVault);
    if (res.transferredCount === 0) return;
    setRoverStorage(res.nextRoverStorage);
    setStationVault(res.nextStationVault);
    setResearchPoints((rp) => rp + res.earnedPoints);
    soundRef.current?.playDiscoveryFanfare(false);
    showToast(`Dropped off ${res.transferredCount} items! (+${res.earnedPoints} pts)`);
  };

  const handleBuyUpgrade = (upgradeId: UpgradeId) => {
    const def = ROVER_UPGRADES.find((u) => u.id === upgradeId);
    if (!def || upgrades.includes(upgradeId) || researchPoints < def.cost) return;
    setResearchPoints((rp) => rp - def.cost);
    setUpgrades((prev) => [...prev, upgradeId]);
    soundRef.current?.playDiscoveryFanfare(false);
    showToast(`Unlocked ${def.name}!`);
  };

  const handleTransmitToEarth = () => {
    setTransmittedToEarth(true);
    setActiveModal(null);
    setGamePhase('gameover');
    soundRef.current?.playDiscoveryFanfare(true);
  };

  const handleChangeDustDensity = useCallback(
    (next: DustDensity) => {
      setDustDensity(next);
      engineRef.current?.setDustDensity(next);
      try {
        localStorage.setItem('mars_rover_dust_density_v1', next);
      } catch {
        // ignore storage errors
      }
      const label = next === 'off' ? 'Off' : next === 'low' ? 'Low' : 'Full';
      showToast(`Dust effects: ${label}`);
    },
    [showToast],
  );

  const totalCollectedCount = getStorageCount(roverStorage) + getStorageCount(stationVault);

  return (
    <main className="relative w-screen h-screen overflow-hidden bg-[#07090d]">
      <div
        ref={canvasMountRef}
        data-testid="mars-viewport"
        className="fixed inset-0 z-0"
      />

      {gamePhase === 'title' && (
        <TitleOverlay
          hasSavedGame={Boolean(savedSnapshot)}
          savedSolDay={savedSnapshot?.solDay ?? null}
          onStartNew={handleStartNew}
          onContinueSaved={handleContinueSaved}
        />
      )}

      {gamePhase === 'playing' && (
        <GameHud
          telemetry={telemetry}
          highestStoryStage={highestStoryStage}
          upgrades={upgrades}
          transmittedToEarth={transmittedToEarth}
          roverStorage={roverStorage}
          muted={muted}
          dustDensity={dustDensity}
          interactPrompt={interactPrompt}
          waypointSiteId={waypointSiteId}
          toastMessage={toastMessage}
          onToggleMute={() => {
            setMuted((m) => {
              const next = !m;
              soundRef.current?.setMuted(next);
              return next;
            });
          }}
          onChangeDustDensity={handleChangeDustDensity}
          onOpenMap={() => setActiveModal('map')}
          onOpenStorage={() => setActiveModal('storage')}
          onSaveGame={handleSaveGame}
          onOpenHelp={() => setActiveModal('help')}
          onOpenPause={() => setGamePhase('paused')}
          onInteract={handleUnifiedInteract}
          onToggleCamera={() => engineRef.current?.toggleCameraMode()}
          onToggleHeadlights={() => engineRef.current?.toggleHeadlights()}
          onSetSpeedMode={(mode: SpeedMode) => engineRef.current?.setSpeedMode(mode)}
          onCleanPanels={() => engineRef.current?.cleanSolarPanels()}
          onWaitForMorning={() => engineRef.current?.advanceSolToMorning()}
          onThrusterPressStart={() => engineRef.current?.setThrusterPressed(true)}
          onThrusterPressEnd={() => engineRef.current?.setThrusterPressed(false)}
        />
      )}

      {gamePhase === 'playing' && activeModal === 'instrument' && instrumentResult && (
        <InstrumentModal
          result={instrumentResult}
          onClose={() => setActiveModal(null)}
        />
      )}

      {gamePhase === 'playing' && activeModal === 'map' && (
        <MapModal
          roverX={telemetry.x}
          roverZ={telemetry.z}
          roverHeadingRad={telemetry.headingRad}
          discoveredSiteIds={discoveredSiteIds}
          highestStoryStage={highestStoryStage}
          waypointSiteId={waypointSiteId}
          onSelectWaypoint={setWaypointSiteId}
          onClose={() => setActiveModal(null)}
        />
      )}

      {gamePhase === 'playing' && activeModal === 'storage' && (
        <StorageModal
          roverStorage={roverStorage}
          stationVault={stationVault}
          highestStoryStage={highestStoryStage}
          onRemoveItem={handleRemoveStorageItem}
          onClose={() => setActiveModal(null)}
        />
      )}

      {gamePhase === 'playing' && activeModal === 'station' && (
        <StationTerminalModal
          batteryPct={telemetry.batteryPct}
          panelDust={telemetry.panelDust}
          researchPoints={researchPoints}
          upgrades={upgrades}
          roverStorage={roverStorage}
          stationVault={stationVault}
          highestStoryStage={highestStoryStage}
          transmittedToEarth={transmittedToEarth}
          onRechargeAndClean={() => {
            engineRef.current?.rechargeAtStation();
            showToast('Battery 100% charged and solar panels washed!');
          }}
          onTransferStorage={handleTransferToStation}
          onBuyUpgrade={handleBuyUpgrade}
          onTransmitToEarth={handleTransmitToEarth}
          onClose={() => setActiveModal(null)}
        />
      )}

      {gamePhase === 'playing' && activeModal === 'help' && (
        <ControlsModal onClose={() => setActiveModal(null)} />
      )}

      {gamePhase === 'paused' && (
        <PauseModal
          discoveredCount={discoveredSiteIds.length}
          storageCount={totalCollectedCount}
          dustDensity={dustDensity}
          onChangeDustDensity={handleChangeDustDensity}
          onResume={() => setGamePhase('playing')}
          onSave={handleSaveGame}
          onShowControls={() => {
            setGamePhase('playing');
            setActiveModal('help');
          }}
          onQuitToTitle={() => {
            setActiveModal(null);
            setGamePhase('title');
          }}
        />
      )}

      {gamePhase === 'gameover' && (
        <VictoryModal
          discoveredCount={discoveredSiteIds.length}
          storageCount={totalCollectedCount}
          onContinueExploring={() => setGamePhase('playing')}
          onNewExpedition={handleStartNew}
        />
      )}
    </main>
  );
}
