import {
  BISHOP,
  BISHOP_OFFSETS,
  BLACK,
  CASTLE_BK,
  CASTLE_BQ,
  CASTLE_WK,
  CASTLE_WQ,
  Color,
  FLAG_CAPTURE,
  FLAG_CASTLE,
  FLAG_DOUBLE,
  FLAG_EP,
  FLAG_PROMO,
  INFINITY,
  KING,
  KING_OFFSETS,
  KNIGHT,
  KNIGHT_OFFSETS,
  Move,
  PAWN,
  PIECE_LETTERS,
  QUEEN,
  ROOK,
  ROOK_OFFSETS,
  SQUARE_A1,
  SQUARE_A8,
  SQUARE_H1,
  SQUARE_H8,
  START_FEN,
  WHITE,
  ZOBRIST_CASTLING,
  ZOBRIST_EP,
  ZOBRIST_PIECE,
  ZOBRIST_TURN,
  fileOf,
  moveToUci,
  onBoard,
  parseSquare,
  pieceColor,
  pieceOf,
  pieceType,
  rankOf,
  sq,
  squareName,
} from './constants';

export interface Undo {
  move: Move;
  captured: number;
  capturedSquare: number;
  castling: number;
  ep: number;
  halfmove: number;
  fullmove: number;
  hash: number;
  kings: [number, number];
}

export interface HistoryEntry {
  san: string;
  uci: string;
  move: Move;
  fen: string;
  hash: number;
}

const PROMO_PIECES = [QUEEN, ROOK, BISHOP, KNIGHT];

export class Position {
  board: Uint8Array;
  turn: Color;
  castling: number;
  ep: number;
  halfmove: number;
  fullmove: number;
  kings: [number, number];
  hash: number;

  constructor(fen: string = START_FEN) {
    this.board = new Uint8Array(128);
    this.turn = WHITE;
    this.castling = 0;
    this.ep = -1;
    this.halfmove = 0;
    this.fullmove = 1;
    this.kings = [4, 116];
    this.hash = 0;
    this.loadFen(fen);
  }

  loadFen(fen: string): this {
    const parts = fen.trim().split(/\s+/);
    const placement = parts[0];
    this.board = new Uint8Array(128);
    this.kings = [-1, -1];
    let rank = 7;
    let file = 0;
    for (const ch of placement) {
      if (ch === '/') {
        rank -= 1;
        file = 0;
        continue;
      }
      if (/\d/.test(ch)) {
        file += Number(ch);
        continue;
      }
      const color: Color = ch === ch.toUpperCase() ? WHITE : BLACK;
      const type = PIECE_LETTERS.indexOf(ch.toLowerCase() as (typeof PIECE_LETTERS)[number]);
      if (type <= 0) throw new Error(`Bad FEN placement: ${placement}`);
      const square = sq(file, rank);
      const piece = pieceOf(type, color);
      this.board[square] = piece;
      if (type === KING) this.kings[color] = square;
      file += 1;
    }
    this.turn = (parts[1] === 'b' ? BLACK : WHITE) as Color;
    this.castling = 0;
    if ((parts[2] ?? '-').includes('K')) this.castling |= CASTLE_WK;
    if ((parts[2] ?? '-').includes('Q')) this.castling |= CASTLE_WQ;
    if ((parts[2] ?? '-').includes('k')) this.castling |= CASTLE_BK;
    if ((parts[2] ?? '-').includes('q')) this.castling |= CASTLE_BQ;
    this.ep = parts[3] && parts[3] !== '-' ? parseSquare(parts[3]) : -1;
    this.halfmove = parts[4] ? Number(parts[4]) : 0;
    this.fullmove = parts[5] ? Number(parts[5]) : 1;
    this.hash = this.computeHash();
    return this;
  }

  computeHash(): number {
    let hash = 0;
    for (let s = 0; s < 128; s += 1) {
      if (s & 0x88) continue;
      const piece = this.board[s];
      if (piece) hash ^= ZOBRIST_PIECE[piece][s];
    }
    if (this.turn === BLACK) hash ^= ZOBRIST_TURN;
    hash ^= ZOBRIST_CASTLING[this.castling & 15];
    if (this.ep >= 0) hash ^= ZOBRIST_EP[fileOf(this.ep)];
    return hash >>> 0;
  }

