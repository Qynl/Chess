/// <reference lib="webworker" />
import { Position } from '../engine/position';
import { search } from '../engine/search';
import { sanitizeWeights } from '../engine/model';
import { EngineRequest, EngineResponse } from '../lib/protocol';

self.onmessage = (event: MessageEvent<EngineRequest>) => {
  const request = event.data;
  let response: EngineResponse;
  try {
    const position = new Position(request.fen);
    const result = search(position, {
      depth: request.depth,
      weights: sanitizeWeights(request.weights),
      nodeLimit: request.nodeLimit,
      timeMs: request.timeMs,
      noiseCp: request.noiseCp ?? 0,
      exactRoot: request.exactRoot ?? true,
      wantSan: request.wantSan ?? true,
      history: request.history,
      maxCandidates: request.maxCandidates ?? 12,
    });
    response = { id: request.id, ok: true, result };
  } catch (error) {
    response = {
      id: request.id,
      ok: false,
      error: error instanceof Error ? error.message : String(error),
    };
  }
  (self as unknown as Worker).postMessage(response);
};

export {};
