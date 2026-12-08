import { seedWeights } from '../src/engine/model';
import { match } from '../src/engine/training';

const weights = seedWeights();
const t = Date.now();
const result = match(
  { weights, depth: 3, noiseCp: 0, nodeLimit: 18000 },
  { weights, depth: 2, noiseCp: 0, nodeLimit: 18000 },
  { games: 16, maxPlies: 140, onGame: (i, r) => console.log(`game ${i}: ${r.outcome} (${r.moves.length} plies)`) },
);
console.log(`\ndepth3 vs depth2: score ${result.score.toFixed(2)} (${result.wins}-${result.draws}-${result.losses}) avg plies ${(result.plies/result.games).toFixed(0)} ${((Date.now()-t)/1000).toFixed(0)}s`);
