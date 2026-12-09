import {
  BISHOP,
  BISHOP_OFFSETS,
  BLACK,
  Color,
  KING,
  KING_OFFSETS,
  KNIGHT,
  KNIGHT_OFFSETS,
  PAWN,
  QUEEN,
  QUEEN_OFFSETS,
  ROOK,
  ROOK_OFFSETS,
  WHITE,
  fileOf,
  onBoard,
  pieceColor,
  pieceType,
  rankOf,
  sq,
} from './constants';
import { Position } from './position';
import { FEATURE_COUNT, FEATURES, TEMPO, Weights, weightsVector } from './model';
import { KING_END, KING_MIDDLE, PIECE_SQUARE } from './tables';

export interface FeatureContribution {
  key: string;
  label: string;
  group: string;
  description: string;
  raw: number;
  weight: number;
  contribution: number;
}

interface SideFeatures {
  material: number[];
  pawnAdvance: number;
  centerPawns: number;
  doubled: number;
  isolated: number;
  passed: number;
  islands: number;
  mobility: number;
  kingShield: number;
  castled: number;
  bishopPair: number;
  rookOpen: number;
  rookSeventh: number;
  development: number;
  earlyQueen: number;
  connectedRooks: number;
  centralControl: number;
}

const MATERIAL_INDEX: Record<number, number> = {
  [PAWN]: 0,
  [KNIGHT]: 1,
  [BISHOP]: 2,
  [ROOK]: 3,
  [QUEEN]: 4,
};

const HOME_MINORS: Record<number, number[]> = {
  [WHITE]: [sq(1, 0), sq(6, 0), sq(2, 0), sq(5, 0)],
  1: [sq(1, 7), sq(6, 7), sq(2, 7), sq(5, 7)],
};

