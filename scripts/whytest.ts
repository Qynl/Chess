import { seedWeights, priorWeights } from '../src/engine/model';
import { ANCHORS, match } from '../src/engine/training';

const novice = { weights: ANCHORS[1].weights, depth: 1, noiseCp: 150, nodeLimit: 2000 };
for (const [name, weights] of [['seed', seedWeights()], ['prior', priorWeights()]] as const) {
  for (const depth of [2, 3]) {
    const r = match({ weights, depth, noiseCp: 8, nodeLimit: 40000 }, novice, { games: 8, maxPlies: 120 });
    console.log(`${name} d${depth} vs novice: ${r.score.toFixed(2)} (${r.wins}-${r.draws}-${r.losses})`);
  }
}
// Same weights, depth 3 vs depth 1, no noise.
const r = match(
  { weights: priorWeights(), depth: 3, noiseCp: 0, nodeLimit: 40000 },
  { weights: priorWeights(), depth: 1, noiseCp: 0, nodeLimit: 2000 },
  { games: 8, maxPlies: 120 },
);
console.log(`prior d3 vs prior d1: ${r.score.toFixed(2)} (${r.wins}-${r.draws}-${r.losses})`);
