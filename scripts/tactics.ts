import { Position } from '../src/engine/position';
import { search } from '../src/engine/search';
import { seedWeights } from '../src/engine/model';
import { Game } from '../src/engine/game';
import { chooseMove } from '../src/engine/training';

const w = seedWeights();
const cases: [string, string, string][] = [
  ['start', 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', ''],
  ['free queen', 'rnb1kbnr/pppp1ppp/8/4q3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 1', 'e4e5? no: capture e5'],
  ['hanging rook', 'r3k2r/8/8/8/8/8/8/R3K2R w KQkq - 0 1', 'a1xa8'],
  ['mate in 1', '6k1/5ppp/8/8/8/8/5PPP/R5K1 w - - 0 1', 'a1a8'],
];
for (const [name, fen, note] of cases) {
  const pos = new Position(fen);
  for (const depth of [1, 2, 3]) {
    const s = search(pos, { depth, weights: w, nodeLimit: 40000 });
    console.log(`${name} d${depth}: ${s.bestUci} (score ${s.score}, nodes ${s.nodes}, aborted ${s.aborted}, pv ${s.pv.join(' ')}) ${note}`);
  }
}

// One game vs the depth-1 noisy novice, with move log and material.
const anchors = (await import('../src/engine/training')).ANCHORS;
const game = new Game(['e2e4','c7c5'][0] ? undefined : undefined);
game.playUci('e2e4'); game.playUci('c7c5');
for (let ply = 0; ply < 80; ply++) {
  const st = game.status();
  if (st.over) { console.log('game over', st.code, st.reason, 'ply', ply); break; }
  const model = game.turn === 0 ? { weights: w, depth: 3, noiseCp: 8, nodeLimit: 40000 } : null;
  const opponent = game.turn === 1 ? { weights: anchors[1].weights, depth: 1, noiseCp: 150, nodeLimit: 2000 } : null;
  const { move, nodes } = chooseMove(game, (game.turn === 0 ? model : opponent) as any);
  if (!move) { console.log('no move'); break; }
  game.playMove(move, false);
  if (ply % 2 === 0) console.log(`move ${ply/2+1}. ${move.from}-${move.to} evalMaterial ${game.position.materialCount()} nodes ${nodes}`);
}
console.log('final', game.status(), 'material', game.position.materialCount(), game.fen());
