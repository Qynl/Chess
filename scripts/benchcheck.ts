import { seedWeights, priorWeights } from '../src/engine/model';
import { ANCHORS, estimateElo, runBenchmark } from '../src/engine/training';

// MLE sanity: synthetic scores exactly matching a 1000 rating.
const synthetic = ANCHORS.map((a) => ({
  id: a.id, name: a.name, rating: a.rating, games: 10, wins: 0, draws: 0, losses: 0,
  score: 1 / (1 + Math.pow(10, (a.rating - 1000) / 400)),
}));
console.log('MLE sanity (expect ~1000):', estimateElo(synthetic));

for (const [label, weights, depth, noise] of [
  ['seed d3 n8', seedWeights(), 3, 8],
  ['seed d2 n25', seedWeights(), 2, 25],
  ['prior d2 n0', priorWeights(), 2, 0],
] as const) {
  const t = Date.now();
  const elo = runBenchmark({ weights, depth, noiseCp: noise, gamesPerAnchor: 6, nodeLimit: depth === 3 ? 40000 : 14000 });
  console.log(`${label}: elo ${elo.rating} ±${elo.ci95}`, elo.anchors.map((a) => `${a.id} ${a.score.toFixed(2)} (${a.wins}-${a.draws}-${a.losses})`).join(' | '), `${((Date.now()-t)/1000).toFixed(0)}s`);
}
