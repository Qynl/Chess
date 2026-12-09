/** Short, legal opening seeds. They decorrelate self-play games without a book engine. */
export const OPENINGS: string[][] = [
  ['e2e4', 'e7e5'],
  ['e2e4', 'c7c5'],
  ['e2e4', 'e7e6'],
  ['e2e4', 'c7c6'],
  ['e2e4', 'd7d5'],
  ['e2e4', 'g8f6'],
  ['d2d4', 'd7d5'],
  ['d2d4', 'g8f6'],
  ['d2d4', 'e7e6'],
  ['d2d4', 'c7c5'],
  ['c2c4', 'e7e5'],
  ['c2c4', 'c7c5'],
  ['c2c4', 'g8f6'],
  ['g1f3', 'd7d5'],
  ['g1f3', 'g8f6'],
  ['b1c3', 'd7d5'],
  ['e2e4', 'e7e5', 'g1f3', 'b8c6'],
  ['d2d4', 'd7d5', 'c2c4', 'e7e6'],
  ['e2e4', 'c7c5', 'g1f3', 'd7d6'],
  ['d2d4', 'g8f6', 'c2c4', 'g7g6'],
];

export function openingFor(index: number): string[] {
  return OPENINGS[index % OPENINGS.length];
}

export function randomOpening(): string[] {
  return OPENINGS[Math.floor(Math.random() * OPENINGS.length)];
}

export interface NamedOpening {
  moves: string[];
  name: string;
}

/**
 * Common opening names, keyed by the moves that must appear first in the game.
 * These are standard names, not guesses. The longest matching line wins, so a
 * game that leaves the short seed gets the more specific name when it can.
 */
export const NAMED_OPENINGS: NamedOpening[] = [
  { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5'], name: 'Ruy Lopez' },
  { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1c4'], name: 'Italian Game' },
  { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'd2d4'], name: 'Scotch Game' },
  { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'b1c3'], name: 'Three Knights Opening' },
  { moves: ['e2e4', 'c7c5', 'g1f3', 'd7d6', 'd2d4'], name: 'Sicilian Defence, Open' },
  { moves: ['e2e4', 'c7c5', 'g1f3', 'b8c6'], name: 'Sicilian Defence' },
  { moves: ['d2d4', 'd7d5', 'c2c4', 'e7e6'], name: "Queen's Gambit Declined" },
  { moves: ['d2d4', 'd7d5', 'c2c4', 'c7c6'], name: 'Slav Defence' },
  { moves: ['d2d4', 'd7d5', 'c2c4', 'd5c4'], name: "Queen's Gambit Accepted" },
  { moves: ['d2d4', 'd7d5', 'c2c4'], name: "Queen's Gambit" },
  { moves: ['d2d4', 'g8f6', 'c2c4', 'g7g6'], name: "King's Indian Defence" },
  { moves: ['d2d4', 'g8f6', 'c2c4', 'e7e6'], name: 'Indian Defence' },
  { moves: ['e2e4', 'e7e5', 'g1f3', 'b8c6'], name: "King's Knight Opening" },
  { moves: ['e2e4', 'e7e5'], name: "King's Pawn Game" },
  { moves: ['e2e4', 'c7c5'], name: 'Sicilian Defence' },
  { moves: ['e2e4', 'e7e6'], name: 'French Defence' },
  { moves: ['e2e4', 'c7c6'], name: 'Caro-Kann Defence' },
  { moves: ['e2e4', 'd7d5'], name: 'Scandinavian Defence' },
  { moves: ['e2e4', 'g8f6'], name: 'Alekhine Defence' },
  { moves: ['d2d4', 'd7d5'], name: "Queen's Pawn Game" },
  { moves: ['d2d4', 'g8f6'], name: 'Indian Defence' },
  { moves: ['d2d4', 'e7e6'], name: "Queen's Pawn Game" },
  { moves: ['d2d4', 'c7c5'], name: 'Old Benoni Defence' },
  { moves: ['c2c4', 'e7e5'], name: 'English Opening, Reversed Sicilian' },
  { moves: ['c2c4', 'c7c5'], name: 'English Opening, Symmetrical' },
  { moves: ['c2c4', 'g8f6'], name: 'English Opening, Anglo-Indian' },
  { moves: ['c2c4'], name: 'English Opening' },
  { moves: ['g1f3', 'd7d5'], name: 'Réti Opening' },
  { moves: ['g1f3', 'g8f6'], name: "King's Indian Attack" },
  { moves: ['b1c3', 'd7d5'], name: 'Dunst Opening' },
  { moves: ['e2e4'], name: "King's Pawn Game" },
  { moves: ['d2d4'], name: "Queen's Pawn Game" },
];

/** The longest named line that the game follows from its first move. */
export function openingNameFor(moves: string[]): string | null {
  let best: NamedOpening | null = null;
  for (const line of NAMED_OPENINGS) {
    if (line.moves.length > moves.length) continue;
    if (!line.moves.every((move, index) => moves[index] === move)) continue;
    if (!best || line.moves.length > best.moves.length) best = line;
  }
  return best?.name ?? null;
}
