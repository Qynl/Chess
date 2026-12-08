/**
 * PROJECT ZERO core constants.
 * Board is a 0x88 mailbox: 128 entries, low nibble = file, high nibble = rank.
 * Rank 0 is White's back rank. Squares with (square & 0x88) !== 0 are off-board.
 */

export const WHITE = 0;
export const BLACK = 1;
export type Color = 0 | 1;

export const PAWN = 1;
export const KNIGHT = 2;
export const BISHOP = 3;
export const ROOK = 4;
export const QUEEN = 5;
export const KING = 6;

export const PIECE_NAMES = ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'] as const;
export const PIECE_LETTERS = ['', 'p', 'n', 'b', 'r', 'q', 'k'] as const;

export const pieceOf = (type: number, color: Color): number => type | (color << 3);
export const pieceColor = (piece: number): Color => ((piece >> 3) & 1) as Color;
export const pieceType = (piece: number): number => piece & 7;

export const sq = (file: number, rank: number): number => rank * 16 + file;
export const fileOf = (square: number): number => square & 15;
export const rankOf = (square: number): number => square >> 4;
export const onBoard = (square: number): boolean => (square & 0x88) === 0;
export const squareName = (square: number): string =>
  onBoard(square) ? `${'abcdefgh'[fileOf(square)]}${rankOf(square) + 1}` : '??';
export const parseSquare = (name: string): number => {
  const file = 'abcdefgh'.indexOf(name[0]);
  const rank = Number(name[1]) - 1;
  if (file < 0 || !Number.isFinite(rank) || rank < 0 || rank > 7) return -1;
  return sq(file, rank);
};

/** Move flags */
export const FLAG_CAPTURE = 1;
export const FLAG_EP = 2;
export const FLAG_CASTLE = 4;
export const FLAG_DOUBLE = 8;
export const FLAG_PROMO = 16;

export interface Move {
  from: number;
  to: number;
  promo: number;
  flags: number;
}

export const moveToUci = (move: Move): string => {
  let text = squareName(move.from) + squareName(move.to);
  if (move.promo) text += PIECE_LETTERS[move.promo];
  return text;
};

export const SLIDING_DIRS: Record<number, number[]> = {
  [BISHOP]: [17, 15, -15, -17],
  [ROOK]: [16, 1, -1, -16],
  [QUEEN]: [17, 16, 15, 1, -1, -15, -16, -17],
  [KING]: [17, 16, 15, 1, -1, -15, -16, -17],
  [KNIGHT]: [33, 31, 18, 14, -14, -18, -31, -33],
};

export const KNIGHT_OFFSETS = SLIDING_DIRS[KNIGHT];
export const BISHOP_OFFSETS = SLIDING_DIRS[BISHOP];
export const ROOK_OFFSETS = SLIDING_DIRS[ROOK];
export const KING_OFFSETS = SLIDING_DIRS[KING];
export const QUEEN_OFFSETS = SLIDING_DIRS[QUEEN];

export const CASTLE_WK = 1;
export const CASTLE_WQ = 2;
export const CASTLE_BK = 4;
export const CASTLE_BQ = 8;

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export const SQUARE_H1 = 7;
export const SQUARE_A1 = 0;
export const SQUARE_H8 = 119;
export const SQUARE_A8 = 112;

export const MATE_SCORE = 100000;
export const INFINITY = 1_000_000;

/* ------------------------------------------------------------------ */
/* Zobrist keys — deterministic so a saved model always behaves alike. */
/* ------------------------------------------------------------------ */

function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}

const rng = mulberry32(0x5eed1234);

export const ZOBRIST_PIECE: number[][] = Array.from({ length: 15 }, () =>
  Array.from({ length: 128 }, () => rng()),
);
export const ZOBRIST_TURN = rng();
export const ZOBRIST_CASTLING: number[] = Array.from({ length: 16 }, () => rng());
export const ZOBRIST_EP: number[] = Array.from({ length: 8 }, () => rng());
