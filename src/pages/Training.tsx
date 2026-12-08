import React, { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state/AppContext';
import { Badge, Button, Empty, Panel, ProgressBar, Segmented, Stat } from '../components/ui';
import { GateBars, LineChart } from '../components/charts';
import { ANCHORS } from '../engine/training';
import { formatDuration, formatNumber, relativeTime } from '../lib/format';
import { PHASE_LABELS } from '../lib/labels';
import { TrainingConfig } from '../lib/types';

function NumberControl({
  label,
  value,
  min,
  max,
  step = 1,
  onChange,
  disabled,
  hint,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (value: number) => void;
  disabled?: boolean;
  hint?: string;
}) {
  return (
    <div className="number-control">
      <div className="number-head">
        <span>{label}</span>
        <em>{value}</em>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label={label}
      />
      {hint && <span className="number-hint">{hint}</span>}
    </div>
  );
}

export function Training() {
  const {
    activeProfile,
    trainer,
    startTraining,
    stopTraining,
    runBenchmark,
    settings,
    updateTrainingConfig,
    checkpoints,
    restoreCheckpoint,
    refreshCheckpoints,
  } = useApp();
  const [now, setNow] = useState(Date.now());

  useEffect(() => {
    if (!trainer.running) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [trainer.running]);

  useEffect(() => {
    void refreshCheckpoints();
  }, [refreshCheckpoints]);

  const eloPoints = useMemo(() => {
    if (!activeProfile) return [];
    return activeProfile.history
      .filter((record) => record.elo)
      .map((record) => ({
        label: `G${record.generation}`,
        value: record.elo!.rating,
      }));
  }, [activeProfile]);

  const gateRecords = useMemo(
    () =>
      (activeProfile?.history ?? []).slice(-30).map((record) => ({
        generation: record.generation,
        score: record.gateScore,
        promoted: record.promoted,
        note: record.note,
      })),
    [activeProfile],
  );

  if (!activeProfile) {
    return (
      <div className="page">
        <Empty title="Create a unit first">My AI has the controls to start one.</Empty>
      </div>
    );
  }

  const config = settings.training;
  const update = (patch: Partial<TrainingConfig>) => updateTrainingConfig(patch);
  const elapsed = trainer.startedAt ? now - trainer.startedAt : 0;
  const progress =
    trainer.phase === 'selfplay' && trainer.totalGames > 0
      ? trainer.gameIndex / trainer.totalGames
      : trainer.phase === 'gating'
        ? 0.62
        : trainer.phase === 'learning'
          ? 0.55
          : trainer.phase === 'benchmark'
            ? 0.5
            : 0;
  const latest = trainer.lastGeneration;
  const elo = activeProfile.elo ?? trainer.lastBenchmark;

  return (
    <div className="page training-page">
      <div className="training-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            LABORATORY · GENERATION {String(activeProfile.generation).padStart(2, '0')}
          </div>
          <h1 className="page-title">Training lab</h1>
          <p className="page-lede">
            Every cycle is a real experiment: games are played, a candidate is learned, and a gate match
            decides whether it replaces the current brain. Watch the weights move or leave it running.
          </p>
        </div>
        <div className="training-actions">
          {trainer.running ? (
            <Button variant="danger" onClick={stopTraining}>
              Stop after phase
            </Button>
          ) : (
            <Button variant="primary" onClick={startTraining}>
              Start training
            </Button>
          )}
          <Button variant="default" onClick={runBenchmark} disabled={trainer.running}>
            Run benchmark
          </Button>
        </div>
      </div>

      <div className="stat-row">
        <Stat
          label="Status"
          value={<span className={`phase-value phase-${trainer.phase}`}>{PHASE_LABELS[trainer.phase] ?? trainer.phase}</span>}
          note={trainer.running ? trainer.message : 'Nothing is running'}
        />
        <Stat label="Unit" value={activeProfile.name} note={`${activeProfile.generation} generations`} />
        <Stat
          label="Lab Elo"
          value={elo ? elo.rating : '—'}
          note={elo ? `±${elo.ci95} · ${elo.games} games` : 'Not measured yet'}
          tone="accent"
        />
        <Stat
          label="Session compute"
          value={trainer.running ? formatDuration(elapsed) : formatDuration(activeProfile.stats.trainingMs)}
          note={trainer.running ? 'Since this run started' : 'All-time training time'}
        />
      </div>

      <div className="grid-main training-grid">
        <Panel
          title="Live run"
          meta={trainer.running ? 'streaming from the worker' : 'idle'}
          actions={<Badge tone={trainer.running ? 'good' : 'neutral'} dot>{trainer.running ? 'running' : 'stopped'}</Badge>}
        >
          <div className="live-stage">
            <div className="live-stage-head">
              <div>
                <span className="mono-label">PHASE</span>
                <strong>{PHASE_LABELS[trainer.phase] ?? trainer.phase}</strong>
              </div>
              <div>
                <span className="mono-label">GENERATION</span>
                <strong>{String(trainer.generation || activeProfile.generation).padStart(2, '0')}</strong>
              </div>
              <div>
                <span className="mono-label">GAMES</span>
                <strong>
                  {trainer.gameIndex}/{trainer.totalGames || config.games}
                </strong>
              </div>
              <div>
                <span className="mono-label">ELAPSED</span>
                <strong>{trainer.running ? formatDuration(elapsed) : '—'}</strong>
              </div>
            </div>
            <ProgressBar value={progress} label="Current phase progress" />
            <p className="live-message">{trainer.message}</p>
            {latest && (
              <div className={`candidate-card ${latest.promoted ? 'promoted' : 'held'}`}>
                <div className="candidate-card-head">
                  <span className={`result-tag ${latest.promoted ? 'good' : 'bad'}`}>
                    {latest.promoted ? 'PROMOTED' : 'HELD'}
                  </span>
                  <span className="mono-hint">generation {latest.generation}</span>
                </div>
                <div className="candidate-numbers">
                  <div>
                    <span>Gate score</span>
                    <strong>{(latest.gate.score * 100).toFixed(0)}%</strong>
                    <em>
                      {latest.gate.wins}W {latest.gate.draws}D {latest.gate.losses}L · needs{' '}
                      {Math.round(latest.gate.required * 100)}%
                    </em>
                  </div>
                  <div>
                    <span>Validation loss</span>
                    <strong>{latest.loss.toFixed(3)}</strong>
                    <em>{formatNumber(latest.samples)} positions</em>
                  </div>
                  <div>
                    <span>Decisive games</span>
                    <strong>
                      {latest.decisiveGames}/{latest.games}
                    </strong>
                    <em>only these teach</em>
                  </div>
                  <div>
                    <span>Search depth</span>
                    <strong>{latest.depth} ply</strong>
                    <em>{(latest.elapsedMs / 1000).toFixed(1)}s of compute</em>
                  </div>
                </div>
              </div>
            )}
          </div>
        </Panel>

        <Panel title="Recipe" meta="Saved in settings">
          <div className="recipe">
            <NumberControl
              label="Games per cycle"
              value={config.games}
              min={2}
              max={12}
              onChange={(value) => update({ games: value })}
              disabled={trainer.running}
              hint="Self-play and fixed sparring partners"
            />
            <NumberControl
              label="Gate games"
              value={config.gateGames}
              min={4}
              max={20}
              step={2}
              onChange={(value) => update({ gateGames: value })}
              disabled={trainer.running}
              hint="Candidate vs incumbent, equal depth"
            />
            <NumberControl
              label="Learning rate"
              value={config.learningRate}
              min={10}
              max={100}
              step={5}
              onChange={(value) => update({ learningRate: value })}
              disabled={trainer.running}
              hint="Outcome gradient step scale"
            />
            <NumberControl
              label="Benchmark every"
              value={config.benchmarkEvery}
              min={0}
              max={10}
              onChange={(value) => update({ benchmarkEvery: value })}
              disabled={trainer.running}
              hint={config.benchmarkEvery === 0 ? 'Manual only' : `${config.benchmarkEvery} generations`}
            />
            <NumberControl
              label="Gauntlet games"
              value={config.benchmarkGames}
              min={2}
              max={8}
              onChange={(value) => update({ benchmarkGames: value })}
              disabled={trainer.running}
              hint="Per anchor opponent"
            />
            <div className="speed-control">
              <span className="field-label">Speed</span>
              <Segmented
                options={[
                  { value: 'fast', label: 'Fast' },
                  { value: 'balanced', label: 'Balanced' },
                  { value: 'deep', label: 'Deep' },
                ]}
                value={config.speed}
                onChange={(value) => update({ speed: value })}
                ariaLabel="Training speed"
              />
              <p className="number-hint">
                Deep spends more nodes per move. It does not change the gate threshold or the ratings.
              </p>
            </div>
          </div>
        </Panel>
      </div>

      <div className="grid-main">
        <Panel title="Elo trajectory" meta={elo ? `${elo.games} games in the latest gauntlet` : 'No benchmark yet'}>
          {eloPoints.length > 1 ? (
            <LineChart points={eloPoints} height={220} formatValue={(value) => `${Math.round(value)}`} />
          ) : (
            <Empty
              title={trainer.running ? 'Benchmark queued' : 'No trajectory yet'}
              action={
                !trainer.running && (
                  <Button size="sm" onClick={startTraining}>
                    Train and measure
                  </Button>
                )
              }
            >
              Ratings come only from completed gauntlet games. The first point appears after the opening
              benchmark.
            </Empty>
          )}
        </Panel>

        <Panel title="Gate record" meta="Last 30 cycles">
          <GateBars records={gateRecords} />
          <p className="panel-note">
            The gate is played at equal search depth with noise switched off, so it measures the learned
            evaluation rather than a search advantage. A candidate needs 55% to replace the incumbent.
          </p>
        </Panel>
      </div>

      <Panel
        title="Generation ledger"
        meta={`${activeProfile.history.length} recorded cycles`}
        flush
      >
        {activeProfile.history.length ? (
          <div className="table-wrap">
            <table className="data-table">
              <thead>
                <tr>
                  <th>Gen</th>
                  <th>Decision</th>
                  <th>Gate</th>
                  <th>W / D / L</th>
                  <th>Loss</th>
                  <th>Samples</th>
                  <th>Elo</th>
                  <th>When</th>
                </tr>
              </thead>
              <tbody>
                {[...activeProfile.history].reverse().map((record) => (
                  <tr key={`${record.generation}-${record.at}`}>
                    <td className="mono-cell">{String(record.generation).padStart(2, '0')}</td>
                    <td>
                      <Badge tone={record.promoted ? 'good' : 'neutral'} dot>
                        {record.promoted ? 'promoted' : 'held'}
                      </Badge>
                    </td>
                    <td className="mono-cell">{(record.gateScore * 100).toFixed(0)}%</td>
                    <td className="mono-cell">
                      {record.wins}/{record.draws}/{record.losses}
                    </td>
                    <td className="mono-cell">{record.loss.toFixed(3)}</td>
                    <td className="mono-cell">{formatNumber(record.samples)}</td>
                    <td className="mono-cell">{record.elo ? record.elo.rating : '—'}</td>
                    <td className="muted-cell">{relativeTime(record.at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="panel-body">
            <Empty title="The ledger is empty">Start the loop and the first cycle will be recorded here.</Empty>
          </div>
        )}
      </Panel>

      <div className="grid-main">
        <Panel title="Benchmark anchors" meta="The fixed ladder">
          <div className="anchor-list">
            {ANCHORS.map((anchor) => {
              const result = elo?.anchors.find((entry) => entry.id === anchor.id);
              return (
                <div className="anchor-row" key={anchor.id}>
                  <div className="anchor-name">
                    <strong>{anchor.name}</strong>
                    <span>{anchor.blurb}</span>
                  </div>
                  <div className="anchor-rating">{anchor.rating}</div>
                  <div className="anchor-score">
                    {result ? (
                      <>
                        <span>{(result.score * 100).toFixed(0)}%</span>
                        <em>
                          {result.wins}/{result.draws}/{result.losses}
                        </em>
                      </>
                    ) : (
                      <span className="muted-cell">not played</span>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
          <p className="panel-note">
            Lab Elo is a maximum-likelihood fit to these match scores. It is an internal scale anchored to
            four fixed opponents — not FIDE Elo. Confidence intervals widen honestly when few games are played.
          </p>
        </Panel>

        <Panel title="Log" meta="Real events only">
          {trainer.log.length ? (
            <ul className="log">
              {[...trainer.log].reverse().slice(0, 12).map((entry, index) => (
                <li key={`${entry.at}-${index}`} className={entry.kind}>
                  <span className="log-time">
                    {new Date(entry.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                  </span>
                  {entry.text}
                </li>
              ))}
            </ul>
          ) : (
            <Empty title="Quiet">Training events will stream here as they happen.</Empty>
          )}
        </Panel>
      </div>

      <Panel title="Checkpoints" meta="Weights are stored after every cycle" actions={<Badge tone="neutral">IndexedDB</Badge>}>
        {checkpoints.length ? (
          <div className="checkpoint-list">
            {checkpoints.slice(0, 8).map((checkpoint) => (
              <div className="checkpoint" key={checkpoint.id}>
                <div>
                  <strong>Generation {checkpoint.generation}</strong>
                  <span>
                    {checkpoint.promoted ? 'promoted' : 'held'} · gate{' '}
                    {(checkpoint.gateScore * 100).toFixed(0)}% · {relativeTime(checkpoint.createdAt)}
                  </span>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => restoreCheckpoint(activeProfile.id, checkpoint)}
                >
                  Restore weights
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <Empty title="No checkpoints">Each finished cycle stores the full weight set.</Empty>
        )}
      </Panel>
    </div>
  );
}
