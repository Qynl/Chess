import { Weights } from '../engine/model';
import { EloEstimate } from '../engine/training';

export interface GenerationRecord {
  generation: number;
  at: number;
  promoted: boolean;
  gateScore: number;
  gateGames: number;
  wins: number;
  draws: number;
  losses: number;
  loss: number;
  samples: number;
  decisiveGames: number;
  games: number;
  elapsedMs: number;
  elo: EloEstimate | null;
  note: string;
}

export interface TrainingStats {
  trainingGames: number;
  decisiveGames: number;
  positionsLearned: number;
  trainingMs: number;
  lastTrainedAt: number | null;
  benchmarkGames: number;
}

export interface AIProfile {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  generation: number;
  weights: Weights;
  elo: EloEstimate | null;
  stats: TrainingStats;
  history: GenerationRecord[];
  depth: number;
  noiseCp: number;
  currentSession: number;
}

export interface CheckpointRecord {
  id: string;
  profileId: string;
  generation: number;
  createdAt: number;
  weights: Weights;
  elo: EloEstimate | null;
  gateScore: number;
  promoted: boolean;
  note: string;
}

export interface GameRecord {
  id: string;
  profileId: string;
  createdAt: number;
  pgn: string;
  moves: string[];
  startFen: string;
  result: string;
  reason: string;
  mode: string;
  white: string;
  black: string;
  generation: number;
  plies: number;
  aiSide: 0 | 1 | null;
  analysis: { ply: number; evalCp: number }[] | null;
}

export interface TrainingConfig {
  games: number;
  gateGames: number;
  learningRate: number;
  benchmarkEvery: number;
  benchmarkGames: number;
  speed: 'fast' | 'balanced' | 'deep';
}

export interface BoardTheme {
  id: string;
  name: string;
  light: string;
  dark: string;
  pieceLight: string;
  pieceDark: string;
  accent: string;
}

export const BOARD_THEMES: BoardTheme[] = [
  {
    id: 'moss',
    name: 'Moss',
    light: '#d3d3c4',
    dark: '#4c5d55',
    pieceLight: '#f4f2e7',
    pieceDark: '#161b19',
    accent: '#c6f24e',
  },
  {
    id: 'slate',
    name: 'Slate',
    light: '#c9cdd3',
    dark: '#4a5568',
    pieceLight: '#f6f6f4',
    pieceDark: '#12161b',
    accent: '#c6f24e',
  },
  {
    id: 'sand',
    name: 'Sand',
    light: '#e0d3ba',
    dark: '#8a6f4e',
    pieceLight: '#fbf7ec',
    pieceDark: '#241c14',
    accent: '#e2854a',
  },
];

export const DEFAULT_TRAINING_CONFIG: TrainingConfig = {
  games: 6,
  gateGames: 10,
  learningRate: 40,
  benchmarkEvery: 3,
  benchmarkGames: 4,
  speed: 'balanced',
};

export const DEFAULT_STATS: TrainingStats = {
  trainingGames: 0,
  decisiveGames: 0,
  positionsLearned: 0,
  trainingMs: 0,
  lastTrainedAt: null,
  benchmarkGames: 0,
};

export interface ExperienceGame {
  startFen: string;
  moves: string[];
  result: string;
  aiSide: 0 | 1;
}
