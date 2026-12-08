import { Game } from '../src/engine/game';
import { priorWeights } from '../src/engine/model';
import { ANCHORS, chooseMove } from '../src/engine/training';
import { moveToSan } from '../src/engine/position';
import { search } from '../src/engine/search';

const w = priorWeights();
const novice = { weights: ANCHORS[1].weights, depth: 1, noiseCp: 150, nodeLimit: 2000 };
for (let attempt = 0; attempt < 4; attempt++) {
  const game = new Game();
  const log: string[] = [];
  let blunderAt = -1;
  for (let ply = 0; ply < 160; ply++) {
    const st = game.status();
    if (st.over) break;
    const isModel = game.turn === 0; // model is White
    const before = game.position.materialCount();
    const player = isModel ? { weights: w, depth: 3, noiseCp: 8, nodeLimit: 40000 } : novice;
    const { move } = chooseMove(game, player as any);
    if (!move) break;
    const san = moveToSan(game.position, move);
    const evalBefore = search(game.position, { depth: 2, weights: w, nodeLimit: 8000 }).score;
    game.playMove(move, true);
    const after = game.position.materialCount();
    if (isModel) log.push(`${Math.floor(ply/2)+1}. ${san} [${evalBefore}] mat ${after}`);
    else if (before !== after) log.push(`   ... ${san} mat ${after}`);
  }
  const st = game.status();
  if (st.code === '0-1') {
    console.log('MODEL LOST:', st.reason, 'after', game.history.length, 'plies');
    console.log(log.join('\n'));
    break;
  }
  console.log(`attempt ${attempt}: ${st.code} ${st.reason} ${game.history.length} plies`);
}