function sideFeatures(position: Position, color: Color): SideFeatures {
  const board = position.board;
  const forward = color === WHITE ? 16 : -16;
  const pawnRanks = [0, 0, 0, 0, 0, 0, 0, 0];
  const ownPawns: number[] = [];
  const enemyPawns: number[] = [];
  const material = [0, 0, 0, 0, 0];
  const kingSquare = position.kings[color];
  let knights = 0;
  let bishops = 0;
  let rooks = 0;
  let queens = 0;

  for (let s = 0; s < 128; s += 1) {
    if (s & 0x88) continue;
    const piece = board[s];
    if (!piece) continue;
    const owner = pieceColor(piece);
    const type = pieceType(piece);
    if (owner === color) {
      const index = MATERIAL_INDEX[type];
      if (index !== undefined) material[index] += 1;
      if (type === PAWN) {
        ownPawns.push(s);
        pawnRanks[fileOf(s)] += 1;
      } else if (type === KNIGHT) knights += 1;
      else if (type === BISHOP) bishops += 1;
      else if (type === ROOK) rooks += 1;
      else if (type === QUEEN) queens += 1;
    } else if (type === PAWN) {
      enemyPawns.push(s);
    }
  }

  let pawnAdvance = 0;
  let centerPawns = 0;
  let doubled = 0;
  let isolated = 0;
  let passed = 0;
  let mobilityPawns = 0;

  for (const pawn of ownPawns) {
    const file = fileOf(pawn);
    const rank = rankOf(pawn);
    const progress = color === WHITE ? rank : 7 - rank;
    pawnAdvance += progress;
    if ((file === 3 || file === 4) && (color === WHITE ? rank >= 3 : rank <= 4)) {
      centerPawns += 1;
    }
    if (pawnRanks[file] > 1) doubled += 1;
    const leftFile = file - 1;
    const rightFile = file + 1;
    if ((leftFile < 0 || pawnRanks[leftFile] === 0) && (rightFile > 7 || pawnRanks[rightFile] === 0)) {
      isolated += 1;
    }
    // Passed pawn: no enemy pawn on this or adjacent files ahead of it.
    let isPassed = true;
    for (const enemy of enemyPawns) {
      const enemyFile = fileOf(enemy);
      if (Math.abs(enemyFile - file) > 1) continue;
      const enemyRank = rankOf(enemy);
      if (color === WHITE ? enemyRank > rank : enemyRank < rank) {
        isPassed = false;
        break;
      }
    }
    if (isPassed) passed += Math.max(0, progress - 1);
    // Pawn mobility proxy: free push and possible diagonal captures.
    if (onBoard(pawn + forward) && !board[pawn + forward]) mobilityPawns += 1;
    for (const delta of [forward - 1, forward + 1]) {
      const target = pawn + delta;
      if (!onBoard(target)) continue;
      const occupant = board[target];
      if (occupant && pieceColor(occupant) !== color) mobilityPawns += 1;
    }
  }

  let islands = 0;
  for (let file = 0; file < 8; file += 1) {
    if (pawnRanks[file] > 0 && (file === 0 || pawnRanks[file - 1] === 0)) islands += 1;
  }

  // King safety
  const kingFile = fileOf(kingSquare);
  const kingRank = rankOf(kingSquare);
  let shield = 0;
  const shieldRank = color === WHITE ? kingRank + 1 : kingRank - 1;
  for (const file of [kingFile - 1, kingFile, kingFile + 1]) {
    if (file < 0 || file > 7) continue;
    for (const rank of [shieldRank, color === WHITE ? shieldRank + 1 : shieldRank - 1]) {
      if (rank < 0 || rank > 7) continue;
      const piece = board[sq(file, rank)];
      if (piece && pieceColor(piece) === color && pieceType(piece) === PAWN) {
        shield += 1;
        break;
      }
    }
  }
  const castled = (color === WHITE && (kingSquare === sq(6, 0) || kingSquare === sq(2, 0))) ||
    (color === BLACK && (kingSquare === sq(6, 7) || kingSquare === sq(2, 7)))
    ? 1
    : 0;

  // Rook files and 7th rank
  let rookOpen = 0;
  let rookSeventh = 0;
  let connectedRooks = 0;
  const rookSquares: number[] = [];
  for (let s = 0; s < 128; s += 1) {
    if (s & 0x88) continue;
    const piece = board[s];
    if (!piece || pieceColor(piece) !== color || pieceType(piece) !== ROOK) continue;
    rookSquares.push(s);
    const file = fileOf(s);
    let friendlyPawn = false;
    let anyPawn = false;
    for (let rank = 0; rank < 8; rank += 1) {
      const entry = board[sq(file, rank)];
      if (entry && pieceType(entry) === PAWN) {
        anyPawn = true;
        if (pieceColor(entry) === color) friendlyPawn = true;
      }
    }
    if (!anyPawn) rookOpen += 1;
    else if (!friendlyPawn) rookOpen += 0.5;
    const rank = rankOf(s);
    if ((color === WHITE && rank === 6) || (color === BLACK && rank === 1)) rookSeventh += 1;
  }
  if (rookSquares.length >= 2) {
    const [a, b] = rookSquares;
    if (fileOf(a) === fileOf(b)) {
      let blocked = false;
      const from = Math.min(rankOf(a), rankOf(b)) + 1;
      const to = Math.max(rankOf(a), rankOf(b));
      for (let rank = from; rank < to; rank += 1) if (board[sq(fileOf(a), rank)]) blocked = true;
      if (!blocked) connectedRooks = 1;
    } else if (rankOf(a) === rankOf(b)) {
      let blocked = false;
      const from = Math.min(fileOf(a), fileOf(b)) + 1;
      const to = Math.max(fileOf(a), fileOf(b));
      for (let file = from; file < to; file += 1) if (board[sq(file, rankOf(a))]) blocked = true;
      if (!blocked) connectedRooks = 1;
    }
  }

  // Development
  let minorsHome = 0;
  for (const home of HOME_MINORS[color]) {
    const piece = board[home];
    if (piece && pieceType(piece) !== PAWN && pieceColor(piece) === color) minorsHome += 1;
  }
  const developedMinors = 4 - minorsHome;
  let queenOnHome = false;
  const queenHome = color === WHITE ? sq(3, 0) : sq(3, 7);
  if (board[queenHome] && pieceType(board[queenHome]) === QUEEN) queenOnHome = true;
  const earlyQueen = !queenOnHome && queens > 0 && minorsHome >= 2 ? 1 : 0;

  // Mobility + central control (attack squares by pieces)
  let mobility = mobilityPawns;
  let centralControl = 0;
  const countCentral = (target: number) => {
    const file = target & 15;
    const rank = target >> 4;
    if ((file === 3 || file === 4) && (rank === 3 || rank === 4)) centralControl += 1;
  };

  for (let s = 0; s < 128; s += 1) {
    if (s & 0x88) continue;
    const piece = board[s];
    if (!piece || pieceColor(piece) !== color) continue;
    const type = pieceType(piece);
    if (type === PAWN || type === KING) continue;
    const dirs =
      type === KNIGHT
        ? KNIGHT_OFFSETS
        : type === BISHOP
          ? BISHOP_OFFSETS
          : type === ROOK
            ? ROOK_OFFSETS
            : QUEEN_OFFSETS;
    const slider = type === BISHOP || type === ROOK || type === QUEEN;
    for (const offset of dirs) {
      let target = s + offset;
      while (onBoard(target)) {
        const occupant = board[target];
        if (occupant) {
          if (pieceColor(occupant) !== color) {
            mobility += 0.5;
            countCentral(target);
          }
          break;
        }
        mobility += 1;
        countCentral(target);
        if (!slider) break;
        target += offset;
      }
    }
  }

  return {
    material,
    pawnAdvance,
    centerPawns,
    doubled,
    isolated,
    passed,
    islands,
    mobility,
    kingShield: shield,
    castled,
    bishopPair: bishops >= 2 ? 1 : 0,
    rookOpen,
    rookSeventh,
    development: developedMinors,
    earlyQueen,
    connectedRooks,
    centralControl,
  };
}

