import { GameRecord } from './types';

const KEY = 'noughtmate.pendingGame';

export function handoffGame(record: Pick<GameRecord, 'startFen' | 'moves' | 'pgn'>): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    // A blocked session store simply means the board opens fresh.
  }
}

export function takeHandoffGame(): { startFen: string; moves: string[]; pgn: string } | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    sessionStorage.removeItem(KEY);
    return JSON.parse(raw);
  } catch {
    return null;
  }
}
