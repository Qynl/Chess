import { Game } from '../src/engine/game';
import { priorWeights, seedWeights } from '../src/engine/model';
import { ANCHORS, chooseMove } from '../src/engine/training';
import { search } from '../src/engine/search';

const w = priorWeights();
const novice = { weights: ANCHORS[1].weights, depth: 1, noiseCp: 150, nodeLimit: 2000 };

for (let attempt = 0; attempt < 6; attempt++) {
  const game = new Game();
  let broke = false;
  for (let ply = 0; ply < 60; ply++) {
    const st = game.status();
    if (st.over) break;
    const isModel = game.turn === 0;
    const player = isModel ? { weights: w, depth: 3, noiseCp: 8, nodeLimit: 40000 } : novice;
    const fenBefore = game.fen();
    const legalBefore = game.legalMoves().length;
    const { move } = chooseMove(game, player as any);
    if (game.fen() !== fenBefore) {
      console.log('SEARCH MUTATED POSITION at ply', ply, 'model?', isModel);
      console.log(' before', fenBefore);
      console.log(' after ', game.fen());
      console.log(' last moves', game.history.slice(-8).map(h => h.uci).join(' '));
      broke = true; break;
    }
    if (!move) { console.log('NO MOVE at ply', ply, 'legalBefore', legalBefore, 'fen', game.fen()); broke = true; break; }
    game.playMove(move, true);
  }
  if (!broke) console.log(`attempt ${attempt}: completed ${game.history.length} plies, ${game.status().code}`);
  else break;
}
