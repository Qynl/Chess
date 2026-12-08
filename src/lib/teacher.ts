/**
 * Optional Stockfish teacher.
 *
 * Stockfish is NOT bundled with NOUGHTMATE. If the user supplies a
 * single-file Stockfish JavaScript build, it can be used here for analysis.
 * The game engine never reads its output and works with it disabled.
 * Stockfish is GPL-3.0; a loaded build remains a separate GPL-3.0 work.
 */

export interface TeacherAnalysis {
  scoreCp: number | null;
  mateIn: number | null;
  bestMove: string | null;
  depth: number;
  pv: string;
}

export class Teacher {
  private worker: Worker;
  private ready = false;
  private initPromise: Promise<void> | null = null;
  private lineHandler: ((line: string) => void) | null = null;
  private errorHandler: ((error: Error) => void) | null = null;

  constructor(script: string) {
    const blob = new Blob([script], { type: 'text/javascript' });
    const url = URL.createObjectURL(blob);
    this.worker = new Worker(url);
    this.worker.onmessage = (event: MessageEvent) => {
      const data = event.data;
      const text = typeof data === 'string' ? data : String(data?.data ?? '');
      if (text && this.lineHandler) this.lineHandler(text);
    };
    this.worker.onerror = (event) => {
      this.errorHandler?.(new Error(event.message || 'The teacher worker failed to start'));
    };
  }

  private listen(handler: (line: string) => void): void {
    this.lineHandler = handler;
  }

  async initialize(): Promise<void> {
    if (this.ready) return;
    if (this.initPromise) return this.initPromise;
    this.initPromise = new Promise<void>((resolve, reject) => {
      const timeout = window.setTimeout(() => reject(new Error('The teacher did not answer the UCI handshake.')), 12000);
      this.errorHandler = (error) => {
        window.clearTimeout(timeout);
        reject(error);
      };
      this.listen((line) => {
        if (line.includes('uciok')) {
          window.clearTimeout(timeout);
          this.ready = true;
          this.worker.postMessage('setoption name Threads value 1');
          resolve();
        }
      });
      this.worker.postMessage('uci');
    });
    return this.initPromise;
  }

  async analyze(fen: string, depth = 12): Promise<TeacherAnalysis> {
    await this.initialize();
    return new Promise<TeacherAnalysis>((resolve, reject) => {
      let scoreCp: number | null = null;
      let mateIn: number | null = null;
      let bestMove: string | null = null;
      let reachedDepth = 0;
      let pv = '';
      const timeout = window.setTimeout(() => {
        this.lineHandler = null;
        reject(new Error('The teacher analysis timed out.'));
      }, 20000);
      this.listen((line) => {
        if (line.startsWith('info')) {
          const depthMatch = line.match(/\bdepth (\d+)/);
          if (depthMatch) reachedDepth = Number(depthMatch[1]);
          const cpMatch = line.match(/score cp (-?\d+)/);
          if (cpMatch) {
            scoreCp = Number(cpMatch[1]);
            mateIn = null;
          }
          const mateMatch = line.match(/score mate (-?\d+)/);
          if (mateMatch) {
            mateIn = Number(mateMatch[1]);
            scoreCp = null;
          }
          const pvMatch = line.match(/\bpv (.+)$/);
          if (pvMatch) pv = pvMatch[1];
        }
        if (line.startsWith('bestmove')) {
          window.clearTimeout(timeout);
          bestMove = line.split(/\s+/)[1] ?? null;
          this.lineHandler = null;
          resolve({ scoreCp, mateIn, bestMove, depth: reachedDepth, pv });
        }
      });
      this.worker.postMessage(`position fen ${fen}`);
      this.worker.postMessage(`go depth ${depth}`);
    });
  }

  dispose(): void {
    this.lineHandler = null;
    this.worker.terminate();
  }
}
