/// <reference lib="webworker" />
/**
 * Training runs here so the interface stays responsive.
 * The loop is real: self-play → outcome gradient → gating match → benchmark.
 */
import { Game } from '../engine/game';
import { Position } from '../engine/position';
import { extractFeatures } from '../engine/eval';
import { Weights, weightsL1Distance } from '../engine/model';
import {
  collectTrainingBatch,
  depthForGeneration,
  gateCandidate,
  learn,
  nodeLimitForDepth,
  runBenchmark,
} from '../engine/training';
import { ExperienceGame } from '../lib/types';
import {
  GenerationPayload,
  TrainerCommand,
  TrainerEvent,
  TrainerPhase,
} from '../lib/protocol';

let stopRequested = false;
let working = false;

function emit(event: TrainerEvent) {
  (self as unknown as Worker).postMessage(event);
}

function phase(phaseName: TrainerPhase, message: string, generation: number, game = 0, totalGames = 0) {
  emit({ type: 'phase', phase: phaseName, message, generation, game, totalGames });
}

function sleep(ms = 0): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function experienceSamples(games: ExperienceGame[]) {
  const samples = [];
  for (const record of games.slice(-24)) {
    try {
      const game = new Game(record.startFen);
      const positions = [];
      for (const uci of record.moves) {
        if (game.turn === record.aiSide) {
          positions.push({ f: extractFeatures(game.position), turn: game.turn, z: null as number | null });
        }
        if (!game.playUci(uci)) break;
      }
      const z = record.result === '1-0' ? 1 : record.result === '0-1' ? -1 : 0;
      for (const sample of positions) sample.z = z;
      samples.push(...positions);
    } catch {
      // A malformed imported game should never break training.
    }
  }
  return samples;
}

function nodeLimitFor(speed: 'fast' | 'balanced' | 'deep', depth: number): number {
  const base = nodeLimitForDepth(depth);
  if (speed === 'fast') return Math.max(1200, Math.round(base * 0.4));
  if (speed === 'deep') return Math.round(base * 2);
  return base;
}

function benchmarkFor(weights: Weights, generation: number, gamesPerAnchor: number, speed: 'fast' | 'balanced' | 'deep') {
  const depth = depthForGeneration(generation);
  phase('benchmark', 'Benchmark gauntlet running', generation);
  const elo = runBenchmark({
    weights,
    depth,
    noiseCp: 0,
    gamesPerAnchor,
    nodeLimit: nodeLimitFor(speed, depth),
  });
  emit({ type: 'benchmark', generation, elo });
  return elo;
}

async function runTraining(options: {
  weights: Weights;
  generation: number;
  games: number;
  gateGames: number;
  learningRate: number;
  benchmarkEvery: number;
  benchmarkGames: number;
  speed: 'fast' | 'balanced' | 'deep';
  experience: ExperienceGame[];
  benchmarkAtStart: boolean;
}) {
  let weights = options.weights;
  let generation = options.generation;
  const experience = experienceSamples(options.experience);

  if (options.benchmarkAtStart) {
    benchmarkFor(weights, generation, Math.max(2, Math.min(4, options.benchmarkGames)), options.speed);
    await sleep(30);
  }

  while (!stopRequested) {
    const depth = Math.max(1, Math.min(3, depthForGeneration(generation)));
    const nodeLimit = nodeLimitFor(options.speed, depth);
    const gateDepth = Math.max(2, Math.min(3, depth));

    phase('selfplay', `Self-play and sparring · generation ${generation}`, generation, 0, options.games);
    const batch = collectTrainingBatch({
      weights,
      depth,
      games: options.games,
      nodeLimit,
      maxPlies: 130,
      onGame: (info) => {
        emit({
          type: 'game',
          generation,
          index: info.index,
          total: options.games,
          outcome: info.outcome,
          decisive: info.decisive,
          reason: info.reason,
          plies: info.plies,
        });
      },
    });
    await sleep(10);
    if (stopRequested) break;

    phase('learning', 'Outcome gradient step', generation, options.games, options.games);
    const allSamples = [...batch.samples, ...experience];
    const learned = learn(weights, allSamples, options.learningRate);
    await sleep(10);
    if (stopRequested) break;

    phase('gating', `Gate: candidate vs generation ${generation}`, generation);
    const gate = gateCandidate(learned.weights, weights, {
      games: options.gateGames,
      depth: gateDepth,
      nodeLimit: nodeLimitFor(options.speed, gateDepth),
      maxPlies: 110,
      openingOffset: generation * 2 + 1,
    });
    await sleep(10);
    if (stopRequested) break;

    const promoted = gate.promoted;
    if (promoted) weights = learned.weights;
    generation += 1;

    const payload: GenerationPayload = {
      generation,
      promoted,
      weights,
      gate: {
        score: gate.score,
        games: gate.games,
        wins: gate.wins,
        draws: gate.draws,
        losses: gate.losses,
        required: gate.required,
        promoted,
      },
      loss: learned.loss,
      samples: learned.samples,
      decisiveGames: batch.decisive,
      games: batch.games,
      elapsedMs: batch.durationMs + gate.durationMs,
      note: promoted
        ? `Promoted after scoring ${(gate.score * 100).toFixed(0)}% in the gate.`
        : `Held at generation ${generation - 1}: candidate scored ${(gate.score * 100).toFixed(0)}%.`,
      lines: batch.lines.slice(0, 3),
      depth,
    };
    emit({ type: 'generation', payload });
    phase('selfplay', 'Preparing next generation', generation);

    const shouldBenchmark =
      options.benchmarkEvery > 0 &&
      (generation % options.benchmarkEvery === 0 || generation === 1);
    if (shouldBenchmark) {
      benchmarkFor(weights, generation, Math.max(2, options.benchmarkGames), options.speed);
    }
    await sleep(20);
  }

  working = false;
  phase('stopped', 'Training stopped', generation);
  emit({ type: 'stopped' });
}

self.onmessage = (event: MessageEvent<TrainerCommand>) => {
  const command = event.data;
  if (command.type === 'stop') {
    stopRequested = true;
    return;
  }
  if (command.type === 'benchmark') {
    if (working) return;
    working = true;
    try {
      phase('benchmark', 'Benchmark gauntlet running', command.generation);
      const depth = depthForGeneration(command.generation);
      const elo = runBenchmark({
        weights: command.weights,
        depth,
        noiseCp: 0,
        gamesPerAnchor: command.gamesPerAnchor,
        nodeLimit: nodeLimitFor(command.speed, depth),
      });
      emit({ type: 'benchmark', generation: command.generation, elo });
      phase('idle', 'Benchmark complete', command.generation);
    } catch (error) {
      emit({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
        generation: command.generation,
      });
    }
    working = false;
    return;
  }
  if (command.type === 'start') {
    if (working) return;
    working = true;
    stopRequested = false;
    runTraining({
      weights: command.weights,
      generation: command.generation,
      games: command.config.games,
      gateGames: command.config.gateGames,
      learningRate: command.config.learningRate,
      benchmarkEvery: command.config.benchmarkEvery,
      benchmarkGames: command.config.benchmarkGames,
      speed: command.config.speed,
      experience: command.experience,
      benchmarkAtStart: command.benchmark,
    }).catch((error) => {
      working = false;
      emit({
        type: 'error',
        message: error instanceof Error ? error.message : String(error),
        generation: command.generation,
      });
    });
  }
};

export {};
