import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { TrainerPhase, GenerationPayload, TrainerEvent } from '../lib/protocol';
import { EloEstimate } from '../engine/training';
import { Weights } from '../engine/model';
import { db } from '../lib/db';
import { loadSettings, saveSettings, Settings } from '../lib/settings';
import {
  AIProfile,
  CheckpointRecord,
  ExperienceGame,
  GameRecord,
  GenerationRecord,
  TrainingConfig,
} from '../lib/types';
import { createProfile, makeId, refreshDerived } from '../lib/profiles';
import { parseModelFile } from '../lib/modelFile';

type GenerationEvent = Extract<TrainerEvent, { type: 'generation' }>;

export interface TrainerState {
  running: boolean;
  phase: TrainerPhase;
  message: string;
  generation: number;
  gameIndex: number;
  totalGames: number;
  log: { at: number; text: string; kind: 'info' | 'good' | 'bad' }[];
  lastGeneration: GenerationPayload | null;
  lastBenchmark: EloEstimate | null;
  startedAt: number | null;
}

const initialTrainer: TrainerState = {
  running: false,
  phase: 'idle',
  message: 'Idle',
  generation: 0,
  gameIndex: 0,
  totalGames: 0,
  log: [],
  lastGeneration: null,
  lastBenchmark: null,
  startedAt: null,
};

interface AppContextValue {
  ready: boolean;
  error: string | null;
  profiles: AIProfile[];
  activeProfile: AIProfile | null;
  settings: Settings;
  games: GameRecord[];
  checkpoints: CheckpointRecord[];
  trainer: TrainerState;
  toast: string | null;
  notify: (text: string) => void;
  selectProfile: (id: string) => void;
  createNewProfile: (name?: string) => Promise<AIProfile>;
  renameProfile: (id: string, name: string) => Promise<void>;
  deleteProfile: (id: string) => Promise<void>;
  updateWeights: (id: string, weights: Weights) => void;
  resetTraining: (id: string) => Promise<void>;
  restoreCheckpoint: (id: string, checkpoint: CheckpointRecord) => Promise<void>;
  importModel: (text: string) => Promise<AIProfile>;
  updateSettings: (patch: Partial<Settings>) => void;
  updateTrainingConfig: (patch: Partial<TrainingConfig>) => void;
  startTraining: () => void;
  stopTraining: () => void;
  runBenchmark: () => void;
  saveGame: (record: GameRecord) => Promise<void>;
  refreshGames: () => Promise<void>;
  refreshCheckpoints: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function useApp(): AppContextValue {
  const value = useContext(AppContext);
  if (!value) throw new Error('useApp must be used inside AppProvider');
  return value;
}

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [profiles, setProfiles] = useState<AIProfile[]>([]);
  const [settings, setSettings] = useState<Settings>(() => loadSettings());
  const [games, setGames] = useState<GameRecord[]>([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointRecord[]>([]);
  const [trainer, setTrainer] = useState<TrainerState>(initialTrainer);
  const [toast, setToast] = useState<string | null>(null);

  const profilesRef = useRef<AIProfile[]>([]);
  const settingsRef = useRef(settings);
  const gamesRef = useRef<GameRecord[]>([]);
  const workerRef = useRef<Worker | null>(null);
  const benchmarkWorkerRef = useRef<Worker | null>(null);
  const sessionProfileRef = useRef<string | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    profilesRef.current = profiles;
  }, [profiles]);
  useEffect(() => {
    settingsRef.current = settings;
  }, [settings]);
  useEffect(() => {
    gamesRef.current = games;
  }, [games]);

