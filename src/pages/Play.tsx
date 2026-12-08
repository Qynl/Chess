import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { Board } from '../components/Board';
import { Piece } from '../components/Piece';
import { Badge, Button, Empty, Field, Panel, Segmented } from '../components/ui';
import { LineChart } from '../components/charts';
import { EvalBar } from '../components/charts';
import { BOARD_THEMES, CheckpointRecord, GameRecord } from '../lib/types';
import { engine } from '../lib/engineClient';
import { buildGame, checkSquareFor, sanList, START_FEN } from '../lib/chess';
import { randomMove } from '../engine/search';
import { depthForGeneration, noiseForGeneration } from '../engine/training';
import { SearchResult } from '../engine/search';
import { moveToSan } from '../engine/position';
import { parsePgn } from '../engine/position';
import { downloadText, copyText } from '../lib/download';
import { startFenToName } from '../lib/labels';
import { takeHandoffGame } from '../lib/handoff';
import { formatCp, formatNumber, formatDuration } from '../lib/format';
import { PIECE_LETTERS } from '../engine/constants';
import { makeId } from '../lib/profiles';
import { Teacher, TeacherAnalysis } from '../lib/teacher';
import { db } from '../lib/db';

type Opponent = 'profile' | 'checkpoint' | 'human' | 'ai-vs-ai' | 'random';

const PROMO_CHOICES = [5, 4, 3, 2];

