import { FEATURES, priorWeights, seedWeights } from '../src/engine/model';
import { playGame } from '../src/engine/training';
import { randomOpening } from '../src/engine/openings';

function mix(seedShare: number) {
  const s = seedWeights(), p = priorWeights();
  const out: any = { ...s };
  for (const f of FEATURES) {
    if (f.group !== 'Material') out[f.key] = Math.round(p[f.key] * seedShare);
  }
  return out;
}

for (const [label, weights] of [['materialOnly', seedWeights()], ['basic30', mix(0.3)], ['basic60', mix(0.6)]] as const) {
  for (const depth of [2, 3]) {
    let decisive = 0; const reasons = new Map<string, number>(); let plies = 0; let nodes = 0;
    for (let i = 0; i < 8; i++) {
      const g = playGame({
        white: { weights, depth, noiseCp: 30, nodeLimit: depth === 2 ? 7000 : 20000 },
        black: { weights, depth, noiseCp: 30, nodeLimit: depth === 2 ? 7000 : 20000 },
        opening: randomOpening(), maxPlies: 150,
      });
      if (g.decisive) decisive++;
      plies += g.plies; nodes += g.nodes;
      reasons.set(g.reason, (reasons.get(g.reason) ?? 0) + 1);
    }
    console.log(`${label} d${depth}: decisive ${decisive}/8 avgPlies ${(plies/8).toFixed(0)} avgNodes ${(nodes/8/1000).toFixed(0)}k`);
    console.log('   ', [...reasons.entries()].map(([r, n]) => `${n}x ${r}`).join(' | '));
  }
}