  fen(): string {
    let placement = '';
    for (let rank = 7; rank >= 0; rank -= 1) {
      let empty = 0;
      for (let file = 0; file < 8; file += 1) {
        const piece = this.board[sq(file, rank)];
        if (!piece) {
          empty += 1;
          continue;
        }
        if (empty) {
          placement += empty;
          empty = 0;
        }
        const letter = PIECE_LETTERS[pieceType(piece)];
        placement += pieceColor(piece) === WHITE ? letter.toUpperCase() : letter;
      }
      if (empty) placement += empty;
      if (rank > 0) placement += '/';
    }
    let rights = '';
    if (this.castling & CASTLE_WK) rights += 'K';
    if (this.castling & CASTLE_WQ) rights += 'Q';
    if (this.castling & CASTLE_BK) rights += 'k';
    if (this.castling & CASTLE_BQ) rights += 'q';
    return `${placement} ${this.turn === WHITE ? 'w' : 'b'} ${rights || '-'} ${
      this.ep >= 0 ? squareName(this.ep) : '-'
    } ${this.halfmove} ${this.fullmove}`;
  }

  clone(): Position {
    const copy = new Position(this.fen());
    return copy;
  }

  /** Is `square` attacked by any piece of `by`? */
  isAttacked(square: number, by: Color): boolean {
    const board = this.board;

    // Pawns: a white pawn attacking `square` sits one rank below it.
    const pawnSourceRank = by === WHITE ? square - 16 : square + 16;
    if (onBoard(pawnSourceRank)) {
      for (const delta of [-1, 1]) {
        const source = pawnSourceRank + delta;
        if (onBoard(source) && board[source] === pieceOf(PAWN, by)) return true;
      }
    }

    for (const offset of KNIGHT_OFFSETS) {
      const target = square + offset;
      if (onBoard(target) && board[target] === pieceOf(KNIGHT, by)) return true;
    }

    for (const offset of KING_OFFSETS) {
      const target = square + offset;
      if (onBoard(target) && board[target] === pieceOf(KING, by)) return true;
    }

    for (const offset of BISHOP_OFFSETS) {
      let target = square + offset;
      while (onBoard(target)) {
        const piece = board[target];
        if (piece) {
          if (pieceColor(piece) === by) {
            const type = pieceType(piece);
            if (type === BISHOP || type === QUEEN) return true;
          }
          break;
        }
        target += offset;
      }
    }

    for (const offset of ROOK_OFFSETS) {
      let target = square + offset;
      while (onBoard(target)) {
        const piece = board[target];
        if (piece) {
          if (pieceColor(piece) === by) {
            const type = pieceType(piece);
            if (type === ROOK || type === QUEEN) return true;
          }
          break;
        }
        target += offset;
      }
    }

    return false;
  }

  inCheck(color: Color = this.turn): boolean {
    const king = this.kings[color];
    return king >= 0 && this.isAttacked(king, (color ^ 1) as Color);
  }

