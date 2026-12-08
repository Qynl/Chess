import { SearchResult } from '../engine/search';
import { Weights } from '../engine/model';
import { EngineRequest, EngineResponse } from './protocol';

interface Pending {
  resolve: (result: SearchResult) => void;
  reject: (error: Error) => void;
}

class EngineClient {
  private worker: Worker | null = null;
  private sequence = 0;
  private pending = new Map<number, Pending>();

  private ensureWorker(): Worker {
    if (this.worker) return this.worker;
    const worker = new Worker(new URL('../worker/engine.worker.ts', import.meta.url), {
      type: 'module',
    });
    worker.onmessage = (event: MessageEvent<EngineResponse>) => {
      const entry = this.pending.get(event.data.id);
      if (!entry) return;
      this.pending.delete(event.data.id);
      if (event.data.ok && event.data.result) entry.resolve(event.data.result);
      else entry.reject(new Error(event.data.error ?? 'Engine failed'));
    };
    worker.onerror = (event) => {
      const error = new Error(event.message || 'Engine worker crashed');
      this.pending.forEach((entry) => entry.reject(error));
      this.pending.clear();
      this.worker = null;
    };
    this.worker = worker;
    return worker;
  }

  think(options: {
    fen: string;
    weights: Weights;
    depth: number;
    nodeLimit?: number;
    noiseCp?: number;
    timeMs?: number;
    history?: number[];
    exactRoot?: boolean;
    maxCandidates?: number;
    wantSan?: boolean;
  }): Promise<SearchResult> {
    const worker = this.ensureWorker();
    this.sequence += 1;
    const id = this.sequence;
    const request: EngineRequest = {
      id,
      fen: options.fen,
      weights: options.weights,
      depth: options.depth,
      nodeLimit: options.nodeLimit,
      noiseCp: options.noiseCp,
      timeMs: options.timeMs,
      wantSan: options.wantSan ?? true,
      exactRoot: options.exactRoot ?? true,
      history: options.history,
      maxCandidates: options.maxCandidates ?? 12,
    };
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      worker.postMessage(request);
    });
  }

  cancelAll(): void {
    this.pending.forEach((entry) => entry.reject(new Error('Cancelled')));
    this.pending.clear();
  }
}

let client: EngineClient | null = null;

export function engine(): EngineClient {
  if (!client) client = new EngineClient();
  return client;
}

