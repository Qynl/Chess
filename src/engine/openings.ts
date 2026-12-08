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
