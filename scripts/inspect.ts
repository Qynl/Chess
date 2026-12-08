import { seedWeights } from '../src/engine/model';
import { Game } from '../src/engine/game';
import { chooseMove } from '../src/engine/training';
import { randomMove, search } from '../src/engine/search';

const weights = seedWeights();
const start = search(new Game().position, { depth: 3, weights, nodeLimit: 40000, wantSan: true });
console.log('startpos search:', start.bestUci, start.score, start.nodes, start.depth, 'candidates', start.candidates.slice(0,3).map(c => `${c.uci}:${c.score}`).join(' '), 'pv', start.pv.join(' '));

for (let g = 0; g < 3; g++) {
  const game = new Game();
  for (let ply = 0; ply < 130; ply++) {
    const status = game.status();
    if (status.over) { console.log(`game ${g}: ${status.code} ${status.reason} at ply ${ply}`); break; }
    const player = game.turn === 0
      ? { weights, depth: 3, noiseCp: 8, nodeLimit: 40000 }
      : { weights, depth: 0, noiseCp: 0, nodeLimit: 0, random: true };
    const { move, nodes } = chooseMove(game, player as any);
    if (!move) { console.log(`game ${g}: NO MOVE at ply ${ply}`, game.fen()); break; }
    game.playMove(move, false);
    if (ply < 24) process.stdout.write(`${move.from}-${move.to} `);
    if (ply === 129) console.log(`\ngame ${g}: reached ply limit, status ${JSON.stringify(status)} halfmove ${game.position.halfmove}`);
  }
  console.log('result:', game.status().code, game.status().reason, 'plies', game.history.length, 'pgn head', game.history.slice(0,10).map(h => h.uci).join(' '));
}
