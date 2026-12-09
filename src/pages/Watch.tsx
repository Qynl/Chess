import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { Board } from '../components/Board';
import { Piece } from '../components/Piece';
import { Badge, Button, Empty, Field, Panel, Segmented } from '../components/ui';
import { EvalBar, LineChart } from '../components/charts';
import { AccuracyPanel, QualityTag } from '../components/review';
import { BOARD_THEMES, CheckpointRecord, GameRecord } from '../lib/types';
import { engine } from '../lib/engineClient';
import { buildGame, sanList, START_FEN } from '../lib/chess';
import { depthForGeneration, noiseForGeneration, nodeLimitForDepth, ANCHORS } from '../engine/training';
import { Weights } from '../engine/model';
import { SearchResult, chooseRootCandidate } from '../engine/search';
import { MATE_SCORE } from '../engine/constants';
import {
  capturedPieces,
  classifyMove,
  isBookMove,
  QUALITY_COLOR,
  QUALITY_META,
  MoveQuality,
  MoveReview,
  sacrificeCp,
} from '../lib/review';
import { describeSearch } from '../lib/insight';
import { formatCp, formatDuration, formatNumber } from '../lib/format';
import { handoffGame } from '../lib/handoff';

type PaceKey = 'blitz' | 'rapid' | 'classical';

interface Pace {
  key: PaceKey;
  label: string;
  base: number;
  increment: number;
  think: [number, number];
  blurb: string;
}

const PACES: Pace[] = [
  {
    key: 'blitz',
    label: 'Blitz · 3+2',
    base: 3 * 60_000,
    increment: 2000,
    think: [850, 2100],
    blurb: 'Club-night speed',
  },
  {
    key: 'rapid',
    label: 'Rapid · 5+3',
    base: 5 * 60_000,
    increment: 3000,
    think: [1500, 3400],
    blurb: 'Human tournament pace',
  },
  {
    key: 'classical',
    label: 'Classical · 10+5',
    base: 10 * 60_000,
    increment: 5000,
    think: [2600, 5200],
    blurb: 'Slow, explanatory chess',
  },
];

interface Contender {
  key: string;
  name: string;
  detail: string;
  weights: Weights;
  depth: number;
  noiseCp: number;
  nodeLimit: number;
  rating: number | null;
}

interface Thought {
  fen: string;
  side: 0 | 1;
  name: string;
  weights: Weights;
  result: SearchResult;
  chosenUci: string;
}

interface CommentaryEntry {
  id: string;
  ply: number;
  side: 0 | 1;
  kind: 'move' | 'info' | 'result';
  san: string;
  quality?: MoveQuality;
  note: string;
  evalWhite: number;
}

type Status = 'idle' | 'playing' | 'paused' | 'over';