  generateMoves(): Move[] {
    const moves: Move[] = [];
    const board = this.board;
    const us = this.turn;
    const them = (us ^ 1) as Color;

    const add = (from: number, to: number, flags: number, promo = 0) => {
      moves.push({ from, to, promo, flags });
    };

    for (let from = 0; from < 128; from += 1) {
      if (from & 0x88) continue;
      const piece = board[from];
      if (!piece || pieceColor(piece) !== us) continue;
      const type = pieceType(piece);

      if (type === PAWN) {
        const direction = us === WHITE ? 16 : -16;
        const startRank = us === WHITE ? 1 : 6;
        const promotionRank = us === WHITE ? 7 : 0;
        const one = from + direction;
        if (onBoard(one) && !board[one]) {
          if (rankOf(one) === promotionRank) {
            for (const promo of PROMO_PIECES) add(from, one, FLAG_PROMO, promo);
          } else {
            add(from, one, 0);
            if (rankOf(from) === startRank) {
              const two = from + direction * 2;
              if (!board[two]) add(from, two, FLAG_DOUBLE);
            }
          }
        }
        for (const delta of [direction - 1, direction + 1]) {
          const to = from + delta;
          if (!onBoard(to)) continue;
          const target = board[to];
          if (target && pieceColor(target) === them) {
            if (rankOf(to) === promotionRank) {
              for (const promo of PROMO_PIECES) add(from, to, FLAG_CAPTURE | FLAG_PROMO, promo);
            } else {
              add(from, to, FLAG_CAPTURE);
            }
          } else if (!target && to === this.ep) {
            add(from, to, FLAG_EP | FLAG_CAPTURE);
          }
        }
        continue;
      }

      const offsets = type === KNIGHT ? KNIGHT_OFFSETS : type === KING ? KING_OFFSETS : ROOK_OFFSETS;
      const isSlider = type === BISHOP || type === ROOK || type === QUEEN;
      const dirs =
        type === BISHOP ? BISHOP_OFFSETS : type === ROOK ? ROOK_OFFSETS : type === QUEEN ? [...BISHOP_OFFSETS, ...ROOK_OFFSETS] : offsets;

      for (const offset of dirs) {
        let to = from + offset;
        while (onBoard(to)) {
          const target = board[to];
          if (!target) {
            add(from, to, 0);
          } else {
            if (pieceColor(target) === them) add(from, to, FLAG_CAPTURE);
            break;
          }
          if (!isSlider) break;
          to += offset;
        }
      }
    }

    // Castling
    if (us === WHITE) {
      if (this.castling & CASTLE_WK) {
        if (
          !board[5] &&
          !board[6] &&
          board[7] === pieceOf(ROOK, WHITE) &&
          this.kings[WHITE] === 4 &&
          !this.isAttacked(4, BLACK) &&
          !this.isAttacked(5, BLACK) &&
          !this.isAttacked(6, BLACK)
        ) {
          add(4, 6, FLAG_CASTLE);
        }
      }
      if (this.castling & CASTLE_WQ) {
        if (
          !board[3] &&
          !board[2] &&
          !board[1] &&
          board[0] === pieceOf(ROOK, WHITE) &&
          this.kings[WHITE] === 4 &&
          !this.isAttacked(4, BLACK) &&
          !this.isAttacked(3, BLACK) &&
          !this.isAttacked(2, BLACK)
        ) {
          add(4, 2, FLAG_CASTLE);
        }
      }
    } else {
      if (this.castling & CASTLE_BK) {
        if (
          !board[117] &&
          !board[118] &&
          board[119] === pieceOf(ROOK, BLACK) &&
          this.kings[BLACK] === 116 &&
          !this.isAttacked(116, WHITE) &&
          !this.isAttacked(117, WHITE) &&
          !this.isAttacked(118, WHITE)
        ) {
          add(116, 118, FLAG_CASTLE);
        }
      }
      if (this.castling & CASTLE_BQ) {
        if (
          !board[115] &&
          !board[114] &&
          !board[113] &&
          board[112] === pieceOf(ROOK, BLACK) &&
          this.kings[BLACK] === 116 &&
          !this.isAttacked(116, WHITE) &&
          !this.isAttacked(115, WHITE) &&
          !this.isAttacked(114, WHITE)
        ) {
          add(116, 114, FLAG_CASTLE);
        }
      }
    }

    return moves;
  }

  legalMoves(): Move[] {
    const legal: Move[] = [];
    const us = this.turn;
    const them = (us ^ 1) as Color;
    for (const move of this.generateMoves()) {
      const undo = this.makeMove(move);
      if (!this.isAttacked(this.kings[us], them)) legal.push(move);
      this.unmakeMove(undo);
    }
    return legal;
  }