export function Play() {
  const { activeProfile, checkpoints, settings, saveGame, notify } = useApp();
  const [startFen, setStartFen] = useState(START_FEN);
  const [moves, setMoves] = useState<string[]>([]);
  const [viewPly, setViewPly] = useState(0);
  const [humanColor, setHumanColor] = useState<'w' | 'b'>('w');
  const [flipped, setFlipped] = useState(false);
  const [opponent, setOpponent] = useState<Opponent>('profile');
  const [checkpointId, setCheckpointId] = useState<string>('');
  const [selected, setSelected] = useState<number | null>(null);
  const [promotion, setPromotion] = useState<{ from: number; to: number } | null>(null);
  const [thinking, setThinking] = useState<SearchResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [manualResult, setManualResult] = useState<'1-0' | '0-1' | '1/2-1/2' | null>(null);
  const [manualReason, setManualReason] = useState('');
  const [evalByPly, setEvalByPly] = useState<(number | null)[]>([]);
  const [analysis, setAnalysis] = useState<{ ply: number; evalCp: number }[] | null>(null);
  const [analysing, setAnalysing] = useState(false);
  const [analysisProgress, setAnalysisProgress] = useState(0);
  const [pgnOpen, setPgnOpen] = useState(false);
  const [pgnText, setPgnText] = useState('');
  const [engineError, setEngineError] = useState<string | null>(null);
  const [teacher, setTeacher] = useState<TeacherAnalysis | null>(null);
  const [teacherBusy, setTeacherBusy] = useState(false);
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [savedKey, setSavedKey] = useState('');
  const [gameId, setGameId] = useState<string | null>(null);
  const requestRef = useRef(0);
  const analysisRef = useRef(0);
  const savedRef = useRef('');
  const teacherRef = useRef<Teacher | null>(null);

  const theme = BOARD_THEMES.find((entry) => entry.id === settings.boardTheme) ?? BOARD_THEMES[0];
  const game = useMemo(() => buildGame(startFen, moves), [startFen, moves]);
  const live = viewPly === moves.length;
  const viewGame = useMemo(() => buildGame(startFen, moves.slice(0, viewPly)), [startFen, moves, viewPly]);
  const shownGame = live ? game : viewGame;
  const status = game.status();
  const over = status.over || manualResult != null;
  const resultCode = manualResult ?? (status.over ? status.code : '*');
  const resultReason = manualResult ? manualReason : status.reason;
  const humanSide = humanColor === 'w' ? 0 : 1;
  const aiSide = opponent === 'human' || opponent === 'ai-vs-ai' ? null : (humanSide ^ 1) as 0 | 1;
  const isAiTurn =
    !over &&
    live &&
    (opponent === 'ai-vs-ai' ? true : opponent === 'human' ? false : (game.turn as number) === aiSide);

  const checkpoint: CheckpointRecord | undefined =
    checkpoints.find((entry) => entry.id === checkpointId) ?? checkpoints[0];
  const opponentGeneration =
    opponent === 'checkpoint' && checkpoint ? checkpoint.generation : activeProfile?.generation ?? 0;
  const opponentWeights =
    opponent === 'checkpoint' && checkpoint ? checkpoint.weights : activeProfile?.weights ?? {};
  const opponentDepth = Math.max(1, Math.min(3, depthForGeneration(opponentGeneration)));
  const opponentNoise = noiseForGeneration(opponentGeneration);

  useEffect(() => {
    const handoff = takeHandoffGame();
    if (handoff) {
      setStartFen(handoff.startFen);
      setMoves(handoff.moves);
      setViewPly(handoff.moves.length);
      setEvalByPly(handoff.moves.map(() => null));
      setSavedKey('');
    }
  }, []);

  useEffect(() => {
    if (!checkpoints.length) return;
    setCheckpointId((previous) => previous || checkpoints[0].id);
  }, [checkpoints]);

  const resetGame = useCallback(() => {
    requestRef.current += 1;
    analysisRef.current += 1;
    savedRef.current = '';
    setStartFen(START_FEN);
    setMoves([]);
    setViewPly(0);
    setSelected(null);
    setPromotion(null);
    setThinking(null);
    setBusy(false);
    setManualResult(null);
    setManualReason('');
    setEvalByPly([]);
    setAnalysis(null);
    setAnalysing(false);
    setEngineError(null);
    setTeacher(null);
    setTeacherError(null);
    setSavedKey('');
    setGameId(null);
    setPgnOpen(false);
    setPgnText('');
  }, []);

  const commitAiMove = useCallback(
    (uci: string, whiteScore: number | null) => {
      setMoves((previous) => [...previous, uci]);
      setViewPly(moves.length + 1);
      setEvalByPly((previous) => {
        const next = previous.slice(0, moves.length);
        next.push(whiteScore);
        return next;
      });
    },
    [moves.length],
  );

  useEffect(() => {
    if (!isAiTurn || over || !live) return;
    const token = (requestRef.current += 1);
    const turn = game.turn;
    setThinking(null);
    setEngineError(null);
    const timer = window.setTimeout(async () => {
      if (token !== requestRef.current) return;
      setBusy(true);
      try {
        if (opponent === 'random') {
          const move = randomMove(game.position);
          if (token !== requestRef.current) return;
          if (move) {
            const uci = `${'abcdefgh'[move.from & 15]}${(move.from >> 4) + 1}${'abcdefgh'[move.to & 15]}${(move.to >> 4) + 1}${move.promo ? PIECE_LETTERS[move.promo] : ''}`;
            commitAiMove(uci, null);
            setThinking(null);
          }
          return;
        }
        const result = await engine().think({
          fen: game.fen(),
          weights: opponentWeights,
          depth: opponentDepth,
          noiseCp: opponentNoise,
          nodeLimit: opponentDepth <= 1 ? 2600 : opponentDepth === 2 ? 16_000 : 45_000,
          history: game.hashHistory(),
          exactRoot: true,
          maxCandidates: 8,
          wantSan: true,
        });
        if (token !== requestRef.current) return;
        setThinking(result);
        if (result.bestUci) {
          const whiteCp = turn === 0 ? result.score : -result.score;
          commitAiMove(result.bestUci, whiteCp);
        }
      } catch (error) {
        if (token === requestRef.current) {
          setEngineError(error instanceof Error ? error.message : 'The engine failed to produce a move');
        }
      } finally {
        if (token === requestRef.current) setBusy(false);
      }
    }, opponent === 'ai-vs-ai' ? 420 : 170);
    return () => {
      window.clearTimeout(timer);
      requestRef.current += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves.length, live, over, opponent, humanColor, isAiTurn, checkpointId]);

  const applyHumanMove = useCallback(
    (from: number, to: number, promo = 0) => {
      const legal = game.legalMoves();
      const move = legal.find((entry) => entry.from === from && entry.to === to && (!entry.promo || entry.promo === promo));
      if (!move) return;
      setMoves((previous) => [...previous, `${'abcdefgh'[move.from & 15]}${(move.from >> 4) + 1}${'abcdefgh'[move.to & 15]}${(move.to >> 4) + 1}${move.promo ? PIECE_LETTERS[move.promo] : ''}`]);
      setViewPly(moves.length + 1);
      setEvalByPly((previous) => {
        const next = previous.slice(0, moves.length);
        next.push(null);
        return next;
      });
      setSelected(null);
      setThinking(null);
    },
    [game, moves.length],
  );

  const onSquareClick = (square: number) => {
    if (!live || over || busy || opponent === 'ai-vs-ai') return;
    if (opponent !== 'human' && game.turn !== humanSide) return;
    if (selected != null) {
      const target = game.legalMoves().find((move) => move.from === selected && move.to === square);
      if (target) {
        if (target.promo) setPromotion({ from: selected, to: square });
        else applyHumanMove(selected, square);
        return;
      }
    }
    const piece = game.position.board[square];
    if (piece && ((piece >> 3) & 1) === game.turn) setSelected(square);
    else setSelected(null);
  };

  const legalTargets = useMemo(() => {
    if (selected == null) return [];
    return game
      .legalMoves()
      .filter((move) => move.from === selected)
      .map((move) => ({ square: move.to, capture: Boolean(game.position.board[move.to]) || ((move.flags & 2) !== 0) }));
  }, [game, selected]);

  const undo = () => {
    requestRef.current += 1;
    let remove = 1;
    if (opponent !== 'human' && opponent !== 'ai-vs-ai') {
      remove = game.turn === humanSide ? 2 : 1;
    }
    const nextLength = Math.max(0, moves.length - remove);
    setMoves(moves.slice(0, nextLength));
    setViewPly(nextLength);
    setEvalByPly(evalByPly.slice(0, nextLength));
    setSelected(null);
    setThinking(null);
    setManualResult(null);
    setSavedKey('');
    savedRef.current = '';
    setGameId(null);
  };

  const resign = () => {
    if (over || !moves.length) return;
    if (opponent === 'human') return;
    const result = humanColor === 'w' ? '0-1' : '1-0';
    setManualResult(result);
    setManualReason('Resignation');
  };

  useEffect(() => {
    if (!over || !moves.length || !live) return;
    if (!settings.autoSave) return;
    const key = `${startFen}|${moves.join(' ')}|${resultCode}`;
    if (savedRef.current === key) return;
    savedRef.current = key;
    const sanHistory = sanList(startFen, moves);
    const headers: Record<string, string> = {
      Event: 'NOUGHTMATE',
      White:
        opponent === 'ai-vs-ai'
          ? 'BottleNeckMaster A'
          : humanColor === 'w'
            ? 'You'
            : `${activeProfile?.name ?? 'Unit'} · G${opponentGeneration}`,
      Black:
        opponent === 'ai-vs-ai'
          ? 'BottleNeckMaster B'
          : humanColor === 'w'
            ? `${activeProfile?.name ?? 'Unit'} · G${opponentGeneration}`
            : 'You',
    };
    let pgn = '';
    try {
      pgn = game.pgn(headers, resultCode);
    } catch {
      pgn = sanHistory.map((entry) => entry.san).join(' ');
    }
    const record: GameRecord = {
      id: gameId ?? makeId('game'),
      profileId: activeProfile?.id ?? 'local',
      createdAt: Date.now(),
      pgn,
      moves,
      startFen,
      result: resultCode,
      reason: resultReason || 'Finished',
      mode: opponent === 'human' ? 'human' : opponent === 'ai-vs-ai' ? 'ai-vs-ai' : 'human-vs-ai',
      white: headers.White,
      black: headers.Black,
      generation: activeProfile?.generation ?? 0,
      plies: moves.length,
      aiSide,
      analysis,
    };
    setGameId(record.id);
    setSavedKey(key);
    void saveGame(record);
  }, [over, live, moves, resultCode, startFen, activeProfile, opponentGeneration, aiSide, analysis, game, gameId, humanColor, opponent, resultReason, saveGame, settings.autoSave]);

  const runAnalysis = async () => {
    if (!activeProfile || analysing || !moves.length) return;
    const token = (analysisRef.current += 1);
    setAnalysing(true);
    setAnalysis([]);
    setAnalysisProgress(0);
    const limit = Math.min(moves.length, 44);
    const replay = buildGame(startFen, []);
    const collected: { ply: number; evalCp: number }[] = [];
    try {
      for (let index = 0; index < limit; index += 1) {
        if (analysisRef.current !== token) break;
        const state = replay.status();
        if (state.over) break;
        const result = await engine().think({
          fen: replay.fen(),
          weights: activeProfile.weights,
          depth: 2,
          nodeLimit: 7000,
          exactRoot: true,
          maxCandidates: 1,
          wantSan: false,
        });
        const whiteCp = replay.turn === 0 ? result.score : -result.score;
        collected.push({ ply: index, evalCp: whiteCp });
        replay.playUci(moves[index]);
        setAnalysisProgress(index + 1);
      }
      if (analysisRef.current === token) setAnalysis(collected);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Analysis failed');
    } finally {
      if (analysisRef.current === token) setAnalysing(false);
    }
  };

  const askTeacher = async () => {
    if (!settings.teacherEnabled) {
      notify('Load a Stockfish build in Settings first.');
      return;
    }
    setTeacherBusy(true);
    setTeacherError(null);
    try {
      if (!teacherRef.current) {
        const script = await db.getAsset<string>('teacher.js');
        if (!script) throw new Error('The stored teacher source is missing. Re-load it in Settings.');
        teacherRef.current = new Teacher(script);
      }
      setTeacher(await teacherRef.current.analyze(game.fen(), 12));
    } catch (error) {
      setTeacherError(error instanceof Error ? error.message : 'Teacher analysis failed');
      teacherRef.current?.dispose();
      teacherRef.current = null;
    } finally {
      setTeacherBusy(false);
    }
  };

  useEffect(() => () => teacherRef.current?.dispose(), []);

  const importPgn = () => {
    try {
      const parsed = parsePgn(pgnText);
      if (!parsed.moves.length) throw new Error('No moves found in that PGN.');
      requestRef.current += 1;
      setStartFen(parsed.startFen);
      setMoves(parsed.moves);
      setViewPly(parsed.moves.length);
      setEvalByPly(parsed.moves.map(() => null));
      setAnalysis(null);
      setManualResult(parsed.result === '*' ? null : parsed.result);
      setManualReason(parsed.result === '*' ? '' : 'Imported PGN result');
      setPgnOpen(false);
      setSelected(null);
      setSavedKey('');
      setGameId(null);
      notify(`Imported ${parsed.moves.length} plies.`);
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not read that PGN');
    }
  };

  const exportPgn = () => {
    try {
      const pgn = game.pgn(
        {
          White:
            opponent === 'ai-vs-ai'
              ? 'BottleNeckMaster A'
              : humanColor === 'w'
                ? 'You'
                : `${activeProfile?.name ?? 'Unit'} · G${opponentGeneration}`,
          Black:
            opponent === 'ai-vs-ai'
              ? 'BottleNeckMaster B'
              : humanColor === 'w'
                ? `${activeProfile?.name ?? 'Unit'} · G${opponentGeneration}`
                : 'You',
        },
        resultCode,
      );
      downloadText(`noughtmate-${moves.length}-plies.pgn`, pgn, 'application/x-chess-pgn');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Could not write the PGN');
    }
  };

  const evalPoints = useMemo(() => {
    if (analysis?.length) {
      return analysis.map((entry) => ({
        label: `${Math.floor(entry.ply / 2) + 1}${entry.ply % 2 === 0 ? '.' : '…'}`,
        value: Math.max(-900, Math.min(900, entry.evalCp)),
      }));
    }
    return evalByPly
      .map((value, index) => ({ label: `${Math.floor(index / 2) + 1}`, value }))
      .filter((entry): entry is { label: string; value: number } => entry.value != null)
      .map((entry) => ({ ...entry, value: Math.max(-900, Math.min(900, entry.value)) }));
  }, [analysis, evalByPly]);

  const sanMoves = useMemo(() => sanList(startFen, moves), [startFen, moves]);

  const pvSan = useMemo(() => {
    if (!thinking?.pv.length) return [];
    return sanList(game.fen(), thinking.pv).map((entry) => entry.san);
  }, [thinking, game]);

  const blunders = useMemo(() => {
    if (!analysis || analysis.length < 2) return [];
    const output: { ply: number; swing: number; san: string; before: number; after: number }[] = [];
    for (let index = 1; index < analysis.length; index += 1) {
      const before = analysis[index - 1].evalCp;
      const after = analysis[index].evalCp;
      const mover = index % 2 === 1 ? 1 : -1;
      const swing = (after - before) * mover;
      if (swing < -120) {
        output.push({ ply: index, swing, san: sanMoves[index - 1]?.san ?? moves[index - 1], before, after });
      }
    }
    return output.sort((a, b) => a.swing - b.swing).slice(0, 6);
  }, [analysis, sanMoves, moves]);

  const boardFen = shownGame.fen();
  const lastMove = shownGame.lastMove();
  const opponentLabel =
    opponent === 'human'
      ? 'Local opponent'
      : opponent === 'ai-vs-ai'
        ? 'AI vs AI'
        : opponent === 'random'
          ? 'Random mover'
          : opponent === 'checkpoint'
            ? `${activeProfile?.name ?? 'Unit'} · G${opponentGeneration}`
            : `${activeProfile?.name ?? 'Unit'} · G${opponentGeneration}`;

  return (
    <div className="page play-page">
      <div className="arena">
        <div className="board-column">
          <div className="board-top">
            <div>
              <span className="mono-label">OPPONENT</span>
              <strong>{opponentLabel}</strong>
            </div>
            <div className="board-top-tags">
              <Badge tone={opponent === 'human' ? 'neutral' : 'accent'}>
                {opponent === 'human' ? 'human' : `gen ${opponentGeneration}`}
              </Badge>
              {busy && <span className="thinking-pulse">thinking</span>}
              {!busy && thinking && <span className="mono-hint">depth {thinking.depth}</span>}
            </div>
          </div>

          <div className="board-with-eval">
            <EvalBar
              cp={
                thinking && isAiTurn && thinking.score != null
                  ? game.turn === 0
                    ? thinking.score
                    : -thinking.score
                  : evalByPly.length
                    ? evalByPly[evalByPly.length - 1] ?? 0
                    : 0
              }
              orientation={flipped ? 'black' : 'white'}
            />
            <Board
              fen={boardFen}
              theme={theme}
              orientation={flipped ? 'black' : 'white'}
              lastMove={lastMove ? { from: lastMove.move.from, to: lastMove.move.to } : null}
              selected={selected}
              targets={legalTargets}
              checkSquare={checkSquareFor(shownGame)}
              onSquareClick={onSquareClick}
              coordinates={settings.coordinates}
              interactive={live && !over && !busy && opponent !== 'ai-vs-ai' && (opponent === 'human' || game.turn === humanSide)}
            />
          </div>

          <div className="board-controls">
            <Button size="sm" onClick={resetGame}>
              New game
            </Button>
            <Button size="sm" onClick={() => setFlipped((value) => !value)}>
              Flip
            </Button>
            <Button size="sm" onClick={undo} disabled={!moves.length}>
              Undo
            </Button>
            <Button size="sm" onClick={resign} disabled={over || !moves.length || opponent === 'human'}>
              Resign
            </Button>
            <Button size="sm" variant="ghost" onClick={() => setPgnOpen((value) => !value)}>
              PGN
            </Button>
          </div>

          {promotion && (
            <div className="promotion" role="dialog" aria-label="Choose a promotion piece">
              <div className="promotion-card">
                <span className="mono-label">PROMOTE TO</span>
                <div className="promotion-options">
                  {PROMO_CHOICES.map((piece) => (
                    <button
                      key={piece}
                      onClick={() => {
                        applyHumanMove(promotion.from, promotion.to, piece);
                        setPromotion(null);
                      }}
                    >
                      <Piece type={piece} side={humanColor} />
                    </button>
                  ))}
                </div>
                <Button size="sm" variant="ghost" onClick={() => setPromotion(null)}>
                  Cancel
                </Button>
              </div>
            </div>
          )}

          {over && (
            <div className={`game-over ${resultCode === '1/2-1/2' ? 'draw' : ''}`}>
              <div>
                <span className="mono-label">GAME OVER</span>
                <strong>
                  {resultCode === '1/2-1/2'
                    ? 'Draw'
                    : resultCode === '1-0'
                      ? 'White wins'
                      : 'Black wins'}
                </strong>
                <span className="game-over-reason">{resultReason}</span>
              </div>
              <Button size="sm" onClick={resetGame}>
                Play again
              </Button>
            </div>
          )}

          {engineError && <div className="inline-error">{engineError}</div>}
        </div>

        <aside className="arena-side">
          <Panel title="Match setup" className="setup-panel">
            <Field label="Opponent">
              <select
                value={opponent}
                onChange={(event) => {
                  setOpponent(event.target.value as Opponent);
                  resetGame();
                }}
              >
                <option value="profile">My AI · current generation</option>
                <option value="checkpoint" disabled={!checkpoints.length}>
                  An earlier generation
                </option>
                <option value="human">Two humans</option>
                <option value="ai-vs-ai">AI vs AI</option>
                <option value="random">Random mover</option>
              </select>
            </Field>
            {opponent === 'checkpoint' && checkpoints.length > 0 && (
              <Field label="Generation">
                <select
                  value={checkpointId}
                  onChange={(event) => {
                    setCheckpointId(event.target.value);
                    resetGame();
                  }}
                >
                  {checkpoints.map((entry) => (
                    <option key={entry.id} value={entry.id}>
                      Generation {entry.generation} {entry.promoted ? '· promoted' : '· held'}
                    </option>
                  ))}
                </select>
              </Field>
            )}
            <Field label="You play">
              <Segmented
                options={[
                  { value: 'w', label: 'White' },
                  { value: 'b', label: 'Black' },
                ]}
                value={humanColor}
                onChange={(value) => {
                  setHumanColor(value);
                  setFlipped(value === 'b');
                  resetGame();
                }}
                ariaLabel="Choose your colour"
              />
            </Field>
            <div className="setup-note">
              {opponent === 'ai-vs-ai'
                ? 'Both sides are played by the selected model. Sit back and watch.'
                : opponent === 'human'
                  ? 'Pass the device between moves. No clocks, no accounts.'
                  : `The unit searches ${opponentDepth} ply with ${opponentNoise} cp of move noise.`}
            </div>
          </Panel>

          <Panel
            title="Engine readout"
            meta={thinking ? `depth ${thinking.depth}` : busy ? 'searching' : 'waiting'}
            actions={<Badge tone="neutral">local worker</Badge>}
          >
            {busy && !thinking ? (
              <div className="thinking-skeleton" aria-label="Engine calculating">
                <span />
                <span />
                <span />
              </div>
            ) : thinking ? (
              <div className="thinking-panel">
                <div className="thinking-metrics">
                  <span>
                    <em>eval</em>
                    {formatCp(thinking.score, thinking.mateIn)} pawns
                  </span>
                  <span>
                    <em>nodes</em>
                    {formatNumber(thinking.nodes)}
                  </span>
                  <span>
                    <em>time</em>
                    {formatDuration(thinking.timeMs)}
                  </span>
                </div>
                <div className="candidate-list">
                  {thinking.candidates.slice(0, 5).map((candidate, index) => {
                    const best = Math.abs(thinking.candidates[0].score) || 1;
                    const share = Math.max(6, 100 - (Math.abs(thinking.candidates[0].score - candidate.score) / 400) * 100);
                    return (
                      <div className={`candidate ${index === 0 ? 'best' : ''}`} key={candidate.uci}>
                        <span className="candidate-move">{candidate.san || candidate.uci}</span>
                        <span className="candidate-line">
                          {candidate.pv.slice(0, 3).join(' ')}
                        </span>
                        <span className="candidate-score">{formatCp(candidate.score)}</span>
                        <span className="candidate-bar">
                          <i style={{ width: `${share}%` }} />
                        </span>
                      </div>
                    );
                  })}
                </div>
                {pvSan.length > 0 && (
                  <div className="pv-line">
                    <span className="mono-label">PRINCIPAL VARIATION</span>
                    <p>{pvSan.join(' ')}</p>
                  </div>
                )}
              </div>
            ) : (
              <Empty title="No search yet">Make a move, or watch the unit think.</Empty>
            )}
          </Panel>

          {settings.teacherEnabled && (
            <Panel
              title="Teacher analysis"
              meta="Stockfish · analysis only"
              actions={
                <Button size="sm" onClick={() => void askTeacher()} disabled={teacherBusy}>
                  {teacherBusy ? 'Analysing…' : 'Ask teacher'}
                </Button>
              }
            >
              {teacherError ? (
                <div className="inline-error">{teacherError}</div>
              ) : teacher ? (
                <div className="thinking-panel">
                  <div className="thinking-metrics">
                    <span>
                      <em>eval</em>
                      {teacher.mateIn != null
                        ? `mate in ${Math.abs(teacher.mateIn)}`
                        : formatCp(teacher.scoreCp ?? 0)}
                    </span>
                    <span>
                      <em>depth</em>
                      {teacher.depth || '—'}
                    </span>
                    <span>
                      <em>best</em>
                      {teacher.bestMove ?? '—'}
                    </span>
                  </div>
                  {teacher.pv && (
                    <div className="pv-line">
                      <span className="mono-label">TEACHER LINE</span>
                      <p>{teacher.pv}</p>
                    </div>
                  )}
                </div>
              ) : (
                <p className="panel-note">
                  A separate Stockfish build can score the live position and suggest a line. It never
                  supplies a move to your unit; the engine above made its own choice.
                </p>
              )}
            </Panel>
          )}

          {pgnOpen && (
            <Panel title="PGN" meta="Import or export a finished game">
              <textarea
                value={pgnText}
                onChange={(event) => setPgnText(event.target.value)}
                placeholder={'[Event "..."]\n1. e4 e5 2. Nf3 ...'}
                rows={6}
              />
              <div className="pgn-actions">
                <Button size="sm" variant="primary" onClick={importPgn}>
                  Load PGN
                </Button>
                <Button size="sm" onClick={exportPgn}>
                  Download current
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    const ok = await copyText(game.pgn({}, resultCode));
                    notify(ok ? 'PGN copied.' : 'Clipboard is unavailable.');
                  }}
                >
                  Copy
                </Button>
              </div>
            </Panel>
          )}

          <Panel
            title="Move record"
            meta={`${moves.length} plies`}
            actions={
              viewPly !== moves.length ? (
                <Button size="sm" onClick={() => setViewPly(moves.length)}>
                  Back to live
                </Button>
              ) : null
            }
          >
            {sanMoves.length ? (
              <div className="move-table">
                {Array.from({ length: Math.ceil(sanMoves.length / 2) }).map((_, row) => (
                  <div className="move-row" key={row}>
                    <span className="move-number">{row + 1}.</span>
                    <button
                      className={viewPly === row * 2 + 1 ? 'active' : ''}
                      onClick={() => setViewPly(row * 2 + 1)}
                    >
                      {sanMoves[row * 2]?.san}
                    </button>
                    <button
                      className={viewPly === row * 2 + 2 ? 'active' : ''}
                      onClick={() => setViewPly(row * 2 + 2)}
                      disabled={!sanMoves[row * 2 + 1]}
                    >
                      {sanMoves[row * 2 + 1]?.san ?? ''}
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="The board is waiting">Choose an opponent and make a move.</Empty>
            )}
          </Panel>

          <Panel
            title="Review"
            meta={analysis ? `${analysis.length} positions` : 'depth 2'}
            actions={
              <Button size="sm" onClick={runAnalysis} disabled={analysing || !moves.length}>
                {analysing ? `Analysing ${analysisProgress}` : 'Analyse game'}
              </Button>
            }
          >
            {evalPoints.length > 1 ? (
              <>
                <LineChart
                  points={evalPoints}
                  height={130}
                  formatValue={(value) => `${(value / 100).toFixed(1)}`}
                  emptyLabel="Analyse the game to chart evaluations"
                  color="var(--copper)"
                />
                {blunders.length > 0 ? (
                  <ul className="blunder-list">
                    {blunders.map((entry) => (
                      <li key={entry.ply}>
                        <button onClick={() => setViewPly(entry.ply)}>
                          <span>{sanMoves[entry.ply - 1]?.san}</span>
                          <em>
                            {formatCp(entry.before)} → {formatCp(entry.after)}
                          </em>
                        </button>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="panel-note">
                    {analysis ? 'No swing larger than 1.2 pawns in this pass.' : 'Evaluation swing review.'}
                  </p>
                )}
              </>
            ) : (
              <Empty title="No review yet">
                Run a shallow pass over the game with the current model. This is the unit judging itself,
                not Stockfish.
              </Empty>
            )}
          </Panel>
        </aside>
      </div>

      <p className="arena-footnote">
        {startFenToName(startFen)} · {theme.name} board · moves calculated by BottleNeckMaster running in a
        Web Worker on this device. {settings.teacherEnabled
          ? 'The optional Stockfish teacher is available on request and never chooses a move.'
          : 'No external engine is loaded.'}
      </p>
    </div>
  );
}
