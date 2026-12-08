/**
 * Does the loop actually learn? Trains a fresh model for a handful of
 * cycles and benchmarks it against the fixed anchor ladder.
 * Run with: npm run check:learning
 */
import { seedWeights, weightsL1Distance } from '../src/engine/model';
import {
  ANCHORS,
  depthForGeneration,
  noiseForGeneration,
  nodeLimitForDepth,
  runTrainingStep,
  runBenchmark,
} from '../src/engine/training';

const GENERATIONS = Number(process.env.GENS ?? 8);
const GAMES = Number(process.env.GAMES ?? 6);
const GATE_GAMES = Number(process.env.GATE_GAMES ?? 10);
const BENCH_GAMES = Number(process.env.BENCH_GAMES ?? 6);
const BENCH_EVERY = Number(process.env.BENCH_EVERY ?? 4);
const LEARN_RATE = Number(process.env.LR ?? 40);

function bench(weights: Record<string, number>, generation: number) {
  const depth = depthForGeneration(generation);
  return runBenchmark({
    weights,
    depth,
    noiseCp: noiseForGeneration(generation),
    gamesPerAnchor: BENCH_GAMES,
    nodeLimit: nodeLimitForDepth(depth),
  });
}

const t0 = Date.now();
let weights = seedWeights();
let generation = 0;
console.log('\nanchors:', ANCHORS.map((a) => `${a.name}=${a.rating}`).join(', '));
let elo = bench(weights, generation);
console.log(
  `gen 0   elo ${elo.rating} ±${elo.ci95}  [${elo.anchors
    .map((a) => `${a.id}:${a.score.toFixed(2)}`)
    .join(' ')}]  ${Date.now() - t0} ms`,
);

for (let step = 0; step < GENERATIONS; step += 1) {
  const trainingDepth = Math.max(2, Math.min(3, depthForGeneration(generation)));
  const result = runTrainingStep({
    weights,
    generation,
    games: GAMES,
    gateGames: GATE_GAMES,
    depth: trainingDepth,
    nodeLimit: nodeLimitForDepth(trainingDepth),
    learningRate: LEARN_RATE,
  });
  const before = weights;
  weights = result.weights;
  generation += 1;
  if (generation % BENCH_EVERY === 0 || step === GENERATIONS - 1) elo = bench(weights, generation);
  console.log(
    `gen ${String(generation).padStart(2)} ${result.promoted ? 'PROMOTED' : 'held    '} gate ${result.gate.score.toFixed(
      2,
    )} (${result.gate.wins}-${result.gate.draws}-${result.gate.losses}) decisive ${result.batch.decisive}/${result.batch.games} samples ${
      result.samples
    } loss ${result.loss.toFixed(3)} L1 ${weightsL1Distance(before, weights)} elo ${elo.rating} ±${elo.ci95}  ${
      Date.now() - t0
    } ms`,
  );
}

console.log(`\nfinal weights after ${generation} cycles:`);
for (const [key, value] of Object.entries(weights)) console.log(`  ${key.padEnd(18)} ${Number(value).toFixed(0)}`);
console.log(`total ${((Date.now() - t0) / 1000).toFixed(1)} s`);
