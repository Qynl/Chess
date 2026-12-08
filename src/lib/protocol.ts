import { Weights } from '../engine/model';
import { SearchResult } from '../engine/search';
import { AnchorResult, EloEstimate } from '../engine/training';
import { ExperienceGame, TrainingConfig } from './types';

export interface EngineRequest {
  id: number;
  fen: string;
  weights: Weights;
  depth: number;
  noiseCp?: number;
  nodeLimit?: number;
  timeMs?: number;
  wantSan?: boolean;
  exactRoot?: boolean;
  history?: number[];
  maxCandidates?: number;
}

export interface EngineResponse {
  id: number;
  ok: boolean;
  result?: SearchResult;
  error?: string;
}

export interface StartTraining {
  type: 'start';
  weights: Weights;
  generation: number;
  config: TrainingConfig;
  experience: ExperienceGame[];
  benchmark: boolean;
}

export interface StopTraining {
  type: 'stop';
}

export interface BenchmarkNow {
  type: 'benchmark';
  weights: Weights;
  generation: number;
  gamesPerAnchor: number;
  speed: TrainingConfig['speed'];
}

export type TrainerCommand = StartTraining | StopTraining | BenchmarkNow;

export type TrainerPhase = 'idle' | 'selfplay' | 'learning' | 'gating' | 'benchmark' | 'stopped';

export interface GenerationPayload {
  generation: number;
  promoted: boolean;
  weights: Weights;
  gate: {
    score: number;
    games: number;
    wins: number;
    draws: number;
    losses: number;
    required: number;
    promoted: boolean;
  };
  loss: number;
  samples: number;
  decisiveGames: number;
  games: number;
  elapsedMs: number;
  note: string;
  lines: string[];
  depth: number;
}

export interface AnchorProgress {
  anchor: AnchorResult;
  index: number;
  total: number;
}

export type TrainerEvent =
  | { type: 'phase'; phase: TrainerPhase; message: string; generation: number; game: number; totalGames: number }
  | {
      type: 'game';
      generation: number;
      index: number;
      total: number;
      outcome: string;
      decisive: boolean;
      reason: string;
      plies: number;
    }
  | { type: 'generation'; payload: GenerationPayload }
  | { type: 'benchmarkProgress'; anchor: AnchorResult; index: number; total: number }
  | { type: 'benchmark'; generation: number; elo: EloEstimate }
  | { type: 'stopped' }
  | { type: 'error'; message: string; generation: number };