  const notify = useCallback((text: string) => {
    setToast(text);
    window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 4200);
  }, []);

  const persistProfile = useCallback((profile: AIProfile) => {
    setProfiles((previous) => {
      const exists = previous.some((entry) => entry.id === profile.id);
      const next = exists
        ? previous.map((entry) => (entry.id === profile.id ? profile : entry))
        : [...previous, profile];
      profilesRef.current = next;
      return next;
    });
    void db.saveProfile(profile).catch((err) => {
      setError(err instanceof Error ? err.message : 'Could not save the model');
    });
  }, []);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        let stored = await db.allProfiles();
        if (!stored.length) {
          const first = createProfile('Unit Alpha');
          await db.saveProfile(first);
          stored = [first];
        }
        if (cancelled) return;
        setProfiles(stored);
        profilesRef.current = stored;
        const current = loadSettings();
        const active = stored.find((entry) => entry.id === current.activeProfileId) ?? stored[0];
        setSettings({ ...current, activeProfileId: active.id });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Local storage is unavailable');
      } finally {
        if (!cancelled) setReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    saveSettings(settings);
    settingsRef.current = settings;
  }, [settings, ready]);

  const activeProfile = useMemo(
    () => profiles.find((profile) => profile.id === settings.activeProfileId) ?? profiles[0] ?? null,
    [profiles, settings.activeProfileId],
  );

  const refreshGames = useCallback(async () => {
    if (!activeProfile) return;
    try {
      const list = await db.listGames(activeProfile.id, 40);
      setGames(list);
      gamesRef.current = list;
    } catch {
      setGames([]);
    }
  }, [activeProfile]);

  const refreshCheckpoints = useCallback(async () => {
    if (!activeProfile) return;
    try {
      setCheckpoints(await db.listCheckpoints(activeProfile.id));
    } catch {
      setCheckpoints([]);
    }
  }, [activeProfile]);

  useEffect(() => {
    void refreshGames();
    void refreshCheckpoints();
  }, [refreshGames, refreshCheckpoints]);

  const handleTrainerEvent = useCallback(
    (event: TrainerEvent) => {
      if (event.type === 'phase') {
        setTrainer((previous) => ({
          ...previous,
          phase: event.phase,
          message: event.message,
          generation: event.generation,
          gameIndex: event.game,
          totalGames: event.totalGames,
          running: event.phase !== 'stopped' && event.phase !== 'idle' ? previous.running : false,
        }));
        return;
      }
      if (event.type === 'game') {
        setTrainer((previous) => ({
          ...previous,
          gameIndex: event.index + 1,
          totalGames: event.total,
          log: [
            ...previous.log.slice(-80),
            {
              at: Date.now(),
              kind: event.decisive ? 'good' : 'info',
              text: `Game ${event.index + 1}/${event.total} · ${event.outcome} · ${event.plies} plies${
                event.decisive ? '' : ' · no lesson'
              }`,
            },
          ],
        }));
        return;
      }
      if (event.type === 'generation') {
        const payload = (event as GenerationEvent).payload;
        const profile = profilesRef.current.find((entry) => entry.id === sessionProfileRef.current);
        if (!profile) return;
        const record: GenerationRecord = {
          generation: payload.generation,
          at: Date.now(),
          promoted: payload.promoted,
          gateScore: payload.gate.score,
          gateGames: payload.gate.games,
          wins: payload.gate.wins,
          draws: payload.gate.draws,
          losses: payload.gate.losses,
          loss: payload.loss,
          samples: payload.samples,
          decisiveGames: payload.decisiveGames,
          games: payload.games,
          elapsedMs: payload.elapsedMs,
          elo: null,
          note: payload.note,
        };
        const next = refreshDerived({
          ...profile,
          generation: payload.generation,
          weights: payload.weights,
          history: [...profile.history, record].slice(-160),
          stats: {
            ...profile.stats,
            trainingGames: profile.stats.trainingGames + payload.games,
            decisiveGames: profile.stats.decisiveGames + payload.decisiveGames,
            positionsLearned: profile.stats.positionsLearned + payload.samples,
            trainingMs: profile.stats.trainingMs + payload.elapsedMs,
            lastTrainedAt: Date.now(),
          },
        });
        persistProfile(next);
        void db
          .addCheckpoint({
            id: makeId('ckpt'),
            profileId: next.id,
            generation: next.generation,
            createdAt: Date.now(),
            weights: next.weights,
            elo: next.elo,
            gateScore: payload.gate.score,
            promoted: payload.promoted,
            note: payload.note,
          })
          .then(refreshCheckpoints)
          .catch(() => undefined);
        setTrainer((previous) => ({
          ...previous,
          lastGeneration: payload,
          log: [
            ...previous.log.slice(-80),
            {
              at: Date.now(),
              kind: payload.promoted ? 'good' : 'bad',
              text: payload.note,
            },
          ],
        }));
        return;
      }
      if (event.type === 'benchmark') {
        const profile = profilesRef.current.find((entry) => entry.id === sessionProfileRef.current);
        if (!profile) return;
        const next = {
          ...profile,
          elo: event.elo,
          stats: { ...profile.stats, benchmarkGames: profile.stats.benchmarkGames + event.elo.games },
          history: profile.history.map((record) =>
            record.generation === event.generation ? { ...record, elo: event.elo } : record,
          ),
        };
        persistProfile(next);
        setTrainer((previous) => ({
          ...previous,
          lastBenchmark: event.elo,
          log: [
            ...previous.log.slice(-80),
            {
              at: Date.now(),
              kind: 'info',
              text: `Benchmark: ${event.elo.rating} Elo ±${event.elo.ci95} over ${event.elo.games} games.`,
            },
          ],
        }));
        return;
      }
      if (event.type === 'benchmarkProgress') {
        setTrainer((previous) => ({
          ...previous,
          message: `Benchmark ${event.index + 1}/${event.total} · ${event.anchor.name} ${(
            event.anchor.score * 100
          ).toFixed(0)}%`,
        }));
        return;
      }
      if (event.type === 'stopped') {
        setTrainer((previous) => ({ ...previous, running: false, phase: 'stopped', message: 'Training stopped' }));
        return;
      }
      if (event.type === 'error') {
        setTrainer((previous) => ({
          ...previous,
          running: false,
          phase: 'idle',
          log: [
            ...previous.log.slice(-80),
            { at: Date.now(), kind: 'bad', text: event.message },
          ],
        }));
        notify(event.message);
      }
    },
    [notify, persistProfile, refreshCheckpoints],
  );

  const stopTraining = useCallback(() => {
    workerRef.current?.postMessage({ type: 'stop' });
    setTrainer((previous) => ({ ...previous, running: false, message: 'Stopping after the current phase…' }));
  }, []);

  const startTraining = useCallback(() => {
    if (!activeProfile) return;
    if (workerRef.current) {
      workerRef.current.terminate();
      workerRef.current = null;
    }
    const worker = new Worker(new URL('../worker/trainer.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<TrainerEvent>) => handleTrainerEvent(event.data);
    worker.onerror = (event) => {
      notify(event.message || 'Training worker crashed');
      setTrainer((previous) => ({ ...previous, running: false, phase: 'idle' }));
    };
    workerRef.current = worker;
    sessionProfileRef.current = activeProfile.id;

    const experience: ExperienceGame[] = gamesRef.current
      .filter((game) => game.aiSide != null && game.moves.length > 6)
      .slice(0, 24)
      .map((game) => ({
        startFen: game.startFen,
        moves: game.moves,
        result: game.result,
        aiSide: game.aiSide as 0 | 1,
      }));

    setTrainer({
      ...initialTrainer,
      running: true,
      phase: 'selfplay',
      message: 'Warming up the training loop…',
      generation: activeProfile.generation,
      startedAt: Date.now(),
      log: [
        {
          at: Date.now(),
          kind: 'info',
          text: `Training ${activeProfile.name} from generation ${activeProfile.generation}.`,
        },
      ],
    });
    worker.postMessage({
      type: 'start',
      weights: activeProfile.weights,
      generation: activeProfile.generation,
      config: settingsRef.current.training,
      experience,
      benchmark: activeProfile.elo == null,
    });
  }, [activeProfile, handleTrainerEvent, notify]);

  const runBenchmark = useCallback(() => {
    if (!activeProfile || trainer.running) {
      if (trainer.running) notify('Training is already running. Stop it before a manual benchmark.');
      return;
    }
    benchmarkWorkerRef.current?.terminate();
    const worker = new Worker(new URL('../worker/trainer.worker.ts', import.meta.url), { type: 'module' });
    benchmarkWorkerRef.current = worker;
    sessionProfileRef.current = activeProfile.id;
    setTrainer((previous) => ({
      ...previous,
      phase: 'benchmark',
      message: 'Benchmark gauntlet running…',
      lastBenchmark: null,
    }));
    worker.onmessage = (event: MessageEvent<TrainerEvent>) => {
      handleTrainerEvent(event.data);
      if (event.data.type === 'benchmark' || event.data.type === 'error') {
        // An idle phase follows a manual benchmark; keep the worker briefly then release.
        window.setTimeout(() => {
          worker.terminate();
          if (benchmarkWorkerRef.current === worker) benchmarkWorkerRef.current = null;
          setTrainer((previous) => ({
            ...previous,
            phase: 'idle',
            message: 'Benchmark complete',
          }));
        }, 150);
      }
    };
    worker.postMessage({
      type: 'benchmark',
      weights: activeProfile.weights,
      generation: activeProfile.generation,
      gamesPerAnchor: Math.max(4, settingsRef.current.training.benchmarkGames),
      speed: settingsRef.current.training.speed,
    });
  }, [activeProfile, handleTrainerEvent, notify, trainer.running]);

  useEffect(
    () => () => {
      workerRef.current?.terminate();
      benchmarkWorkerRef.current?.terminate();
    },
    [],
  );

  const selectProfile = useCallback((id: string) => {
    setSettings((previous) => ({ ...previous, activeProfileId: id }));
  }, []);

  const createNewProfile = useCallback(
    async (name?: string) => {
      const profile = createProfile(name?.trim() || `Unit ${String.fromCharCode(65 + (profilesRef.current.length % 26))}`);
      await db.saveProfile(profile);
      persistProfile(profile);
      setSettings((previous) => ({ ...previous, activeProfileId: profile.id }));
      return profile;
    },
    [persistProfile],
  );

  const renameProfile = useCallback(
    async (id: string, name: string) => {
      const profile = profilesRef.current.find((entry) => entry.id === id);
      if (!profile) return;
      persistProfile({ ...profile, name: name.trim() || profile.name, updatedAt: Date.now() });
    },
    [persistProfile],
  );

  const deleteProfile = useCallback(
    async (id: string) => {
      await db.deleteProfile(id);
      const rest = profilesRef.current.filter((entry) => entry.id !== id);
      if (!rest.length) {
        const replacement = createProfile('Unit Alpha');
        await db.saveProfile(replacement);
        rest.push(replacement);
      }
      setProfiles(rest);
      profilesRef.current = rest;
      if (settingsRef.current.activeProfileId === id) {
        setSettings((previous) => ({ ...previous, activeProfileId: rest[0].id }));
      }
      notify('Unit deleted from this device.');
    },
    [notify],
  );

  const updateWeights = useCallback(
    (id: string, weights: Weights) => {
      const profile = profilesRef.current.find((entry) => entry.id === id);
      if (!profile) return;
      persistProfile({ ...profile, weights, updatedAt: Date.now() });
    },
    [persistProfile],
  );

  const resetTraining = useCallback(
    async (id: string) => {
      const profile = profilesRef.current.find((entry) => entry.id === id);
      if (!profile) return;
      const fresh = createProfile(profile.name);
      const reset: AIProfile = {
        ...profile,
        generation: 0,
        weights: fresh.weights,
        elo: null,
        stats: fresh.stats,
        history: [],
        depth: fresh.depth,
        noiseCp: fresh.noiseCp,
        updatedAt: Date.now(),
      };
      await db.deleteCheckpoints(id);
      persistProfile(reset);
      await refreshCheckpoints();
      notify('Training reset. The unit is back to level zero.');
    },
    [notify, persistProfile, refreshCheckpoints],
  );

  const restoreCheckpoint = useCallback(
    async (id: string, checkpoint: CheckpointRecord) => {
      const profile = profilesRef.current.find((entry) => entry.id === id);
      if (!profile) return;
      persistProfile({ ...profile, weights: checkpoint.weights, updatedAt: Date.now() });
      notify(`Restored parameters from generation ${checkpoint.generation}.`);
    },
    [notify, persistProfile],
  );

  const importModel = useCallback(
    async (text: string) => {
      const imported = parseModelFile(text);
      const profile = createProfile(imported.name, imported.weights, imported.stats, imported.generation);
      profile.history = imported.history;
      profile.elo = imported.elo;
      if (profile.history.length) {
        profile.generation = Math.max(profile.generation, profile.history[profile.history.length - 1].generation);
      }
      const derived = refreshDerived(profile);
      await db.saveProfile(derived);
      persistProfile(derived);
      setSettings((previous) => ({ ...previous, activeProfileId: derived.id }));
      notify(`Imported ${derived.name}. Training can continue from generation ${derived.generation}.`);
      return derived;
    },
    [notify, persistProfile],
  );

  const updateSettings = useCallback((patch: Partial<Settings>) => {
    setSettings((previous) => ({ ...previous, ...patch }));
  }, []);

  const updateTrainingConfig = useCallback((patch: Partial<TrainingConfig>) => {
    setSettings((previous) => ({ ...previous, training: { ...previous.training, ...patch } }));
  }, []);

  const saveGame = useCallback(
    async (record: GameRecord) => {
      await db.addGame(record);
      await refreshGames();
    },
    [refreshGames],
  );

  const value: AppContextValue = {
    ready,
    error,
    profiles,
    activeProfile,
    settings,
    games,
    checkpoints,
    trainer,
    toast,
    notify,
    selectProfile,
    createNewProfile,
    renameProfile,
    deleteProfile,
    updateWeights,
    resetTraining,
    restoreCheckpoint,
    importModel,
    updateSettings,
    updateTrainingConfig,
    startTraining,
    stopTraining,
    runBenchmark,
    saveGame,
    refreshGames,
    refreshCheckpoints,
  };

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}
