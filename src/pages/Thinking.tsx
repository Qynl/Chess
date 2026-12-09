import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { Board } from '../components/Board';
import { Badge, Button, Empty, Field, Panel, Segmented } from '../components/ui';
import { EvalBar } from '../components/charts';
import { engine } from '../lib/engineClient';
import { BOARD_THEMES } from '../lib/types';
import { START_FEN, QUEEN, pieceColor, parseSquare } from '../engine/constants';
import { Position, moveToSan } from '../engine/position';
import { explainPosition, evaluateWhite } from '../engine/eval';
import { FEATURES } from '../engine/model';
import { SearchResult } from '../engine/search';
import { buildGame, checkSquareFor, sanList } from '../lib/chess';
import { formatCp, formatDuration, formatNumber } from '../lib/format';
import { describePosition, describeSearch } from '../lib/insight';

interface HistoryStep {
  fen: string;
  san: string;
  uci: string;
}

export function Thinking() {
  const { activeProfile, games, settings } = useApp();
  const [fen, setFen] = useState(START_FEN);
  const [fenDraft, setFenDraft] = useState(START_FEN);
  const [history, setHistory] = useState<HistoryStep[]>([]);
  const [selected, setSelected] = useState<number | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [depth, setDepth] = useState<'1' | '2' | '3' | '4'>('3');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [previewFen, setPreviewFen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fenError, setFenError] = useState<string | null>(null);
  const tokenRef = useRef(0);

  const theme = BOARD_THEMES.find((entry) => entry.id === settings.boardTheme) ?? BOARD_THEMES[0];
  const shownFen = previewFen ?? fen;
  const weights = activeProfile?.weights ?? {};

  const position = useMemo(() => {
    try {
      return new Position(shownFen);
    } catch {
      return new Position(START_FEN);
    }
  }, [shownFen]);

  const rootPosition = useMemo(() => {
    try {
      return new Position(fen);
    } catch {
      return new Position(START_FEN);
    }
  }, [fen]);

  const story = useMemo(() => describePosition(shownFen, weights), [shownFen, weights]);
  const searchStory = useMemo(
    () => (result ? describeSearch(fen, result, weights) : null),
    [result, fen, weights],
  );
  const scoreWhite = useMemo(() => {
    try {
      return evaluateWhite(new Position(shownFen), weights);
    } catch {
      return 0;
    }
  }, [shownFen, weights]);

  const explanation = useMemo(() => {
    try {
      return explainPosition(position, weights);
    } catch {
      return [];
    }
  }, [position, weights]);

  // The model adds a fixed tempo bonus for the side to move. It is not a
  // learned feature, so explainPosition does not include it; reconcile the
  // exact static score with the feature terms so the table adds up.
  const tempoCp = Math.round(
    scoreWhite - explanation.reduce((sum, item) => sum + item.contribution, 0),
  );

  const groupTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of explanation) {
      totals.set(item.group, (totals.get(item.group) ?? 0) + item.contribution);
    }
    totals.set('Tempo', tempoCp);
    return [...totals.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  }, [explanation, tempoCp]);

  const quiet =
    explanation.length > 0 && explanation.every((item) => Math.abs(item.contribution) < 5) && Math.abs(scoreWhite) < 25;

  const pvSan = useMemo(() => (result ? sanList(fen, result.pv).map((entry) => entry.san) : []), [result, fen]);

  const targets = useMemo(() => {
    if (selected == null) return [];
    return rootPosition
      .legalMoves()
      .filter((move) => move.from === selected)
      .map((move) => ({
        square: move.to,
        capture: Boolean(rootPosition.board[move.to]) || (move.flags & 2) !== 0,
      }));
  }, [rootPosition, selected]);

  const lastMove = useMemo(() => {
    const last = history[history.length - 1];
    if (!last || last.uci.length < 4) return null;
    const from = parseSquare(last.uci.slice(0, 2));
    const to = parseSquare(last.uci.slice(2, 4));
    if (from < 0 || to < 0) return null;
    return { from, to };
  }, [history]);

  const analyse = useCallback(async () => {
    if (!activeProfile) return;
    const token = (tokenRef.current += 1);
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const analysis = await engine().think({
        fen,
        weights: activeProfile.weights,
        depth: Number(depth),
        nodeLimit: Number(depth) === 1 ? 6000 : Number(depth) === 2 ? 28_000 : Number(depth) === 3 ? 90_000 : 220_000,
        exactRoot: true,
        maxCandidates: 14,
        wantSan: true,
      });
      if (token === tokenRef.current) setResult(analysis);
    } catch (err) {
      if (token === tokenRef.current) setError(err instanceof Error ? err.message : 'The search failed');
    } finally {
      if (token === tokenRef.current) setBusy(false);
    }
  }, [activeProfile, depth, fen]);

  // The board is a live lab: every position change is read automatically.
  useEffect(() => {
    if (!activeProfile) return;
    const token = (tokenRef.current += 1);
    setBusy(true);
    setError(null);
    setResult(null);
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const analysis = await engine().think({
            fen,
            weights: activeProfile.weights,
            depth: Number(depth),
            nodeLimit:
              Number(depth) === 1
                ? 6000
                : Number(depth) === 2
                  ? 28_000
                  : Number(depth) === 3
                    ? 90_000
                    : 220_000,
            exactRoot: true,
            maxCandidates: 14,
            wantSan: true,
          });
          if (token === tokenRef.current) setResult(analysis);
        } catch (err) {
          if (token === tokenRef.current) {
            setError(err instanceof Error ? err.message : 'The search failed');
          }
        } finally {
          if (token === tokenRef.current) setBusy(false);
        }
      })();
    }, 180);
    return () => window.clearTimeout(timer);
  }, [fen, depth, activeProfile]);

  const applyMove = useCallback(
    (from: number, to: number, promo = 0) => {
      const current = new Position(fen);
      const candidates = current.legalMoves().filter((move) => move.from === from && move.to === to);
      if (!candidates.length) {
        setSelected(null);
        return;
      }
      const move =
        candidates.find((entry) => entry.promo === promo && (promo !== 0 || !entry.promo)) ??
        candidates.find((entry) => entry.promo === QUEEN) ??
        candidates[0];
      const san = moveToSan(current, move);
      const uci = `${'abcdefgh'[move.from & 15]}${(move.from >> 4) + 1}${'abcdefgh'[move.to & 15]}${
        (move.to >> 4) + 1
      }${move.promo ? ['', 'p', 'n', 'b', 'r', 'q', 'k'][move.promo] : ''}`;
      current.makeMove(move);
      setHistory((previous) => [...previous, { fen, san, uci }]);
      setFen(current.fen());
      setFenDraft(current.fen());
      setSelected(null);
      setPreviewFen(null);
    },
    [fen],
  );

  const handleSquare = (square: number) => {
    if (previewFen) return;
    if (selected != null) {
      const target = rootPosition.legalMoves().find((move) => move.from === selected && move.to === square);
      if (target) {
        applyMove(selected, square);
        return;
      }
    }
    const piece = rootPosition.board[square];
    if (piece && pieceColor(piece) === rootPosition.turn) setSelected(square);
    else setSelected(null);
  };

  const undo = () => {
    const last = history[history.length - 1];
    if (!last) return;
    tokenRef.current += 1;
    setFen(last.fen);
    setFenDraft(last.fen);
    setHistory((previous) => previous.slice(0, -1));
    setSelected(null);
    setPreviewFen(null);
    setResult(null);
    setBusy(false);
  };

  const reset = () => {
    tokenRef.current += 1;
    setFen(START_FEN);
    setFenDraft(START_FEN);
    setHistory([]);
    setSelected(null);
    setPreviewFen(null);
    setResult(null);
    setBusy(false);
    setError(null);
  };

  const loadFen = () => {
    try {
      const next = new Position(fenDraft.trim());
      const normalized = next.fen();
      setFen(normalized);
      setFenDraft(normalized);
      setHistory([]);
      setResult(null);
      setPreviewFen(null);
      setSelected(null);
      setFenError(null);
    } catch {
      setFenError('That FEN cannot be parsed. Include at least piece placement, side to move, castling and en passant.');
    }
  };

  const previewCandidate = (candidate: SearchResult['candidates'][number]) => {
    try {
      const start = new Position(fen);
      const move = start.legalMoves().find(
        (entry) => entry.from === candidate.move.from && entry.to === candidate.move.to && entry.promo === candidate.move.promo,
      );
      if (!move) return;
      start.makeMove(move);
      setPreviewFen(start.fen());
    } catch {
      setPreviewFen(null);
    }
  };

  const playBest = () => {
    if (!result?.bestMove) return;
    applyMove(result.bestMove.from, result.bestMove.to, result.bestMove.promo ?? 0);
  };

  const loadLastGame = () => {
    const game = games[0];
    if (!game) return;
    try {
      const built = buildGame(game.startFen, game.moves);
      const finalFen = built.fen();
      setFen(finalFen);
      setFenDraft(finalFen);
      setHistory([]);
      setResult(null);
      setPreviewFen(null);
      setSelected(null);
      setFenError(null);
    } catch {
      setFenError('That stored game could not be replayed.');
    }
  };

  if (!activeProfile) {
    return (
      <div className="page">
        <Empty title="No unit loaded">Create one in My AI.</Empty>
      </div>
    );
  }

  const turnName = rootPosition.turn === 0 ? 'White' : 'Black';
  const runnerUp = result?.candidates[1];
  const margin = result && runnerUp ? result.candidates[0].score - runnerUp.score : null;

  return (
    <div className="page thinking-page">
      <div className="thinking-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            INTERPRETABILITY · GENERATION {activeProfile.generation}
          </div>
          <h1 className="page-title">Inside the mind</h1>
          <p className="page-lede">
            Move either side’s pieces and the unit re-reads the position immediately. Every number below is a
            real term in its evaluation or a real result from its search — and every one is written out in
            plain language.
          </p>
        </div>
        <div className="thinking-actions">
          <Button variant="default" onClick={loadLastGame} disabled={!games.length}>
            Last game position
          </Button>
          <Button variant="primary" onClick={() => void analyse()} disabled={busy}>
            {busy ? 'Reading…' : 'Search again'}
          </Button>
        </div>
      </div>

      <div className="fen-bar">
        <Field label="Position" hint="FEN · edit it to test any legal position">
          <input
            value={fenDraft}
            onChange={(event) => setFenDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') loadFen();
            }}
            spellCheck={false}
            aria-label="FEN input"
          />
        </Field>
        <Button size="sm" onClick={loadFen}>
          Load
        </Button>
        <div className="depth-picker">
          <span className="field-label">Depth</span>
          <Segmented
            options={[
              { value: '1', label: '1' },
              { value: '2', label: '2' },
              { value: '3', label: '3' },
              { value: '4', label: '4' },
            ]}
            value={depth}
            onChange={setDepth}
            ariaLabel="Search depth"
          />
        </div>
      </div>
      {fenError && <div className="inline-error">{fenError}</div>}

      <div className="thinking-grid">
        <div className="thinking-left">
          <div className="board-with-eval large">
            <EvalBar cp={scoreWhite} orientation={flipped ? 'black' : 'white'} />
            <Board
              fen={shownFen}
              theme={theme}
              orientation={flipped ? 'black' : 'white'}
              coordinates={settings.coordinates}
              lastMove={previewFen ? null : lastMove}
              selected={selected}
              targets={targets}
              checkSquare={checkSquareFor(buildGame(shownFen, []))}
              onSquareClick={handleSquare}
              onMoveAttempt={applyMove}
              interactive={!previewFen}
              arrow={
                result?.bestMove && !previewFen
                  ? { from: result.bestMove.from, to: result.bestMove.to }
                  : null
              }
              ariaLabel="Free-play analysis board"
            />
          </div>
          <p className="board-story">
            {story.headline} {story.material}
          </p>
          <div className="board-caption">
            <span className="mono-label">STATIC EVALUATION</span>
            <strong>{formatCp(scoreWhite)}</strong>
            <span className="muted-cell">from White’s point of view</span>
            {previewFen ? (
              <>
                <Badge tone="accent">candidate preview</Badge>
                <Button size="sm" variant="ghost" onClick={() => setPreviewFen(null)}>
                  Back to root
                </Button>
              </>
            ) : (
              <>
                <span className="muted-cell">·</span>
                <span className="muted-cell">{turnName} to move</span>
              </>
            )}
          </div>

          <div className="thinking-board-controls">
            <Button size="sm" onClick={playBest} disabled={!result?.bestMove || busy || !!previewFen}>
              Play the unit’s move
            </Button>
            <Button size="sm" onClick={undo} disabled={!history.length}>
              Undo
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setFlipped((value) => !value)}>
              Flip
            </Button>
            <Button size="sm" variant="ghost" onClick={reset} disabled={fen === START_FEN && !history.length}>
              Reset
            </Button>
            <span className="thinking-edit-note">Drag pieces to explore. Promotions become queens.</span>
          </div>

          <Panel
            title="Candidate moves"
            meta={result ? `${result.depth} ply · ${formatNumber(result.nodes)} nodes · ${formatDuration(result.timeMs)}` : busy ? 'reading' : 'not run'}
            actions={<Badge tone="neutral">worker</Badge>}
          >
            {error && <div className="inline-error">{error}</div>}
            {busy ? (
              <div className="thinking-skeleton">
                <span />
                <span />
                <span />
              </div>
            ) : result ? (
              <>
                <div className="root-eval">
                  <div>
                    <span className="mono-label">BEST MOVE</span>
                    <strong>{result.bestSan || result.bestUci || '—'}</strong>
                  </div>
                  <div>
                    <span className="mono-label">SCORE</span>
                    <strong>{formatCp(result.score, result.mateIn)}</strong>
                  </div>
                  <div>
                    <span className="mono-label">BRANCHING</span>
                    <strong>{result.branching}</strong>
                  </div>
                  <div>
                    <span className="mono-label">MARGIN</span>
                    <strong>{margin != null ? `${(margin / 100).toFixed(2)}` : '—'}</strong>
                  </div>
                </div>
                <div className="candidate-table">
                  {result.candidates.map((candidate, index) => (
                    <button
                      key={candidate.uci}
                      className={`candidate-row ${index === 0 ? 'best' : ''}`}
                      onClick={() => previewCandidate(candidate)}
                      title={candidate.pvSan?.join(' ') ?? candidate.pv.join(' ')}
                    >
                      <span className="candidate-rank">{String(index + 1).padStart(2, '0')}</span>
                      <span className="candidate-san">{candidate.san || candidate.uci}</span>
                      <span className="candidate-pv">
                        {(candidate.pvSan ?? candidate.pv).slice(1, 5).join(' ')}
                      </span>
                      <span className="candidate-eval">{formatCp(candidate.score)}</span>
                    </button>
                  ))}
                </div>
                {pvSan.length > 0 && (
                  <div className="pv-line">
                    <span className="mono-label">PRINCIPAL VARIATION</span>
                    <p>{pvSan.join(' ')}</p>
                  </div>
                )}
                <p className="panel-note">
                  Click any candidate to see the position it creates. The evaluations are from the side to
                  move. The arrow on the board is the engine’s first choice.
                </p>
              </>
            ) : (
              <Empty title="Reading the position">
                The unit searches automatically. Use the depth control to ask for a longer look.
              </Empty>
            )}
          </Panel>
        </div>

        <div className="thinking-right">
          <Panel title="In plain words" meta="what the unit sees" actions={<Badge tone="accent">explained</Badge>}>
            <div className="explain-panel">
              <p className="explain-headline">{story.headline}</p>
              <p className="explain-sub">
                {story.material} {story.turn}
              </p>
              {story.factors.length > 0 && (
                <ul className="explain-factors">
                  {story.factors.map((factor, index) => (
                    <li key={index} className={factor.tone}>
                      {factor.text}
                    </li>
                  ))}
                </ul>
              )}
              {quiet && (
                <p className="explain-zero">
                  Every positional feature is level. The only edge is the {tempoCp > 0 ? '+' : ''}
                  {tempoCp} cp tempo bonus for the side to move. Make a move and the positional terms come
                  alive.
                </p>
              )}
              {searchStory && !previewFen && (
                <div className="explain-search">
                  <span className="mono-label">THE SEARCH</span>
                  <p className="explain-search-headline">{searchStory.headline}</p>
                  {searchStory.lines.slice(0, 4).map((line, index) => (
                    <p key={index}>{line}</p>
                  ))}
                </div>
              )}
            </div>
          </Panel>

          <Panel
            title="Evaluation breakdown"
            meta={`${activeProfile.name} · gen ${activeProfile.generation}`}
            actions={<Badge tone="accent">{explanation.length + 1} terms</Badge>}
          >
            <div className="group-totals">
              {groupTotals.map(([group, value]) => {
                const size =
                  value === 0 ? 0 : Math.max(2, Math.min(48, (Math.abs(value) / 500) * 48));
                return (
                  <div className="group-total" key={group}>
                    <span>{group}</span>
                    <div className="group-track">
                      <i
                        className={value >= 0 ? 'positive' : 'negative'}
                        style={{
                          width: `${size}%`,
                          left: value >= 0 ? '50%' : `${50 - size}%`,
                        }}
                      />
                      <span className="zero" />
                    </div>
                    <em>
                      {value > 0 ? '+' : ''}
                      {value.toFixed(0)} cp
                    </em>
                  </div>
                );
              })}
            </div>

            <div className="feature-list">
              {explanation.slice(0, 13).map((item) => {
                const feature = FEATURES.find((entry) => entry.key === item.key);
                const width = Math.min(100, (Math.abs(item.contribution) / 160) * 100);
                return (
                  <div className="feature-row" key={item.key}>
                    <div className="feature-copy">
                      <span className="feature-label">{item.label}</span>
                      <span className="feature-description">{item.description}</span>
                    </div>
                    <div className="feature-values">
                      <span className="feature-raw">
                        {item.raw > 0 ? '+' : ''}
                        {item.raw.toFixed(2)}
                      </span>
                      <span className="feature-weight">× {item.weight.toFixed(0)}</span>
                      <span className={`feature-contribution ${item.contribution >= 0 ? 'positive' : 'negative'}`}>
                        {item.contribution > 0 ? '+' : ''}
                        {item.contribution.toFixed(0)}
                      </span>
                    </div>
                    <span className="feature-meter">
                      <i
                        className={item.contribution >= 0 ? 'positive' : 'negative'}
                        style={{ width: `${width}%` }}
                      />
                    </span>
                    {feature && (
                      <span className="feature-range">
                        [{feature.min}, {feature.max}]
                      </span>
                    )}
                  </div>
                );
              })}
              <div className="feature-row tempo">
                <div className="feature-copy">
                  <span className="feature-label">Tempo</span>
                  <span className="feature-description">The side to move gets a small initiative bonus.</span>
                </div>
                <div className="feature-values">
                  <span className="feature-raw">
                    {tempoCp > 0 ? '+' : tempoCp < 0 ? '−' : ''}
                    {(Math.abs(tempoCp) / 10).toFixed(2)}
                  </span>
                  <span className="feature-weight">× 10</span>
                  <span className={`feature-contribution ${tempoCp >= 0 ? 'positive' : 'negative'}`}>
                    {tempoCp > 0 ? '+' : ''}
                    {tempoCp}
                  </span>
                </div>
                <span className="feature-meter">
                  <i
                    className={tempoCp >= 0 ? 'positive' : 'negative'}
                    style={{ width: `${Math.max(4, Math.min(100, (Math.abs(tempoCp) / 160) * 100))}%` }}
                  />
                </span>
                <span className="feature-range">fixed</span>
              </div>
            </div>
            <p className="panel-note">
              The model is a dot product over {FEATURES.length} learned features, plus a fixed piece-placement
              term and tempo. Every number here is the exact contribution to the evaluation, not a saliency
              approximation. Positive is good for White.
            </p>
          </Panel>

          <Panel title="How it decides" meta="Three steps, no mystery">
            <ol className="decision-steps">
              <li>
                <span>01</span>
                <div>
                  <strong>Read the position</strong>
                  <p>
                    {FEATURES.length} features, a fixed placement term and tempo become a static score of{' '}
                    <b>{formatCp(scoreWhite)}</b>.{' '}
                    {quiet
                      ? `Right now only the ${tempoCp > 0 ? '+' : ''}${tempoCp} cp tempo bonus separates the sides.`
                      : `The largest positional term is ${explanation[0]?.label.toLowerCase() ?? '—'}.`}
                  </p>
                </div>
              </li>
              <li>
                <span>02</span>
                <div>
                  <strong>Search ahead</strong>
                  <p>
                    {result
                      ? `${result.depth} ply, ${formatNumber(result.nodes)} nodes, ${result.branching} legal moves scored.`
                      : 'The search starts as soon as the position is read.'}
                  </p>
                </div>
              </li>
              <li>
                <span>03</span>
                <div>
                  <strong>Choose a move</strong>
                  <p>
                    {result
                      ? `${result.bestSan || result.bestUci} scores ${formatCp(result.score, result.mateIn)} from ${turnName}’s side. The next choice is ${
                          margin != null ? `${(margin / 100).toFixed(2)} pawns behind` : 'already far behind'
                        }.`
                      : 'No move has been chosen yet.'}
                  </p>
                </div>
              </li>
            </ol>
            <p className="panel-note">
              Search can see short tactics. The evaluation cannot see pawn colour complexes, coordination or
              long-term king danger. That is the honest ceiling of this model.
            </p>
          </Panel>

          <Panel title="Model card" meta="Read-only">
            <dl className="mini-stats">
              <div>
                <dt>Architecture</dt>
                <dd>Linear eval · negamax αβ</dd>
              </div>
              <div>
                <dt>Trained parameters</dt>
                <dd>{FEATURES.length}</dd>
              </div>
              <div>
                <dt>Play depth</dt>
                <dd>{activeProfile.depth} ply</dd>
              </div>
              <div>
                <dt>Play noise</dt>
                <dd>{activeProfile.noiseCp} cp</dd>
              </div>
              <div>
                <dt>Gate record</dt>
                <dd>
                  {activeProfile.history.filter((record) => record.promoted).length} / {activeProfile.history.length}
                </dd>
              </div>
              <div>
                <dt>Lab Elo</dt>
                <dd>{activeProfile.elo ? `${activeProfile.elo.rating} ±${activeProfile.elo.ci95}` : 'unmeasured'}</dd>
              </div>
            </dl>
          </Panel>
        </div>
      </div>
    </div>
  );
}