/** How far into the endgame the position is, 0 = opening, 1 = bare board. */
function endgameBlend(position: Position): number {
  let majors = 0;
  for (let square = 0; square < 128; square += 1) {
    if (square & 0x88) continue;
    const piece = position.board[square];
    if (!piece) continue;
    const type = pieceType(piece);
    if (type === QUEEN) majors += 4;
    else if (type === ROOK) majors += 2;
    else if (type === BISHOP || type === KNIGHT) majors += 1;
  }
  return Math.max(0, Math.min(1, (14 - majors) / 10));
}

/** Fixed piece-placement score for one side, in centipawns. */
export function placementFor(position: Position, color: Color): number {
  const endgame = endgameBlend(position);
  let total = 0;
  for (let square = 0; square < 128; square += 1) {
    if (square & 0x88) continue;
    const piece = position.board[square];
    if (!piece || pieceColor(piece) !== color) continue;
    const type = pieceType(piece);
    const file = square & 15;
    const rank = square >> 4;
    const index = color === 0 ? rank * 8 + file : (7 - rank) * 8 + file;
    if (type === KING) {
      total += KING_MIDDLE[index] * (1 - endgame) + KING_END[index] * endgame;
    } else {
      const table = PIECE_SQUARE[type];
      if (table) total += table[index];
    }
  }
  return Math.round(total);
}

/** White-minus-Black feature vector, already scaled per feature. */
export function extractFeatures(position: Position): Float64Array {
  const white = sideFeatures(position, WHITE);
  const black = sideFeatures(position, 1 as Color);
  const values = new Float64Array(FEATURE_COUNT);
  const set = (index: number, value: number) => {
    values[index] = value;
  };

  set(0, white.material[0] - black.material[0]);
  set(1, white.material[1] - black.material[1]);
  set(2, white.material[2] - black.material[2]);
  set(3, white.material[3] - black.material[3]);
  set(4, white.material[4] - black.material[4]);
  set(5, (white.pawnAdvance - black.pawnAdvance) * FEATURES[5].scale);
  set(6, white.centerPawns - black.centerPawns);
  set(7, white.doubled - black.doubled);
  set(8, white.isolated - black.isolated);
  set(9, (white.passed - black.passed) * FEATURES[9].scale);
  set(10, (white.islands - black.islands) * FEATURES[10].scale);
  set(11, (white.mobility - black.mobility) * FEATURES[11].scale);
  set(12, (white.kingShield - black.kingShield) * FEATURES[12].scale);
  set(13, white.castled - black.castled);
  set(14, white.bishopPair - black.bishopPair);
  set(15, (white.rookOpen - black.rookOpen) * FEATURES[15].scale);
  set(16, white.rookSeventh - black.rookSeventh);
  set(17, (white.development - black.development) * FEATURES[17].scale);
  set(18, white.earlyQueen - black.earlyQueen);
  set(19, (white.connectedRooks - black.connectedRooks) * FEATURES[19].scale);
  set(20, white.centralControl - black.centralControl);

  return values;
}

const vectorCache = new WeakMap<Weights, Float64Array>();

function vectorFor(weights: Weights): Float64Array {
  let vector = vectorCache.get(weights);
  if (!vector) {
    vector = weightsVector(weights);
    vectorCache.set(weights, vector);
  }
  return vector;
}

/** Centipawns from White's perspective. */
export function evaluateWhite(position: Position, weights: Weights): number {
  const features = extractFeatures(position);
  const vector = vectorFor(weights);
  let score = 0;
  for (let i = 0; i < FEATURE_COUNT; i += 1) score += vector[i] * features[i];
  // Fixed instincts sit under the learned weights: centre, development,
  // king cover and activity. They are explained as their own term.
  score += placementFor(position, WHITE) - placementFor(position, 1 as Color);
  score += position.turn === WHITE ? TEMPO : -TEMPO;
  return Math.round(score);
}

/** Centipawns from the side to move's perspective (search convention). */
export function evaluate(position: Position, weights: Weights): number {
  const white = evaluateWhite(position, weights);
  return position.turn === WHITE ? white : -white;
}

export function explainPosition(position: Position, weights: Weights): FeatureContribution[] {
  const features = extractFeatures(position);
  const placement = placementFor(position, WHITE) - placementFor(position, 1 as Color);
  const rows: FeatureContribution[] = FEATURES.map((spec, index) => {
    const weight = Number(weights[spec.key] ?? spec.seed);
    return {
      key: spec.key,
      label: spec.label,
      group: spec.group,
      description: spec.description,
      raw: features[index],
      weight,
      contribution: features[index] * weight,
    };
  });
  rows.push({
    key: 'placement',
    label: 'Piece placement',
    group: 'Activity',
    description: 'Where the pieces stand: centre, activity and king cover.',
    raw: placement,
    weight: 1,
    contribution: placement,
  });
  return rows.sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution));
}

/** Material balance in pawns, from White's perspective (for the eval bar). */
export function materialBalance(position: Position): number {
  return position.materialCount();
}