  makeMove(move: Move): Undo {
    const undo: Undo = {
      move,
      captured: 0,
      capturedSquare: -1,
      castling: this.castling,
      ep: this.ep,
      halfmove: this.halfmove,
      fullmove: this.fullmove,
      hash: this.hash,
      kings: [this.kings[0], this.kings[1]],
    };

    const us = this.turn;
    const them = (us ^ 1) as Color;
    const board = this.board;
    const piece = board[move.from];
    if (!piece) throw new Error(`No piece on ${squareName(move.from)}`);

    if (this.ep >= 0) this.hash ^= ZOBRIST_EP[fileOf(this.ep)];
    this.hash ^= ZOBRIST_CASTLING[this.castling & 15];

    const isEp = (move.flags & FLAG_EP) !== 0;
    const capturedSquare = isEp ? move.to + (us === WHITE ? -16 : 16) : move.to;
    const captured = board[capturedSquare];
    undo.captured = captured;
    undo.capturedSquare = capturedSquare;

    if (captured) {
      this.hash ^= ZOBRIST_PIECE[captured][capturedSquare];
      board[capturedSquare] = 0;
    }

    this.hash ^= ZOBRIST_PIECE[piece][move.from];
    board[move.from] = 0;

    const placed = move.promo ? pieceOf(move.promo, us) : piece;
    board[move.to] = placed;
    this.hash ^= ZOBRIST_PIECE[placed][move.to];
    if (pieceType(piece) === KING) this.kings[us] = move.to;

    if (move.flags & FLAG_CASTLE) {
      const rookFrom = move.to > move.from ? move.to + 1 : move.to - 2;
      const rookTo = move.to > move.from ? move.to - 1 : move.to + 1;
      const rook = board[rookFrom];
      board[rookFrom] = 0;
      board[rookTo] = rook;
      this.hash ^= ZOBRIST_PIECE[rook][rookFrom];
      this.hash ^= ZOBRIST_PIECE[rook][rookTo];
    }

    let castling = this.castling;
    if (pieceType(piece) === KING) {
      castling &= us === WHITE ? ~(CASTLE_WK | CASTLE_WQ) : ~(CASTLE_BK | CASTLE_BQ);
    }
    if (move.from === SQUARE_A1 || move.to === SQUARE_A1) castling &= ~CASTLE_WQ;
    if (move.from === SQUARE_H1 || move.to === SQUARE_H1) castling &= ~CASTLE_WK;
    if (move.from === SQUARE_A8 || move.to === SQUARE_A8) castling &= ~CASTLE_BQ;
    if (move.from === SQUARE_H8 || move.to === SQUARE_H8) castling &= ~CASTLE_BK;
    this.castling = castling;
    this.hash ^= ZOBRIST_CASTLING[castling & 15];

    if (move.flags & FLAG_DOUBLE) {
      // A capturing pawn must stand beside the pawn's landing square.
      const left = move.to - 1;
      const right = move.to + 1;
      const enemyPawn = pieceOf(PAWN, them);
      if ((onBoard(left) && board[left] === enemyPawn) || (onBoard(right) && board[right] === enemyPawn)) {
        this.ep = (move.from + move.to) >> 1;
        this.hash ^= ZOBRIST_EP[fileOf(this.ep)];
      } else {
        this.ep = -1;
      }
    } else {
      this.ep = -1;
    }

    if (pieceType(piece) === PAWN || captured) this.halfmove = 0;
    else this.halfmove += 1;
    if (us === BLACK) this.fullmove += 1;

    this.turn = them;
    this.hash = (this.hash ^ ZOBRIST_TURN) >>> 0;
    return undo;
  }

  unmakeMove(undo: Undo): void {
    const move = undo.move;
    const us = (this.turn ^ 1) as Color;
    this.turn = us;
    const board = this.board;

    const placed = board[move.to];
    board[move.to] = 0;
    board[move.from] = move.promo ? pieceOf(PAWN, us) : placed;

    if (undo.captured) board[undo.capturedSquare] = undo.captured;

    if (move.flags & FLAG_CASTLE) {
      const rookFrom = move.to > move.from ? move.to + 1 : move.to - 2;
      const rookTo = move.to > move.from ? move.to - 1 : move.to + 1;
      board[rookFrom] = board[rookTo];
      board[rookTo] = 0;
    }

    this.castling = undo.castling;
    this.ep = undo.ep;
    this.halfmove = undo.halfmove;
    this.fullmove = undo.fullmove;
    this.hash = undo.hash;
    this.kings[0] = undo.kings[0];
    this.kings[1] = undo.kings[1];
  }

  findMove(from: number, to: number, promo = 0): Move | null {
    for (const move of this.legalMoves()) {
      if (move.from === from && move.to === to && (!move.promo || move.promo === promo)) return move;
    }
    return null;
  }

