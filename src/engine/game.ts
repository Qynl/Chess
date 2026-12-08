import { FLAG_CASTLE, Move, moveToUci } from './constants';
import { HistoryEntry, Position, buildPgn, moveToSan } from './position';

export type GameResultCode = '1-0' | '0-1' | '1/2-1/2' | '*';

export interface GameStatus {
  over: boolean;
  code: GameResultCode;
  reason: string;
}

export class Game {
  position: Position;
  startFen: string;
  history: HistoryEntry[] = [];
  hashCounts = new Map<number, number>();
  initialHash: number;

  constructor(fen?: string) {
    this.position = new Position(fen);
    this.startFen = this.position.fen();
    this.initialHash = this.position.hash;
    this.hashCounts.set(this.position.hash, 1);
  }

  get turn() {
    return this.position.turn;
  }

  get inCheck(): boolean {
    return this.position.inCheck();
  }

  legalMoves(): Move[] {
    return this.position.legalMoves();
  }

  hashHistory(): number[] {
    const hashes: number[] = [];
    this.hashCounts.forEach((count, hash) => {
      for (let i = 0; i < count; i += 1) hashes.push(hash);
    });
    return hashes;
  }

  private pushHistory(entry: HistoryEntry) {
    this.history.push(entry);
    this.hashCounts.set(entry.hash, (this.hashCounts.get(entry.hash) ?? 0) + 1);
  }

  playMove(move: Move, withSan = true): HistoryEntry {
    const san = withSan ? moveToSan(this.position, move) : '';
    this.position.makeMove(move);
    const entry: HistoryEntry = {
      san,
      uci: moveToUci(move),
      move,
      fen: this.position.fen(),
      hash: this.position.hash,
    };
    this.pushHistory(entry);
    return entry;
  }

  playUci(uci: string): HistoryEntry | null {
    const move = this.position.moveFromUci(uci);
    if (!move) return null;
    return this.playMove(move);
  }

  playSan(san: string): HistoryEntry | null {
    for (const move of this.legalMoves()) {
      if (moveToSan(this.position, move) === san) return this.playMove(move);
    }
    return null;
  }

  undo(): HistoryEntry | null {
    const entry = this.history.pop();
    if (!entry) return null;
    const count = this.hashCounts.get(entry.hash) ?? 1;
    if (count <= 1) this.hashCounts.delete(entry.hash);
    else this.hashCounts.set(entry.hash, count - 1);
    // Rebuild the position from the start: cheap, and immune to unmake drift.
    const moves = this.history.map((item) => item.uci);
    this.position = new Position(this.startFen);
    this.hashCounts = new Map([[this.initialHash, 1]]);
    for (const uci of moves) {
      const move = this.position.moveFromUci(uci);
      if (!move) throw new Error(`Could not replay ${uci}`);
      const san = moveToSan(this.position, move);
      this.position.makeMove(move);
      this.history.push({
        san,
        uci,
        move,
        fen: this.position.fen(),
        hash: this.position.hash,
      });
      this.hashCounts.set(this.position.hash, (this.hashCounts.get(this.position.hash) ?? 0) + 1);
    }
    // Rebuild history from the recorded entries is unnecessary: the loop above rebuilt it.
    return entry;
  }

  status(): GameStatus {
    const legal = this.legalMoves();
    if (!legal.length) {
      if (this.position.inCheck()) {
        return this.turn === 0
          ? { over: true, code: '0-1', reason: 'Checkmate — Black wins' }
          : { over: true, code: '1-0', reason: 'Checkmate — White wins' };
      }
      return { over: true, code: '1/2-1/2', reason: 'Stalemate' };
    }
    if (this.position.halfmove >= 100) {
      return { over: true, code: '1/2-1/2', reason: 'Fifty-move rule' };
    }
    if (this.position.insufficientMaterial()) {
      return { over: true, code: '1/2-1/2', reason: 'Insufficient material' };
    }
    if ((this.hashCounts.get(this.position.hash) ?? 0) >= 3) {
      return { over: true, code: '1/2-1/2', reason: 'Threefold repetition' };
    }
    return { over: false, code: '*', reason: '' };
  }

  fen(): string {
    return this.position.fen();
  }

  pgn(headers: Record<string, string> = {}, result?: GameResultCode): string {
    const status = this.status();
    return buildPgn({
      startFen: this.startFen,
      moves: this.history.map((entry) => entry.uci),
      headers,
      result: result ?? status.code,
    });
  }

  /** Whose move it is, as a name. */
  turnName(): 'White' | 'Black' {
    return this.turn === 0 ? 'White' : 'Black';
  }

  pieceCount(): number {
    let count = 0;
    for (let square = 0; square < 128; square += 1) {
      if (square & 0x88) continue;
      if (this.position.board[square]) count += 1;
    }
    return count;
  }

  lastMove(): HistoryEntry | null {
    return this.history[this.history.length - 1] ?? null;
  }

  /** 0-based fullmove index of the next move. */
  moveNumber(): number {
    return this.position.fullmove;
  }

  isCastle(entry: HistoryEntry): boolean {
    return (entry.move.flags & FLAG_CASTLE) !== 0;
  }
}
