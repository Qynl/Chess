import React, { useMemo, useState } from 'react';
import { useApp } from '../state/AppContext';
import { Board } from '../components/Board';
import { Badge, Button, Empty, Field, Panel, Segmented } from '../components/ui';
import { EvalBar } from '../components/charts';
import { engine } from '../lib/engineClient';
import { BOARD_THEMES } from '../lib/types';
import { START_FEN } from '../engine/constants';
import { Position } from '../engine/position';
import { explainPosition, evaluateWhite } from '../engine/eval';
import { FEATURES } from '../engine/model';
import { SearchResult } from '../engine/search';
import { buildGame, sanList } from '../lib/chess';
import { formatCp, formatDuration, formatNumber } from '../lib/format';

export function Thinking() {
  const { activeProfile, games, settings } = useApp();
  const [fen, setFen] = useState(START_FEN);
  const [fenDraft, setFenDraft] = useState(START_FEN);
  const [depth, setDepth] = useState<'1' | '2' | '3'>('2');
  const [result, setResult] = useState<SearchResult | null>(null);
  const [previewFen, setPreviewFen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fenError, setFenError] = useState<string | null>(null);

  const theme = BOARD_THEMES.find((entry) => entry.id === settings.boardTheme) ?? BOARD_THEMES[0];
  const shownFen = previewFen ?? fen;
  const weights = activeProfile?.weights ?? {};

  const explanation = useMemo(() => {
    try {
      return explainPosition(new Position(shownFen), weights);
    } catch {
      return [];
    }
  }, [shownFen, weights]);

  const scoreWhite = useMemo(() => {
    try {
      return evaluateWhite(new Position(shownFen), weights);
    } catch {
      return 0;
    }
  }, [shownFen, weights]);

  const groupTotals = useMemo(() => {
    const totals = new Map<string, number>();
    for (const item of explanation) {
      totals.set(item.group, (totals.get(item.group) ?? 0) + item.contribution);
    }
    return [...totals.entries()].sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]));
  }, [explanation]);

  const pvSan = useMemo(() => (result ? sanList(fen, result.pv).map((entry) => entry.san) : []), [result, fen]);

  const analyse = async () => {
    if (!activeProfile) return;
    setBusy(true);
    setError(null);
    setResult(null);
    setPreviewFen(null);
    try {
      const analysis = await engine().think({
        fen,
        weights: activeProfile.weights,
        depth: Number(depth),
        nodeLimit: Number(depth) === 1 ? 6000 : Number(depth) === 2 ? 24_000 : 70_000,
        exactRoot: true,
        maxCandidates: 12,
        wantSan: true,
      });
      setResult(analysis);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The search failed');
    } finally {
      setBusy(false);
    }
  };

  const loadFen = () => {
    try {
      const position = new Position(fenDraft.trim());
      const normalized = position.fen();
      setFen(normalized);
      setFenDraft(normalized);
      setResult(null);
      setPreviewFen(null);
      setFenError(null);
    } catch {
      setFenError('That FEN cannot be parsed. Include at least piece placement, side to move, castling and en passant.');
    }
  };

  const previewCandidate = (candidate: { move: { from: number; to: number; promo: number } }) => {
    try {
      const position = new Position(fen);
      const move = position.legalMoves().find(
        (entry) => entry.from === candidate.move.from && entry.to === candidate.move.to && entry.promo === candidate.move.promo,
      );
      if (!move) return;
      position.makeMove(move);
      setPreviewFen(position.fen());
    } catch {
      setPreviewFen(null);
    }
  };

  const loadLastGame = () => {
    const game = games[0];
    if (!game) return;
    try {
      const built = buildGame(game.startFen, game.moves);
      const finalFen = built.fen();
      setFen(finalFen);
      setFenDraft(finalFen);
      setResult(null);
      setPreviewFen(null);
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

  return (
    <div className="page thinking-page">
      <div className="thinking-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            INTERPRETABILITY · GENERATION {activeProfile.generation}
          </div>
          <h1 className="page-title">Thinking</h1>
          <p className="page-lede">
            Look inside one search: candidate moves, the principal variation, and the exact weighted terms
            that produced the static evaluation. No hidden layers, no borrowed scores.
          </p>
        </div>
        <div className="thinking-actions">
          <Button variant="default" onClick={loadLastGame} disabled={!games.length}>
            Last game position
          </Button>
          <Button variant="primary" onClick={analyse} disabled={busy}>
            {busy ? 'Searching…' : 'Analyse position'}
          </Button>
        </div>
      </div>

      <div className="fen-bar">
        <Field label="FEN" hint="Paste any legal position">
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
            <EvalBar cp={scoreWhite} />
            <Board
              fen={shownFen}
              theme={theme}
              orientation="white"
              coordinates={settings.coordinates}
              arrow={
                result?.bestMove && !previewFen
                  ? { from: result.bestMove.from, to: result.bestMove.to }
                  : null
              }
            />
          </div>
          <div className="board-caption">
            <span className="mono-label">STATIC EVALUATION</span>
            <strong>{formatCp(scoreWhite)}</strong>
            <span className="muted-cell">from White’s point of view</span>
            {previewFen && (
              <Button size="sm" variant="ghost" onClick={() => setPreviewFen(null)}>
                Back to root
              </Button>
            )}
          </div>

          <Panel
            title="Search"
            meta={result ? `${result.depth} ply · ${formatNumber(result.nodes)} nodes · ${formatDuration(result.timeMs)}` : 'not run'}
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
                    <span className="mono-label">ABORTED</span>
                    <strong>{result.aborted ? 'yes' : 'no'}</strong>
                  </div>
                </div>
                <div className="candidate-table">
                  {result.candidates.map((candidate, index) => (
                    <button
                      key={candidate.uci}
                      className={`candidate-row ${index === 0 ? 'best' : ''}`}
                      onClick={() => previewCandidate(candidate)}
                    >
                      <span className="candidate-rank">{String(index + 1).padStart(2, '0')}</span>
                      <span className="candidate-san">{candidate.san || candidate.uci}</span>
                      <span className="candidate-pv">{candidate.pv.slice(0, 4).join(' ')}</span>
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
                  Click a candidate to inspect the position it creates. Evaluations are from the side to move
                  at the root.
                </p>
              </>
            ) : (
              <Empty title="Nothing searched yet">
                Run a search at depth 1–3 to see every candidate the unit considered.
              </Empty>
            )}
          </Panel>
        </div>

        <div className="thinking-right">
          <Panel
            title="Evaluation breakdown"
            meta={`${activeProfile.name} · gen ${activeProfile.generation}`}
            actions={<Badge tone="accent">{explanation.length} terms</Badge>}
          >
            <div className="group-totals">
              {groupTotals.map(([group, value]) => (
                <div className="group-total" key={group}>
                  <span>{group}</span>
                  <div className="group-track">
                    <i
                      className={value >= 0 ? 'positive' : 'negative'}
                      style={{
                        width: `${Math.min(48, (Math.abs(value) / 500) * 48)}%`,
                        left: value >= 0 ? '50%' : `${50 - Math.min(48, (Math.abs(value) / 500) * 48)}%`,
                      }}
                    />
                    <span className="zero" />
                  </div>
                  <em>{value > 0 ? '+' : ''}{value.toFixed(0)} cp</em>
                </div>
              ))}
            </div>

            <div className="feature-list">
              {explanation.slice(0, 13).map((item) => {
                const feature = FEATURES.find((entry) => entry.key === item.key);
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
                    {feature && (
                      <span className="feature-range">
                        [{feature.min}, {feature.max}]
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
            <p className="panel-note">
              The model is a single dot product over {FEATURES.length} features plus tempo. Every number here is
              the exact contribution to the evaluation, not a saliency approximation.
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
            <p className="panel-note">
              Search can see tactics; the evaluation cannot see pawn colour complexes, piece coordination or
              long-term king danger. That is the honest ceiling of this model.
            </p>
          </Panel>
        </div>
      </div>
    </div>
  );
}