  moveFromUci(uci: string): Move | null {
    if (!uci || uci.length < 4) return null;
    const from = parseSquare(uci.slice(0, 2));
    const to = parseSquare(uci.slice(2, 4));
    const promo = uci.length > 4 ? PIECE_LETTERS.indexOf(uci[4] as (typeof PIECE_LETTERS)[number]) : 0;
    if (from < 0 || to < 0) return null;
    return this.findMove(from, to, promo);
  }

  /** Is this position a dead draw by material? */
  insufficientMaterial(): boolean {
    let pawns = 0;
    let rooks = 0;
    let queens = 0;
    let knights = 0;
    let bishops = 0;
    for (let s = 0; s < 128; s += 1) {
      if (s & 0x88) continue;
      const piece = this.board[s];
      if (!piece) continue;
      switch (pieceType(piece)) {
        case PAWN:
          pawns += 1;
          break;
        case ROOK:
          rooks += 1;
          break;
        case QUEEN:
          queens += 1;
          break;
        case KNIGHT:
          knights += 1;
          break;
        case BISHOP:
          bishops += 1;
          break;
        default:
          break;
      }
    }
    if (pawns || rooks || queens) return false;
    if (knights + bishops <= 1) return true;
    if (knights === 0 && bishops > 0) {
      // All bishops on the same colour complex.
      let color = -1;
      for (let s = 0; s < 128; s += 1) {
        if (s & 0x88) continue;
        const piece = this.board[s];
        if (piece && pieceType(piece) === BISHOP) {
          const complex = (fileOf(s) + rankOf(s)) & 1;
          if (color === -1) color = complex;
          else if (color !== complex) return false;
        }
      }
      return true;
    }
    return false;
  }

  /** Static estimate in centipawns from the side-to-move's point of view. */
  materialCount(): number {
    let total = 0;
    for (let s = 0; s < 128; s += 1) {
      if (s & 0x88) continue;
      const piece = this.board[s];
      if (!piece) continue;
      const value = [0, 1, 3, 3, 5, 9, 0][pieceType(piece)];
      total += pieceColor(piece) === WHITE ? value : -value;
    }
    return total;
  }

  perft(depth: number): number {
    if (depth === 0) return 1;
    let nodes = 0;
    for (const move of this.legalMoves()) {
      const undo = this.makeMove(move);
      nodes += this.perft(depth - 1);
      this.unmakeMove(undo);
    }
    return nodes;
  }
}

/* ------------------------------------------------------------------ */
/* SAN                                                                 */
/* ------------------------------------------------------------------ */

export function moveToSan(position: Position, move: Move): string {
  const piece = position.board[move.from];
  const type = pieceType(piece);
  const legal = position.legalMoves();

  let san: string;
  if (move.flags & FLAG_CASTLE) {
    san = move.to > move.from ? 'O-O' : 'O-O-O';
  } else if (type === PAWN) {
    const capture = (move.flags & FLAG_CAPTURE) !== 0;
    san = capture ? `${'abcdefgh'[fileOf(move.from)]}x${squareName(move.to)}` : squareName(move.to);
    if (move.promo) san += `=${PIECE_LETTERS[move.promo].toUpperCase()}`;
  } else {
    const letter = PIECE_LETTERS[type].toUpperCase();
    const rivals = legal.filter(
      (other) =>
        other.to === move.to &&
        other.from !== move.from &&
        pieceType(position.board[other.from]) === type &&
        pieceColor(position.board[other.from]) === pieceColor(piece),
    );
    let disambiguation = '';
    if (rivals.length) {
      const sameFile = rivals.some((other) => fileOf(other.from) === fileOf(move.from));
      const sameRank = rivals.some((other) => rankOf(other.from) === rankOf(move.from));
      if (!sameFile) disambiguation = 'abcdefgh'[fileOf(move.from)];
      else if (!sameRank) disambiguation = String(rankOf(move.from) + 1);
      else disambiguation = squareName(move.from);
    }
    san = `${letter}${disambiguation}${(move.flags & FLAG_CAPTURE) !== 0 ? 'x' : ''}${squareName(move.to)}`;
  }

  const undo = position.makeMove(move);
  const opponentInCheck = position.inCheck();
  const hasReplies = position.legalMoves().length > 0;
  position.unmakeMove(undo);

  if (opponentInCheck) san += hasReplies ? '+' : '#';
  return san;
}

/* ------------------------------------------------------------------ */
/* A small, self-contained PGN reader/writer                           */
/* ------------------------------------------------------------------ */

