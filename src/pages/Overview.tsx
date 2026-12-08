import React, { useMemo } from 'react';
import { useApp } from '../state/AppContext';
import { Button, Panel, Badge, Stat, Empty } from '../components/ui';
import { LineChart, Sparkline, GateBars } from '../components/charts';
import { formatDuration, formatNumber, relativeTime } from '../lib/format';
import { modelStage, FEATURES } from '../engine/model';
import { handoffGame } from '../lib/handoff';

export function Overview() {
  const { activeProfile, profiles, trainer, games, startTraining, settings } = useApp();

  const eloPoints = useMemo(() => {
    if (!activeProfile) return [];
    return activeProfile.history
      .filter((record) => record.elo)
      .map((record) => ({
        label: `G${record.generation}`,
        value: record.elo!.rating,
        meta: `±${record.elo!.ci95} · ${record.elo!.games} games`,
      }));
  }, [activeProfile]);

  const weightPeek = useMemo(() => {
    if (!activeProfile) return [];
    return [...FEATURES]
      .map((feature) => ({
        label: feature.label,
        value: Number(activeProfile.weights[feature.key] ?? 0),
      }))
      .sort((a, b) => Math.abs(b.value) - Math.abs(a.value))
      .slice(0, 5);
  }, [activeProfile]);

  if (!activeProfile) {
    return (
      <div className="page">
        <Empty title="No unit loaded">Create a unit in My AI to begin.</Empty>
      </div>
    );
  }

  const elo = activeProfile.elo;
  const latestGate = activeProfile.history[activeProfile.history.length - 1];
  const gateHistory = activeProfile.history.slice(-24).map((record) => ({
    generation: record.generation,
    score: record.gateScore,
    promoted: record.promoted,
    note: record.note,
  }));
  const recentGames = games.slice(0, 5);
  const generationProgress = activeProfile.generation % 3;

  return (
    <div className="page overview">
      <section className="hero">
        <div className="hero-copy">
          <div className="eyebrow">
            <span className="eyebrow-line" />
            PROJECT ZERO · {profiles.length} research unit{profiles.length === 1 ? '' : 's'} on this device
          </div>
          <h1>
            BottleNeckMaster <span className="hero-version">1.0</span>
          </h1>
          <p className="hero-lede">
            A chess mind that begins with almost nothing. It plays itself, loses, learns from the result and
            earns its next generation in a measured gate match. No accounts, no cloud, no borrowed engine.
          </p>
          <div className="hero-actions">
            <Button variant="primary" onClick={() => (trainer.running ? (window.location.hash = '#/training') : startTraining())}>
              {trainer.running ? 'Watch it train' : 'Start training'}
            </Button>
            <Button variant="default" onClick={() => (window.location.hash = '#/play')}>
              Play the unit
            </Button>
          </div>
          <div className="hero-foot">
            <span>
              <i className={`status-dot ${trainer.running ? 'live' : 'idle'}`} />
              {trainer.running ? trainer.message : 'Idle · model saved locally'}
            </span>
            <span>{formatDuration(activeProfile.stats.trainingMs)} of compute</span>
            <span>{activeProfile.stats.positionsLearned.toLocaleString()} positions</span>
          </div>
        </div>

        <div className="hero-instrument">
          <div className="instrument-head">
            <span className="mono-label">UNIT</span>
            <span className="mono-value">{activeProfile.name}</span>
            <Badge tone="accent">{modelStage(activeProfile.generation)}</Badge>
          </div>
          <div className="generation-dial">
            <svg viewBox="0 0 120 120" className="dial" aria-hidden="true">
              <circle cx="60" cy="60" r="52" className="dial-track" />
              <circle
                cx="60"
                cy="60"
                r="52"
                className="dial-fill"
                strokeDasharray={`${(generationProgress / 3) * 327} 327`}
                transform="rotate(-90 60 60)"
              />
              <circle cx="60" cy="60" r="42" className="dial-inner" />
            </svg>
            <div className="dial-readout">
              <span className="dial-number">{String(activeProfile.generation).padStart(2, '0')}</span>
              <span className="dial-label">generation</span>
            </div>
          </div>
          <dl className="instrument-grid">
            <div>
              <dt>Search depth</dt>
              <dd>{activeProfile.depth} ply</dd>
            </div>
            <div>
              <dt>Move noise</dt>
              <dd>{activeProfile.noiseCp} cp</dd>
            </div>
            <div>
              <dt>Parameters</dt>
              <dd>{FEATURES.length} weights</dd>
            </div>
            <div>
              <dt>Last gate</dt>
              <dd>{latestGate ? `${Math.round(latestGate.gateScore * 100)}%` : '—'}</dd>
            </div>
          </dl>
          <div className="instrument-weights">
            <span className="mono-label">STRONGEST TERMS</span>
            {weightPeek.map((item) => (
              <div key={item.label} className="peek-row">
                <span>{item.label}</span>
                <span className="peek-track">
                  <i style={{ width: `${Math.min(100, Math.abs(item.value) / 3)}%` }} />
                </span>
                <em>{item.value.toFixed(0)}</em>
              </div>
            ))}
          </div>
        </div>
      </section>

      <div className="stat-row">
        <Stat
          label="Lab Elo"
          value={elo ? elo.rating : '—'}
          note={
            elo
              ? `±${elo.ci95} · ${elo.games} benchmark games`
              : 'Run a benchmark to place this unit on the ladder'
          }
          tone="accent"
        />
        <Stat
          label="Training games"
          value={formatNumber(activeProfile.stats.trainingGames)}
          note={`${formatNumber(activeProfile.stats.decisiveGames)} carried a real result`}
        />
        <Stat
          label="Positions learned"
          value={formatNumber(activeProfile.stats.positionsLearned)}
          note="Every one came from a played game"
        />
        <Stat
          label="Generations"
          value={activeProfile.generation}
          note={`${activeProfile.history.filter((record) => record.promoted).length} promotions kept`}
        />
      </div>

      <div className="grid-main">
        <Panel
          title="Learning curve"
          meta="Measured, never modelled"
          actions={<span className="mono-hint">Elo from the fixed gauntlet</span>}
        >
          {eloPoints.length ? (
            <>
              <LineChart points={eloPoints} height={220} formatValue={(value) => `${Math.round(value)}`} />
              <div className="chart-legend">
                <span>
                  <i className="legend-dot accent" /> Lab Elo per benchmark
                </span>
                <span>
                  Latest <strong>{elo?.rating ?? '—'}</strong> ±{elo?.ci95 ?? 0}
                </span>
              </div>
            </>
          ) : (
            <Empty
              title="No benchmark yet"
              action={
                <Button size="sm" onClick={() => startTraining()}>
                  Start training & benchmark
                </Button>
              }
            >
              The first cycle opens with a four-opponent gauntlet. The rating comes from those games.
            </Empty>
          )}
        </Panel>

        <Panel title="The loop" meta="One generation" className="loop-panel">
          <ol className="loop">
            <li>
              <span className="loop-index">01</span>
              <div>
                <h3>Sparring</h3>
                <p>
                  {settings.training.games} games per cycle: self-play, a fixed student and a random mover.
                  Only checkmates, repetitions and fifty-move draws become labels.
                </p>
              </div>
            </li>
            <li>
              <span className="loop-index">02</span>
              <div>
                <h3>Gradient</h3>
                <p>
                  Each position is regressed toward the result the game reached. Recency weighting keeps
                  the quiet opening from drowning the lesson.
                </p>
              </div>
            </li>
            <li>
              <span className="loop-index">03</span>
              <div>
                <h3>Gate</h3>
                <p>
                  The candidate plays the incumbent for {settings.training.gateGames} games at equal depth.
                  It needs {Math.round(0.55 * 100)}% to replace it.
                </p>
              </div>
            </li>
            <li>
              <span className="loop-index">04</span>
              <div>
                <h3>Measure</h3>
                <p>
                  Every few generations a gauntlet against four anchored opponents produces the lab Elo,
                  with a real confidence interval.
                </p>
              </div>
            </li>
          </ol>
        </Panel>
      </div>

      <div className="grid-main">
        <Panel
          title="Recent games"
          meta={`${games.length} stored locally`}
          actions={<Button size="sm" variant="ghost" onClick={() => (window.location.hash = '#/play')}>Open arena</Button>}
        >
          {recentGames.length ? (
            <ul className="game-list">
              {recentGames.map((game) => (
                <li key={game.id}>
                  <button
                    onClick={() => {
                      handoffGame(game);
                      window.location.hash = '#/play';
                    }}
                  >
                    <span className={`result-pip ${game.result === '1-0' ? 'white' : game.result === '0-1' ? 'black' : 'draw'}`} />
                    <span className="game-opponent">
                      {game.mode === 'ai-vs-ai' ? 'AI vs AI' : `${game.white} vs ${game.black}`}
                      <em>
                        {game.reason} · {game.plies} plies · gen {game.generation}
                      </em>
                    </span>
                    <span className="game-score">{game.result}</span>
                    <span className="game-time">{relativeTime(game.createdAt)}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="No games yet">Play the unit, or let AI vs AI run a match.</Empty>
          )}
        </Panel>

        <Panel title="Gate record" meta="Candidate vs incumbent" actions={<Badge tone="neutral">55% to promote</Badge>}>
          {gateHistory.length ? (
            <>
              <GateBars records={gateHistory} />
              <p className="panel-note">
                Each bar is a real match result at equal search depth. A held generation means the candidate
                was not good enough and the incumbent survived.
              </p>
            </>
          ) : (
            <Empty title="No gate matches yet">The first cycle will record one.</Empty>
          )}
        </Panel>
      </div>

      <div className="strip">
        <div className="strip-cell">
          <span className="mono-label">EVALUATION</span>
          <p>21 interpretable terms — material, structure, activity, king safety, development.</p>
        </div>
        <div className="strip-cell">
          <span className="mono-label">SEARCH</span>
          <p>Iterative deepening negamax, alpha-beta, quiescence, transposition table.</p>
        </div>
        <div className="strip-cell">
          <span className="mono-label">STORAGE</span>
          <p>IndexedDB for the model and games. Local Storage for settings. No network required.</p>
        </div>
      </div>
    </div>
  );
}
