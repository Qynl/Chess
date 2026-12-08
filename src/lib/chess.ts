import { Game } from '../engine/game';
import { START_FEN } from '../engine/constants';
import { GameStatus } from '../engine/game';
import { moveToSan } from '../engine/position';

export function buildGame(startFen: string, moves: string[]): Game {
  const game = new Game(startFen);
  for (const uci of moves) {
    if (!game.playUci(uci)) break;
  }
  return game;
}

export function positionAt(startFen: string, moves: string[], ply: number): Game {
  return buildGame(startFen, moves.slice(0, Math.max(0, Math.min(ply, moves.length))));
}

export function sanList(startFen: string, moves: string[]): { san: string; uci: string; fen: string }[] {
  const game = new Game(startFen);
  const output: { san: string; uci: string; fen: string }[] = [];
  for (const uci of moves) {
    const move = game.position.moveFromUci(uci);
    if (!move) break;
    output.push({ san: moveToSan(game.position, move), uci, fen: game.fen() });
    game.playMove(move);
  }
  return output;
}

export function evaluateGameStatus(game: Game): GameStatus {
  return game.status();
}

export function checkSquareFor(game: Game): number | null {
  if (!game.inCheck) return null;
  return game.position.kings[game.position.turn];
}

export function parseFenInput(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;
  if (trimmed.split(/\s+/).length >= 4) return trimmed;
  return null;
}

export { START_FEN };
