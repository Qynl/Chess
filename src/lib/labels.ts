import { START_FEN } from '../engine/constants';

export function startFenToName(fen: string): string {
  if (fen === START_FEN) return 'Standard starting position';
  const placement = fen.split(' ')[0];
  return `Custom position · ${placement.length > 30 ? `${placement.slice(0, 30)}…` : placement}`;
}

export const PHASE_LABELS: Record<string, string> = {
  idle: 'Idle',
  selfplay: 'Sparring',
  learning: 'Learning',
  gating: 'Gate match',
  benchmark: 'Benchmark',
  stopped: 'Stopped',
};
