/**
 * Standalone build: exposes PROJECT ZERO to ordinary JavaScript.
 * The generated file is dependency-free and can run in a browser or Node.
 */
import { Position } from '../engine/position';
import { moveToSan } from '../engine/position';
import { search } from '../engine/search';
import { sanitizeWeights, seedWeights, Weights } from '../engine/model';
import { evaluateWhite } from '../engine/eval';
import { randomMove } from '../engine/search';

export interface StandaloneOptions {
  depth?: number;
  nodeLimit?: number;
  noiseCp?: number;
}

const api = {
  name: 'BottleNeckMaster',
  version: '1.0',
  codename: 'PROJECT ZERO',
  create(weights?: Weights) {
    const model = weights ? sanitizeWeights(weights) : seedWeights();
    return {
      model,
      bestMove(fen: string, options: StandaloneOptions = {}) {
        const result = search(new Position(fen), {
          depth: options.depth ?? 2,
          weights: model,
          nodeLimit: options.nodeLimit ?? 20000,
          noiseCp: options.noiseCp ?? 0,
          exactRoot: true,
          wantSan: true,
          maxCandidates: 8,
        });
        return {
          uci: result.bestUci,
          san: result.bestSan,
          scoreCp: result.score,
          depth: result.depth,
          nodes: result.nodes,
          pv: result.pv,
        };
      },
      legalMoves(fen: string) {
        return new Position(fen).legalMoves().map((move) => ({
          uci: `${'abcdefgh'[move.from & 15]}${(move.from >> 4) + 1}${'abcdefgh'[move.to & 15]}${(move.to >> 4) + 1}${
            move.promo ? ['', 'p', 'n', 'b', 'r', 'q', 'k'][move.promo] : ''
          }`,
        }));
      },
      evaluate(fen: string) {
        return evaluateWhite(new Position(fen), model);
      },
      san(fen: string, uci: string) {
        const position = new Position(fen);
        const move = position.moveFromUci(uci);
        return move ? moveToSan(position, move) : null;
      },
      randomMove(fen: string) {
        const move = randomMove(new Position(fen));
        return move ? `${'abcdefgh'[move.from & 15]}${(move.from >> 4) + 1}${'abcdefgh'[move.to & 15]}${(move.to >> 4) + 1}` : null;
      },
    };
  },
};

(globalThis as unknown as { NoughtmateEngine: typeof api }).NoughtmateEngine = api;
export default api;