export interface PgnResult {
  result: '1-0' | '0-1' | '1/2-1/2' | '*';
  headers: Record<string, string>;
  startFen: string;
  moves: string[];
  finalFen: string;
  plys: number;
}

const SAN_TOKEN = /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=[QRBN])?)[+#]?$/;

export function parsePgn(text: string): PgnResult {
  const headers: Record<string, string> = {};
  const lines = text.replace(/\r/g, '').split('\n');
  let body = '';
  let inMoves = false;
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    if (!inMoves && trimmed.startsWith('[')) {
      const match = trimmed.match(/^\[(\w+)\s+"([^"]*)"\]$/);
      if (match) headers[match[1]] = match[2];
      continue;
    }
    inMoves = true;
    body += ` ${trimmed}`;
  }

  body = body
    .replace(/\{[^}]*\}/g, ' ')
    .replace(/;[^\n]*/g, ' ')
    .replace(/\$\d+/g, ' ')
    .replace(/\d+\.(\.\.)?/g, ' ')
    .replace(/\((?:[^()]|\([^()]*\))*\)/g, ' ');

  let result: PgnResult['result'] = '*';
  if (/\b1-0\b/.test(body)) result = '1-0';
  else if (/\b0-1\b/.test(body)) result = '0-1';
  else if (/\b1\/2-1\/2\b/.test(body)) result = '1/2-1/2';

  const tokens = body
    .replace(/\b1-0\b|\b0-1\b|\b1\/2-1\/2\b|\*/g, ' ')
    .split(/\s+/)
    .map((token) => token.trim())
    .filter((token) => token && token !== '...');

  const startFen = headers.FEN || START_FEN;
  const position = new Position(startFen);
  const moves: string[] = [];
  for (const token of tokens) {
    if (!SAN_TOKEN.test(token)) continue;
    let matched: Move | null = null;
    for (const move of position.legalMoves()) {
      if (moveToSan(position, move) === token) {
        matched = move;
        break;
      }
    }
    if (!matched) throw new Error(`Illegal or unreadable move in PGN: ${token}`);
    moves.push(moveToUci(matched));
    position.makeMove(matched);
  }

  return {
    result,
    headers,
    startFen,
    moves,
    finalFen: position.fen(),
    plys: moves.length,
  };
}

export function buildPgn(options: {
  startFen?: string;
  moves: string[];
  headers?: Record<string, string>;
  result?: PgnResult['result'];
}): string {
  const headers = options.headers ?? {};
  const result = options.result ?? '*';
  const startFen = options.startFen ?? START_FEN;
  const position = new Position(startFen);
  const order = ['Event', 'Site', 'Date', 'Round', 'White', 'Black', 'Result', 'FEN'];
  const merged: Record<string, string> = {
    Event: 'NOUGHTMATE',
    Site: 'Local browser',
    Date: new Date().toISOString().slice(0, 10),
    Round: '1',
    White: 'Player',
    Black: 'BottleNeckMaster',
    Result: result,
    ...headers,
  };

  let output = '';
  for (const key of order) {
    if (key === 'FEN' && startFen === START_FEN) continue;
    if (merged[key] != null) output += `[${key} "${merged[key]}"]\n`;
  }
  for (const [key, value] of Object.entries(merged)) {
    if (!order.includes(key)) output += `[${key} "${value}"]\n`;
  }
  output += '\n';

  const tokens: string[] = [];
  position.loadFen(startFen);
  options.moves.forEach((uci, index) => {
    const move = position.moveFromUci(uci);
    if (!move) throw new Error(`Illegal move while writing PGN: ${uci}`);
    const san = moveToSan(position, move);
    const moveNumber = Math.floor(index / 2) + Number(startFen.split(' ')[5] || 1);
    if (index % 2 === 0) tokens.push(`${moveNumber}.`);
    tokens.push(san);
    position.makeMove(move);
  });
  tokens.push(result);

  let line = '';
  for (const token of tokens) {
    if (line.length + token.length > 78) {
      output += `${line}\n`;
      line = '';
    }
    line += `${token} `;
  }
  if (line.trim()) output += line.trim();
  return `${output.trim()}\n`;
}

export { moveToUci, INFINITY };