function formatClock(ms: number): string {
  const total = Math.max(0, ms) / 1000;
  if (total < 20) return total.toFixed(1);
  const minutes = Math.floor(total / 60);
  const seconds = Math.floor(total % 60);
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

function mateInFromScore(score: number): number | null {
  if (Math.abs(score) < MATE_SCORE - 1000) return null;
  return Math.sign(score) * Math.ceil((MATE_SCORE - Math.abs(score)) / 2);
}

function plyLabel(ply: number): string {
  return `${Math.floor((ply - 1) / 2) + 1}${ply % 2 === 1 ? '.' : '…'}`;
}

function contenderOptions(profileName: string, checkpoints: CheckpointRecord[]) {
  return [
    { value: 'current', label: `${profileName} · current` },
    ...checkpoints.slice(0, 8).map((checkpoint) => ({
      value: `ckpt:${checkpoint.id}`,
      label: `Generation ${checkpoint.generation} · checkpoint`,
    })),
    ...ANCHORS.filter((anchor) => !anchor.random).map((anchor) => ({
      value: `anchor:${anchor.id}`,
      label: `Anchor · ${anchor.name}`,
    })),
  ];
}

export function Watch() {
  const { activeProfile, checkpoints, settings, saveGame, notify } = useApp();
  const [whiteId, setWhiteId] = useState('current');
  const [blackId, setBlackId] = useState('anchor:club');
  const [paceKey, setPaceKey] = useState<PaceKey>('rapid');
  const [speed, setSpeed] = useState(1);
  const [status, setStatus] = useState<Status>('idle');
  const [moves, setMoves] = useState<string[]>([]);
  const [reviews, setReviews] = useState<MoveReview[]>([]);
  const [commentary, setCommentary] = useState<CommentaryEntry[]>([]);
  const [result, setResult] = useState<{ code: string; reason: string } | null>(null);
  const [clocks, setClocks] = useState<{ w: number; b: number }>({ w: 0, b: 0 });
  const [thought, setThought] = useState<Thought | null>(null);
  const [searching, setSearching] = useState(false);
  const [lastReview, setLastReview] = useState<MoveReview | null>(null);
  const [flipped, setFlipped] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [savedKey, setSavedKey] = useState('');

  const savedRef = useRef('');
  const tokenRef = useRef(0);
  const clocksRef = useRef(clocks);
  const turnRef = useRef<0 | 1>(0);
  const statusRef = useRef<Status>('idle');
  const speedRef = useRef(speed);
  const thinkStartedRef = useRef(Date.now());

  const pace = PACES.find((entry) => entry.key === paceKey) ?? PACES[1];
  const theme = BOARD_THEMES.find((entry) => entry.id === settings.boardTheme) ?? BOARD_THEMES[0];
  const game = useMemo(() => buildGame(START_FEN, moves), [moves]);
  const options = useMemo(
    () => contenderOptions(activeProfile?.name ?? 'Unit', checkpoints),
    [activeProfile?.name, checkpoints],
  );

  const contenders = useMemo<Contender[]>(() => {
    const list: Contender[] = [];
    if (activeProfile) {
      list.push({
        key: 'current',
        name: `${activeProfile.name} · G${activeProfile.generation}`,
        detail: `Your unit · ${activeProfile.elo ? `${activeProfile.elo.rating} lab Elo` : 'unmeasured'}`,
        weights: activeProfile.weights,
        depth: depthForGeneration(activeProfile.generation),
        noiseCp: noiseForGeneration(activeProfile.generation),
        nodeLimit: nodeLimitForDepth(depthForGeneration(activeProfile.generation)),
        rating: activeProfile.elo?.rating ?? null,
      });
    }
    for (const checkpoint of checkpoints.slice(0, 8)) {
      const depth = depthForGeneration(checkpoint.generation);
      list.push({
        key: `ckpt:${checkpoint.id}`,
        name: `${activeProfile?.name ?? 'Unit'} · G${checkpoint.generation}`,
        detail: `Stored checkpoint · ${checkpoint.promoted ? 'promoted' : 'held'}`,
        weights: checkpoint.weights,
        depth,
        noiseCp: noiseForGeneration(checkpoint.generation),
        nodeLimit: nodeLimitForDepth(depth),
        rating: checkpoint.elo?.rating ?? null,
      });
    }
    for (const anchor of ANCHORS) {
      if (anchor.random) continue;
      list.push({
        key: `anchor:${anchor.id}`,
        name: anchor.name,
        detail: `Benchmark anchor · ${anchor.rating} reference`,
        weights: anchor.weights,
        depth: anchor.depth,
        noiseCp: anchor.noiseCp,
        nodeLimit: anchor.nodeLimit,
        rating: anchor.rating,
      });
    }
    return list;
  }, [activeProfile, checkpoints]);

  const white = contenders.find((entry) => entry.key === whiteId) ?? contenders[0];
  const black =
    contenders.find((entry) => entry.key === blackId) ??
    contenders.find((entry) => entry.key !== white?.key) ??
    contenders[0];

  useEffect(() => {
    setWhiteId((previous) => (contenders.some((entry) => entry.key === previous) ? previous : contenders[0]?.key ?? 'current'));
    setBlackId((previous) =>
      contenders.some((entry) => entry.key === previous)
        ? previous
        : contenders[1]?.key ?? contenders[0]?.key ?? 'anchor:club',
    );
  }, [contenders]);

  useEffect(() => {
    clocksRef.current = clocks;
  }, [clocks]);
  useEffect(() => {
    speedRef.current = speed;
  }, [speed]);
  useEffect(() => {
    statusRef.current = status;
  }, [status]);
  useEffect(() => {
    turnRef.current = game.turn as 0 | 1;
  }, [game.turn]);

  useEffect(() => {
    if (!searching) return;
    const interval = window.setInterval(() => setNow(Date.now()), 200);
    return () => window.clearInterval(interval);
  }, [searching]);

  const finishMatch = useCallback((code: string, reason: string) => {
    if (statusRef.current === 'over') return;
    statusRef.current = 'over';
    tokenRef.current += 1;
    setStatus('over');
    setSearching(false);
    setResult({ code, reason });
    setCommentary((previous) => [
      {
        id: `result-${Date.now()}`,
        ply: 999,
        side: 0,
        kind: 'result' as const,
        san: code === '1-0' ? 'White wins' : code === '0-1' ? 'Black wins' : 'Draw',
        note: reason,
        evalWhite: 0,
      },
      ...previous,
    ]);
  }, []);

  useEffect(() => {
    if (status !== 'playing') return;
    const statusNow = game.status();
    if (statusNow.over) {
      finishMatch(statusNow.code, statusNow.reason);
    }
  }, [status, game, finishMatch]);

  // The match clock: it runs on the side to move, scaled by the watch speed.
  useEffect(() => {
    if (status !== 'playing') return;
    let last = performance.now();
    const interval = window.setInterval(() => {
      const tick = performance.now();
      const delta = (tick - last) * speedRef.current;
      last = tick;
      const turn = turnRef.current;
      const key = turn === 0 ? 'w' : 'b';
      const previous = clocksRef.current;
      if (statusRef.current !== 'playing') return;
      const next = { ...previous, [key]: Math.max(0, previous[key] - delta) };
      clocksRef.current = next;
      setClocks(next);
      if (next[key] <= 0) {
        finishMatch(turn === 0 ? '0-1' : '1-0', `${turn === 0 ? 'White' : 'Black'} ran out of time`);
      }
    }, 100);
    return () => window.clearInterval(interval);
  }, [status, finishMatch]);

  const startMatch = useCallback(() => {
    if (!white || !black) return;
    tokenRef.current += 1;
    savedRef.current = '';
    setSavedKey('');
    setMoves([]);
    setReviews([]);
    setResult(null);
    setLastReview(null);
    setThought(null);
    setSearching(false);
    const nextClocks = { w: pace.base, b: pace.base };
    clocksRef.current = nextClocks;
    setClocks(nextClocks);
    turnRef.current = 0;
    statusRef.current = 'playing';
    setStatus('playing');
    setCommentary([
      {
        id: `start-${Date.now()}`,
        ply: 0,
        side: 0,
        kind: 'info',
        san: 'Broadcast live',
        note: `${white.name} (White) against ${black.name} (Black). ${pace.label}, ${pace.blurb.toLowerCase()}. The unit spends real thinking time on each move.`,
        evalWhite: 0,
      },
    ]);
  }, [black, pace, white]);

  const togglePause = () => {
    if (status === 'playing') {
      statusRef.current = 'paused';
      setStatus('paused');
    } else if (status === 'paused') {
      statusRef.current = 'playing';
      setStatus('playing');
    } else {
      startMatch();
    }
  };

  // One move at a time, with a human deliberation window.
  useEffect(() => {
    if (status !== 'playing' || !white || !black) return;
    const state = game.status();
    if (state.over) {
      finishMatch(state.code, state.reason);
      return;
    }
    let cancelled = false;
    const token = (tokenRef.current += 1);
    const turn = game.turn as 0 | 1;
    const contender = turn === 0 ? white : black;
    const fen = game.fen();
    const history = game.hashHistory();
    const remaining = clocksRef.current[turn === 0 ? 'w' : 'b'];
    const range = pace.think;
    const rawBudget = range[0] + Math.random() * (range[1] - range[0]);
    const budget = Math.min(rawBudget / speedRef.current, Math.max(320, remaining - 260));
    const started = performance.now();
    thinkStartedRef.current = Date.now();
    setSearching(true);
    setThought(null);
    let commitTimer: number | undefined;

    const timer = window.setTimeout(async () => {
      try {
        const answer = await engine().think({
          fen,
          weights: contender.weights,
          depth: Math.min(6, contender.depth + 2),
          nodeLimit: Math.max(contender.nodeLimit, 120_000),
          history,
          exactRoot: true,
          maxCandidates: 24,
          wantSan: true,
          timeMs: Math.min(2200, Math.max(140, budget)),
        });
        if (cancelled || token !== tokenRef.current) return;
        const chosen = chooseRootCandidate(answer.candidates, contender.noiseCp) ?? answer.candidates[0];
        if (!chosen) {
          finishMatch(state.code, 'No legal move');
          return;
        }
        setSearching(false);
        setThought({ fen, side: turn, name: contender.name, weights: contender.weights, result: answer, chosenUci: chosen.uci });
        const wait = Math.max(240, budget - (performance.now() - started));
        commitTimer = window.setTimeout(() => {
          if (cancelled || token !== tokenRef.current || statusRef.current !== 'playing') return;
          const before = game.position.clone();
          const after = before.clone();
          after.makeMove(chosen.move);
          const playedSan = chosen.san || chosen.uci;
          const best = answer.candidates[0];
          const evalBeforeWhite = turn === 0 ? best.score : -best.score;
          const evalAfterWhite = turn === 0 ? chosen.score : -chosen.score;
          const review = classifyMove({
            ply: moves.length + 1,
            uci: chosen.uci,
            san: playedSan,
            bestUci: best.uci,
            bestSan: best.san || best.uci,
            bestCp: best.score,
            playedCp: chosen.score,
            secondCp: answer.candidates[1]?.score ?? null,
            legalMoves: before.legalMoves().length,
            inBook: isBookMove(START_FEN, [...moves, chosen.uci]),
            sacrificeCp: sacrificeCp(before, after, turn),
            bestMateIn: mateInFromScore(best.score),
            playedMateIn: mateInFromScore(chosen.score),
            evalBeforeWhite,
            evalAfterWhite,
          });
          const meta = QUALITY_META[review.quality];
          setReviews((previous) => [...previous, review]);
          setLastReview(review);
          setMoves((previous) => [...previous, chosen.uci]);
          setCommentary((previous) => [
            {
              id: `ply-${moves.length + 1}-${Date.now()}`,
              ply: moves.length + 1,
              side: turn,
              kind: 'move',
              san: playedSan,
              quality: review.quality,
              note: `${meta.label}${meta.label === 'Blunder' || meta.label === 'Mistake' ? '' : ''} · ${review.note}`,
              evalWhite: evalAfterWhite,
            },
            ...previous,
          ]);
          turnRef.current = turn === 0 ? 1 : 0;
          setClocks((previous) => {
            const key = turn === 0 ? 'w' : 'b';
            const next = { ...previous, [key]: previous[key] + pace.increment };
            clocksRef.current = next;
            return next;
          });
        }, wait);
      } catch (error) {
        if (cancelled || token !== tokenRef.current) return;
        setSearching(false);
        finishMatch('1/2-1/2', error instanceof Error ? error.message : 'The engine failed');
      }
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (commitTimer) window.clearTimeout(commitTimer);
    };
  }, [status, moves.length, white, black, pace, game, finishMatch]);

  useEffect(() => {
    if (status !== 'over' || !result || moves.length < 4 || !white || !black) return;
    if (!settings.autoSave) return;
    const key = `${moves.length}|${result.code}|${white.key}|${black.key}`;
    if (savedRef.current === key) return;
    savedRef.current = key;
    const san = sanList(START_FEN, moves);
    const headers = { Event: 'NOUGHTMATE Broadcast', White: white.name, Black: black.name };
    let pgn = '';
    try {
      pgn = game.pgn(headers, result.code as '1-0' | '0-1' | '1/2-1/2');
    } catch {
      pgn = san.map((entry) => entry.san).join(' ');
    }
    const record: GameRecord = {
      id: `game_broadcast_${Date.now()}`,
      profileId: activeProfile?.id ?? 'local',
      createdAt: Date.now(),
      pgn,
      moves,
      startFen: START_FEN,
      result: result.code,
      reason: result.reason,
      mode: 'ai-vs-ai',
      white: white.name,
      black: black.name,
      generation: activeProfile?.generation ?? 0,
      plies: moves.length,
      aiSide: null,
      analysis: reviews.map((review) => ({ ply: review.ply - 1, evalCp: review.evalAfterWhite })),
    };
    void saveGame(record).then(() => setSavedKey(key));
  }, [status, result, moves, white, black, settings.autoSave, game, activeProfile, reviews, saveGame]);

  const evalWhite = useMemo(() => {
    if (thought) return thought.side === 0 ? thought.result.score : -thought.result.score;
    if (lastReview) return lastReview.evalAfterWhite;
    return 0;
  }, [thought, lastReview]);

  const evalPoints = useMemo(() => {
    const points = [{ label: 'start', value: 0 }];
    for (const review of reviews) {
      points.push({
        label: plyLabel(review.ply),
        value: Math.max(-1000, Math.min(1000, review.evalAfterWhite)),
      });
    }
    return points;
  }, [reviews]);

  const captured = useMemo(() => capturedPieces(START_FEN, game.fen()), [game]);
  const material = game.position.materialCount();
  const over = status === 'over';
  const activeSide = game.turn as 0 | 1;
  const verdict =
    result?.code === '1-0' ? 'White wins' : result?.code === '0-1' ? 'Black wins' : result ? 'Draw' : '';
  const thinkingSeconds = searching ? Math.max(0, (now - thinkStartedRef.current) / 1000) : 0;
  const thoughtStory = useMemo(() => {
    if (!thought) return null;
    const chosen = thought.result.candidates.find((candidate) => candidate.uci === thought.chosenUci);
    return describeSearch(
      thought.fen,
      thought.result,
      thought.weights,
      chosen
        ? { uci: chosen.uci, san: chosen.san || chosen.uci, score: chosen.score }
        : undefined,
    );
  }, [thought]);
  const lastMeta = lastReview ? QUALITY_META[lastReview.quality] : null;

  const openInArena = () => {
    if (!moves.length) return;
    try {
      handoffGame({ startFen: START_FEN, moves, pgn: game.pgn({}, (result?.code ?? '*') as '1-0' | '0-1' | '1/2-1/2' | '*') });
      window.location.hash = '#/play';
    } catch {
      notify('The game is not ready to hand off yet.');
    }
  };

  if (!activeProfile) {
    return (
      <div className="page">
        <Empty title="Create a unit first">My AI has the controls to start one.</Empty>
      </div>
    );
  }

  return (
    <div className="page watch-page">
      <div className="broadcast-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            BROADCAST DESK · HUMAN TIME
          </div>
          <h1 className="page-title">Watch the unit play</h1>
          <p className="page-lede">
            Two local engines, a real clock and a real search. Every move is graded, every thought is
            published, and the board moves at the speed a person would move it. Nothing is simulated.
          </p>
        </div>
        <div className="broadcast-actions">
          <Button variant="primary" onClick={togglePause}>
            {status === 'playing' ? 'Pause broadcast' : status === 'paused' ? 'Resume' : 'Start broadcast'}
          </Button>
          <Button variant="default" onClick={startMatch}>
            New match
          </Button>
          <Button variant="ghost" onClick={openInArena} disabled={!moves.length}>
            Open in arena
          </Button>
        </div>
      </div>

      <div className={`broadcast-setup ${status === 'playing' ? 'is-live' : ''}`}>
        <Field label="White">
          <select value={white?.key ?? 'current'} onChange={(event) => setWhiteId(event.target.value)} disabled={status === 'playing'}>
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Black">
          <select value={black?.key ?? 'anchor:club'} onChange={(event) => setBlackId(event.target.value)} disabled={status === 'playing'}>
            {options.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Pace" hint="The clock and the thinking time">
          <select value={paceKey} onChange={(event) => setPaceKey(event.target.value as PaceKey)} disabled={status === 'playing'}>
            {PACES.map((entry) => (
              <option key={entry.key} value={entry.key}>
                {entry.label} · {entry.blurb}
              </option>
            ))}
          </select>
        </Field>
        <div className="broadcast-speed">
          <span className="field-label">Watch speed</span>
          <Segmented
            options={[
              { value: '0.5', label: '0.5×' },
              { value: '1', label: '1×' },
              { value: '2', label: '2×' },
            ]}
            value={String(speed) as '0.5' | '1' | '2'}
            onChange={(value) => setSpeed(Number(value))}
            ariaLabel="Broadcast speed"
          />
        </div>
      </div>

      <div className="broadcast">
        <div className="broadcast-main">
          <div className="match-strip">
            <PlayerCard
              contender={white}
              accent="light"
              clock={status === 'idle' ? pace.base : clocks.w}
              active={status === 'playing' && activeSide === 0}
              captured={captured.white}
              advantage={material > 0 ? material : 0}
              winner={over && result?.code === '1-0'}
            />
            <div className="match-versus">
              <span className="mono-label">{over ? 'RESULT' : status === 'idle' ? 'READY' : 'MOVE'}</span>
              <strong className={over ? 'result-word' : ''}>
                {over ? verdict : status === 'idle' ? 'vs' : game.moveNumber()}
              </strong>
              <span className="match-versus-note">
                {over ? result?.reason : pace.label}
              </span>
            </div>
            <PlayerCard
              contender={black}
              accent="dark"
              clock={status === 'idle' ? pace.base : clocks.b}
              active={status === 'playing' && activeSide === 1}
              captured={captured.black}
              advantage={material < 0 ? -material : 0}
              winner={over && result?.code === '0-1'}
            />
          </div>

          <div className="watch-board">
            <EvalBar cp={evalWhite} orientation={flipped ? 'black' : 'white'} />
            <Board
              fen={game.fen()}
              theme={theme}
              orientation={flipped ? 'black' : 'white'}
              lastMove={game.lastMove() ? { from: game.lastMove()!.move.from, to: game.lastMove()!.move.to } : null}
              arrow={lastReview ? { from: handoffSquare(lastReview.uci, 0), to: handoffSquare(lastReview.uci, 2) } : null}
              coordinates={settings.coordinates}
              ariaLabel="Live broadcast board"
            />
          </div>

          <div className={`move-callout ${lastReview ? `tone-${lastMeta?.tone}` : ''}`}>
            {over ? (
              <div className="move-callout-main">
                <span className="callout-glyph result">■</span>
                <div>
                  <span className="mono-label">FINAL</span>
                  <strong>{verdict}</strong>
                  <p>{result?.reason}. {savedKey ? 'Saved to your local game archive.' : 'Saving the record…'}</p>
                </div>
                {lastReview ? <QualityTag quality={lastReview.quality} /> : null}
              </div>
            ) : lastReview && lastMeta ? (
              <div className="move-callout-main">
                <span className={`callout-glyph tone-${lastMeta.tone}`}>{lastMeta.symbol}</span>
                <div>
                  <span className="mono-label">
                    {lastReview.ply % 2 === 1 ? 'WHITE' : 'BLACK'} · {lastMeta.label}
                  </span>
                  <strong>{lastReview.san}</strong>
                  <p>{lastReview.note}</p>
                </div>
                <div className="callout-eval">
                  <span className="mono-label">EVAL</span>
                  <strong>{formatCp(lastReview.evalAfterWhite)}</strong>
                  <em>White’s view</em>
                </div>
              </div>
            ) : (
              <div className="move-callout-main idle">
                <span className="callout-glyph">▶</span>
                <div>
                  <span className="mono-label">{status === 'playing' ? 'BROADCAST' : 'STANDING BY'}</span>
                  <strong>{status === 'idle' ? 'Two units, one board' : 'Waiting for the first move'}</strong>
                  <p>
                    Start the match and the desk will narrate every search: evaluation, depth, nodes and the
                    exact line it expects.
                  </p>
                </div>
              </div>
            )}
          </div>

          {status === 'playing' && (
            <div className="thinking-banner">
              <span className="thinking-pulse">●</span>
              <strong>{activeSide === 0 ? white?.name : black?.name}</strong>
              <span>{searching ? `is thinking · ${thinkingSeconds.toFixed(1)}s` : 'is choosing a move'}</span>
              <span className="thinking-banner-clock">{formatClock(clocks[activeSide === 0 ? 'w' : 'b'])} on the clock</span>
            </div>
          )}

          <div className="watch-controls">
            <Button size="sm" onClick={() => setFlipped((value) => !value)}>
              Flip board
            </Button>
            <Button size="sm" variant="ghost" onClick={startMatch}>
              Rematch
            </Button>
            <span className="watch-controls-note">
              {status === 'playing'
                ? `${pace.label} · ${speed}× watch speed · real local worker`
                : over
                  ? `${moves.length} plies · ${reviews.length} moves graded`
                  : 'No clocks, accounts or uploads. The units think on this device.'}
            </span>
          </div>
        </div>

        <aside className="broadcast-side">
          <Panel
            title="Live thought"
            meta={
              thought
                ? searching
                  ? `last read · ${thought.side === 0 ? 'White' : 'Black'} · depth ${thought.result.depth}`
                  : `${thought.name} · ${thought.side === 0 ? 'White' : 'Black'}’s view · depth ${thought.result.depth}`
                : searching
                  ? `${activeSide === 0 ? white?.name : black?.name} searching`
                  : 'waiting'
            }
            actions={<Badge tone={searching ? 'accent' : 'neutral'} dot>{searching ? 'thinking' : status === 'over' ? 'final' : 'desk'}</Badge>}
          >
            {searching && !thought ? (
              <div className="live-thought-pending">
                <div className="thinking-skeleton">
                  <span />
                  <span />
                  <span />
                </div>
                <p>
                  {activeSide === 0 ? white?.name : black?.name} is spending real clock time on this move.
                  The search is running in a Web Worker.
                </p>
              </div>
            ) : thought && thoughtStory ? (
              <div className="thought-panel">
                {searching && (
                  <div className="thinking-banner thought-stale-banner">
                    <span className="thinking-pulse">●</span>
                    <strong>{activeSide === 0 ? white?.name : black?.name}</strong>
                    <span>is thinking now. The read below is from the last completed search.</span>
                  </div>
                )}
                <div className="thinking-metrics">
                  <span>
                    <em>eval · {thought.side === 0 ? 'White' : 'Black'}</em>
                    {formatCp(thought.result.score, thought.result.mateIn)}
                    {thought.result.mateIn == null ? ' pawns' : ''}
                  </span>
                  <span>
                    <em>depth</em>
                    {thought.result.depth} ply
                  </span>
                  <span>
                    <em>nodes</em>
                    {formatNumber(thought.result.nodes)}
                  </span>
                  <span>
                    <em>time</em>
                    {formatDuration(thought.result.timeMs)}
                  </span>
                </div>
                <p className="thought-headline">{thoughtStory.headline}</p>
                <div className="candidate-list thought-candidates">
                  {thought.result.candidates.slice(0, 6).map((candidate, index) => {
                    const best = thought.result.candidates[0]?.score ?? 1;
                    const share = Math.max(4, 100 - (Math.abs(best - candidate.score) / 500) * 100);
                    const chosen = candidate.uci === thought.chosenUci;
                    return (
                      <div className={`candidate ${index === 0 ? 'best' : ''} ${chosen ? 'chosen' : ''}`} key={candidate.uci}>
                        <span className="candidate-move">
                          {candidate.san || candidate.uci}
                          {chosen && <em className="chosen-mark">playing</em>}
                        </span>
                        <span className="candidate-line">
                          {(candidate.pvSan ?? candidate.pv).slice(1, 5).join(' ')}
                        </span>
                        <span className="candidate-score">{formatCp(candidate.score)}</span>
                        <span className="candidate-bar">
                          <i style={{ width: `${share}%` }} />
                        </span>
                      </div>
                    );
                  })}
                </div>
                <div className="thought-narrative">
                  {thoughtStory.lines.map((line, index) => (
                    <p key={index}>{line}</p>
                  ))}
                </div>
              </div>
            ) : (
              <Empty title="The desk is quiet">
                Start a broadcast and the unit’s evaluation, candidate moves and expected line will appear here
                while its clock runs.
              </Empty>
            )}
          </Panel>

          <Panel
            title="Evaluation"
            meta={`${reviews.length} plies · White’s view · live read`}
            actions={<Badge tone="neutral">{formatCp(evalWhite)}</Badge>}
          >
            <LineChart
              points={evalPoints}
              height={132}
              zeroLine
              formatValue={(value) => `${(value / 100).toFixed(1)}`}
              emptyLabel="The eval graph starts with the first move"
              color="var(--accent)"
              pointColor={(point, index) => {
                if (index === 0) return undefined;
                const review = reviews[index - 1];
                return review ? QUALITY_COLOR[review.quality] : undefined;
              }}
            />
            <p className="panel-note">
              Every dot is a completed move, coloured by its grade. Above the line is good for White; below it
              is good for Black. The chart is drawn from the same local search that chose the moves.
            </p>
            <div className="eval-legend">
              <span>White +</span>
              <span className="eval-zero">level</span>
              <span>Black +</span>
            </div>
          </Panel>

          <Panel title="Scorecard" meta="Local expected-points review">
            {reviews.length ? (
              <AccuracyPanel reviews={reviews} whiteName={white?.name ?? 'White'} blackName={black?.name ?? 'Black'} />
            ) : (
              <p className="panel-note">
                Accuracy appears once both sides have made a move. The review uses the engine’s own root
                scores, so it costs no extra search.
              </p>
            )}
          </Panel>

          <Panel
            title="Commentary"
            meta={commentary.length ? `${commentary.length} notes` : 'live desk'}
            actions={<Badge tone="neutral">auto</Badge>}
          >
            {commentary.length ? (
              <ul className="commentary-feed">
                {commentary.map((entry) => {
                  const meta = entry.quality ? QUALITY_META[entry.quality] : null;
                  return (
                    <li
                      key={entry.id}
                      className={`commentary-item ${entry.kind === 'result' ? 'result' : ''} ${
                        meta ? `tone-${meta.tone}` : ''
                      }`}
                    >
                      <span className="commentary-ply">
                        {entry.kind === 'move' ? plyLabel(entry.ply) : entry.kind === 'result' ? '■' : '▶'}
                      </span>
                      <div className="commentary-copy">
                        <div className="commentary-head">
                          <strong>{entry.san}</strong>
                          {meta && <QualityTag quality={entry.quality!} compact />}
                          {entry.kind === 'move' && <em>{formatCp(entry.evalWhite)}</em>}
                        </div>
                        <p>{entry.note}</p>
                      </div>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty title="No commentary yet">The first move will open the desk.</Empty>
            )}
          </Panel>
        </aside>
      </div>

      <p className="arena-footnote">
        Broadcast mode runs entirely in your browser. Both are real game clocks; watch speed also scales how
        quickly they run. The units spend part of their clock on the search and hold the move until their
        thinking window ends. Move grades are a local expected-points review, not chess.com’s engine.
      </p>
    </div>
  );
}

function handoffSquare(uci: string, offset: 0 | 2): number {
  const file = 'abcdefgh'.indexOf(uci[offset]);
  const rank = Number(uci[offset + 1]) - 1;
  return rank * 16 + file;
}

function PlayerCard({
  contender,
  accent,
  clock,
  active,
  captured,
  advantage,
  winner,
}: {
  contender?: Contender;
  accent: 'light' | 'dark';
  clock: number;
  active: boolean;
  captured: number[];
  advantage: number;
  winner: boolean;
}) {
  if (!contender) return null;
  return (
    <div className={`player-card ${active ? 'active' : ''} ${winner ? 'winner' : ''} ${accent}`}>
      <div className="player-card-head">
        <span className={`player-swatch ${accent}`} />
        <div className="player-identity">
          <strong>{contender.name}</strong>
          <span>{contender.detail}</span>
        </div>
        {active && <span className="player-live">thinking</span>}
      </div>
      <div className="player-row">
        <span className={`player-clock ${clock < 20_000 ? 'low' : ''}`}>{formatClock(clock)}</span>
                      <span className="player-depth">base {contender.depth}</span>
        {advantage > 0 && <span className="player-advantage">+{advantage.toFixed(0)}</span>}
      </div>
      <div className="player-captures" aria-label={`${accent === 'light' ? 'White' : 'Black'} captures`}>
        {captured.length ? (
          captured.map((type, index) => (
            <span key={`${type}-${index}`} className="captured-piece">
              <Piece type={type} side={accent === 'light' ? 'b' : 'w'} size={15} />
            </span>
          ))
        ) : (
          <span className="captured-empty">no captures yet</span>
        )}
      </div>
    </div>
  );
}
