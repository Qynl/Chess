# NOUGHTMATE

**BottleNeckMaster 1.0 · PROJECT ZERO**

A local-first chess laboratory. Every visitor gets a personal chess engine that begins with almost no
knowledge, plays games, learns from the results, earns each new generation in a gate match, and can be
exported with its trained weights as a standalone model.

The site is fully static — no backend, no accounts, no cloud database, no paid APIs. The engine, the
training loop, the model and the games all live in the browser.

---

## Quick start

```bash
npm install
npm run dev          # http://localhost:3000
```

Build the production site:

```bash
npm run build        # builds the downloadable engine, typechecks, builds the app
npm run preview      # serves dist/ locally
```

`npm run build` writes the dependency-free engine bundle to `public/engine/noughtmate-engine.js`, then
bundles the React app into `dist/`.

### Verify the chess rules and the trainer

```bash
npm run check:engine     # perft + rules integrity checks
npm run check:learning   # a short end-to-end training/gate/benchmark run
```

The engine check covers the six standard perft positions, including Kiwipete (97,862 nodes at depth 3),
castling, en passant, promotions, SAN/PGN round-trips, hashing and terminal states.

---

## Deploy to GitHub Pages

A workflow is included at `.github/workflows/pages.yml`. It:

1. installs with `npm ci`,
2. runs the perft/rules suite,
3. derives the base path (`/repo-name/`, or `/` for a `<user>.github.io` repository),
4. builds and publishes `dist/` with GitHub Pages.

In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**, then push to
`main`. The Vite base path is controlled by `VITE_BASE`; local development uses `/`.

The same `dist/` folder works on any static host (Cloudflare Pages, Netlify, an S3 bucket). There is no
server-side code to deploy.

---

## What the AI actually is

### Evaluation

BottleNeckMaster is a linear model over **21 interpretable features**:

| Group | Features |
| --- | --- |
| Material | pawn, knight, bishop, rook, queen |
| Position | pawn advancement, central control, mobility, bishop pair |
| Structure | doubled pawns, isolated pawns, passed pawns, pawn islands |
| King | king safety, pawn shield, king activity |
| Development | developed minors, early queen penalty, castling |
| Tempo | side to move |

Each feature has a weight in centipawns. Generation 0 uses approximate material values plus **30%** of a
hand-written reference evaluation, which is enough to move pieces and understand captures but not much
else. Everything after that comes from games.

The evaluation is deliberately small and readable: every number in My AI can be changed by hand and
played immediately.

### Search

A from-scratch 0x88 engine:

- iterative-deepening negamax with alpha–beta,
- quiescence search over captures and promotions,
- transposition table with Zobrist hashing,
- killer/history-style move ordering and MVV-LVA captures,
- repetition and fifty-move awareness,
- exact root scoring so noisy move selection still ranks candidates correctly.

Search depth is intentionally low (`1` ply below generation 3, `2` below generation 9, `3` afterwards).
Move noise starts at 90 cp and falls to zero by generation 18. This is what makes early generations
beatable and gives learning something to fix.

### Learning

A training cycle:

1. **Sparring** — a mix of self-play, a fixed student opponent and a random mover.
2. **Labels** — only real results become lessons: checkmate, repetition, fifty-move and stalemate.
   Adjudicated benchmark/gate games are never used as training labels.
3. **Gradient** — each sampled position is regressed toward the game result with a logistic loss and
   recency weighting. Weights are updated in the browser, in a Web Worker.
4. **Gate** — the candidate plays the incumbent at equal depth. It must score **55%** to replace the
   current weights. A rejected candidate does not overwrite anything, but the generation counter still
   advances so the lineage remains honest.
5. **Checkpoint** — accepted or not, the generation record, gate score, loss and sample count are saved.

Training continues while the Training Lab tab is open. Nothing is scheduled in the cloud. Closing the
tab stops compute; the last saved model remains.

### Measured Elo, not a vibe

The lab rating is a maximum-likelihood Elo fit against four fixed, anchored opponents:

| Anchor | Rating | What it is |
| --- | --- | --- |
| Random mover | 300 | legal moves only |
| Novice | 550 | gen-0 values, 1 ply, heavy noise |
| Student | 850 | 2 ply, half the hand reference |
| Club player | 1150 | 2 ply, full hand reference |

Ratings come only from completed gauntlet games. A 95% confidence interval is reported, and an estimate
under 40 games is marked provisional. This is a **lab Elo**, useful for watching progress; it is not a
FIDE, USCF or Lichess rating.

Benchmarks and gate matches use material adjudication at the ply cap (a lead of 3.5 pawns or more is a
win) so long games terminate. Those adjudicated results are excluded from training.

### What this is not

- It is not a neural network and it will not approach Stockfish strength.
- The default gate is 10 games. That is enough to reject a bad candidate, not enough to detect a tiny
  improvement; a 60% score can be noise. Increase gate games in Settings if you want tighter decisions.
- Browsers throttle background tabs. Training speed depends on the device and on the tab staying awake.
- Browser storage can be evicted by the browser or the operating system. Export backups you care about.

---

## The application

Six views:

1. **Overview** — the unit's identity, generation dial, measured learning curve, gate record and recent
   games.
2. **Play** — human vs AI, AI vs AI, older generations, a random mover, or two humans. Undo, replay,
   PGN import/export, a shallow self-review with blunder detection, and the engine's candidate moves.
3. **Training Lab** — live phase, game progress, loss, candidate vs incumbent, benchmark, lineage,
   checkpoints and a real training log. Start/stop and a manual benchmark live here.
4. **Thinking** — search any legal FEN. Shows the root evaluation, candidate moves with principal
   variations, and the exact feature contributions that produced the score.
5. **My AI** — multiple units, rename, weight editor, model JSON download, standalone engine download,
   import, restore checkpoint, reset and delete.
6. **Settings** — board themes, motion, coordinates, training defaults, local data, optional Stockfish
   teacher and licences.

### Persistence

- **IndexedDB** (`noughtmate`): profiles/weights, checkpoints, games, training sessions, optional
  teacher source.
- **Local Storage** (`noughtmate.settings.v1`): active unit, board theme, training defaults, teacher
  preference. Only preferences — never model weights.

### Export and import

**Model file** (`.noughtmate.json`) contains the format/version, engine description, the 21 named
weights, generation, search settings, training statistics, lineage, Elo estimate and licence notes.
Importing it creates a new independent unit that can keep training from its recorded generation.

**Standalone engine** (`noughtmate-engine.js`) is a dependency-free IIFE. Together with a model file it
runs offline, with no Stockfish and no network:

```html
<script src="noughtmate-engine.js"></script>
<script>
  const model = await (await fetch('unit.noughtmate.json')).json();
  const engine = NoughtmateEngine.create(model.weights);

  const reply = engine.bestMove(fen, { depth: 2, nodeLimit: 20000, noiseCp: 0 });
  console.log(reply.uci, reply.san, reply.scoreCp, reply.pv);

  console.log(engine.evaluate(fen));
  console.log(engine.legalMoves(fen));
</script>
```

The app's **Download engine** button also writes a short README next to the bundle.

---

## Optional Stockfish teacher

Stockfish is **not bundled and never required**. In Settings you can load a single-file
`stockfish.js` build from your device; it is stored in IndexedDB and can be used for a second opinion on
the live position in Play. The unit's move comes from its own search and weights; the teacher's output is
never read by the engine.

Stockfish is GPL-3.0. A build you load remains a separate GPL-3.0 work. If you redistribute it with this
app you must comply with GPL-3.0 for that build and provide its corresponding source. The full licence
text ships at `/licenses/GPL-3.0.txt`.

There is no chess.com automation. Completed games can be imported as PGN.

---

## Architecture

```
src/
  engine/        0x88 rules, move generation, eval, search, model, training
  worker/        engine.worker.ts (moves/search), trainer.worker.ts (learning loop)
  lib/           IndexedDB, settings, profiles, PGN helpers, protocol, teacher
  state/         AppContext — profiles, workers, persistence, actions
  components/    Board, pieces, UI primitives, SVG charts
  pages/         Overview, Play, Training, Thinking, MyAI, Settings
  standalone/    offline engine entry (built to public/engine)
  styles/        design system
scripts/         perft/rules and learning verification
```

React 18 + TypeScript + Vite. No UI framework, no chart library, no chess library: the board, pieces,
charts and rules are implemented here. Fonts are self-hosted (`Space Grotesk`, `JetBrains Mono`).

All heavy work runs in Web Workers. WebAssembly is not used because the hot path is a small integer
alpha–beta search and a 21-weight dot product; a worker already keeps the interface responsive.

---

## Licences

- Application code: **MIT** (see `LICENSE`).
- Trained model parameters: **CC0-1.0** — the weights are yours.
- Space Grotesk and JetBrains Mono: **SIL OFL 1.1** (see `public/licenses/`).
- Stockfish: **GPL-3.0**, optional and not distributed (see `THIRD-PARTY-NOTICES.md`).
