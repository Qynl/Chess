import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { Board } from '../components/Board';
import { Piece } from '../components/Piece';
import { Badge, Button, Empty, Field, Panel, Segmented } from '../components/ui';
import { EvalBar, LineChart } from '../components/charts';
import { MoveGrade, QualityTag } from '../components/review';
import { GameReport } from '../components/GameReport';
import { BOARD_THEMES, CheckpointRecord, GameRecord } from '../lib/types';
import { engine } from '../lib/engineClient';
import { buildGame, checkSquareFor, sanList, START_FEN } from '../lib/chess';
import { randomMove } from '../engine/search';
import { depthForGeneration, noiseForGeneration } from '../engine/training';
import { openingNameFor } from '../engine/openings';
import { SearchResult, chooseRootCandidate } from '../engine/search';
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
import {
  classifyMove,
  isBookMove,
  MoveReview,
  QUALITY_META,
  sacrificeCp,
} from '../lib/review';
import { describeSearch } from '../lib/insight';
import {
  paceCopy,
  randomMoverWindow,
  sampleThinkWindow,
  searchBudgetMs,
  settleMs,
  ThinkMood,
  ThinkWindow,
} from '../lib/pacing';

type Opponent = 'profile' | 'checkpoint' | 'human' | 'ai-vs-ai' | 'random';
type ThinkPace = 'instant' | 'human' | 'deep';

function mateInFromScore(score: number): number | null {
  if (Math.abs(score) < 99_000) return null;
  return Math.sign(score) * Math.ceil((100_000 - Math.abs(score)) / 2);
}

const plyWord = (count: number) => (count === 1 ? 'ply' : 'plies');

const PROMO_CHOICES = [5, 4, 3, 2];
/** How many plies a post-game pass grades. Enough for a normal game. */
const ANALYSIS_LIMIT = 120;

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
  const [thinkingFen, setThinkingFen] = useState('');
  const [choice, setChoice] = useState<{ fen: string; uci: string; san: string; score: number } | null>(null);
  const [lastMoveReview, setLastMoveReview] = useState<MoveReview | null>(null);
  const [reviews, setReviews] = useState<MoveReview[]>([]);
  const [thinkPace, setThinkPace] = useState<ThinkPace>('human');
  const [thinkSeconds, setThinkSeconds] = useState(0);
  const [thinkPlan, setThinkPlan] = useState<ThinkWindow | null>(null);
  const [turnEpoch, setTurnEpoch] = useState(0);
  const [lastThink, setLastThink] = useState<ThinkWindow | null>(null);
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
  const movesRef = useRef<string[]>([]);
  const gameCreatedAtRef = useRef<number | null>(null);
  const autoReviewRef = useRef('');

  useEffect(() => {
    movesRef.current = moves;
  }, [moves]);

  const invalidateAnalysis = useCallback(() => {
    analysisRef.current += 1;
    setAnalysing(false);
    setAnalysisProgress(0);
    setAnalysis(null);
  }, []);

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
      setReviews([]);
      setLastMoveReview(null);
      setSavedKey('');
      gameCreatedAtRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!checkpoints.length) return;
    setCheckpointId((previous) => previous || checkpoints[0].id);
  }, [checkpoints]);

  const resetGame = useCallback(() => {
    requestRef.current += 1;
    analysisRef.current += 1;
    autoReviewRef.current = '';
    savedRef.current = '';
    setStartFen(START_FEN);
    setMoves([]);
    setViewPly(0);
    setSelected(null);
    setPromotion(null);
    setThinking(null);
    setThinkingFen('');
    setLastMoveReview(null);
    setReviews([]);
    setThinkSeconds(0);
    setThinkPlan(null);
    setLastThink(null);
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
    gameCreatedAtRef.current = null;
    setPgnOpen(false);
    setPgnText('');
  }, []);

  const commitAiMove = useCallback(
    (uci: string, whiteScore: number | null, review?: MoveReview | null) => {
      invalidateAnalysis();
      setMoves((previous) => [...previous, uci]);
      setViewPly(moves.length + 1);
      setEvalByPly((previous) => {
        const next = previous.slice(0, moves.length);
        next.push(whiteScore);
        return next;
      });
      if (review) {
        setReviews((previous) =>
          [...previous.filter((entry) => entry.ply !== review.ply), review].sort((a, b) => a.ply - b.ply),
        );
        setLastMoveReview(review);
      }
    },
    [moves.length, invalidateAnalysis],
  );

  useEffect(() => {
    if (!isAiTurn || over || !live) return;
    const token = (requestRef.current += 1);
    const turn = game.turn as 0 | 1;
    const fen = game.fen();
    const history = game.hashHistory();
    const startedAt = Date.now();
    const mood: ThinkMood = thinkPace === 'instant' ? 'quick' : thinkPace;
    const legalMoves = game.legalMoves().length;
    // A fresh window every turn: sometimes a snap reply, sometimes a long
    // think. Forced moves and book moves are quick, the way people play them.
    const plan =
      opponent === 'random'
        ? randomMoverWindow()
        : sampleThinkWindow(mood, {
            forced: legalMoves <= 1,
            book: isBookMove(startFen, moves),
            legalMoves,
            ply: moves.length,
          });
    const budget = plan.ms;
    setThinking(null);
    setThinkingFen(fen);
    setChoice(null);
    setEngineError(null);
    setThinkPlan(plan);
    setLastThink(null);
    setBusy(true);
    let timer: number | undefined;
    let commitTimer: number | undefined;

    // One clock owns the whole turn: wait out the window, then commit.
    const holdAndCommit = async (commit: () => void) => {
      const remaining = settleMs(budget - (Date.now() - startedAt));
      await new Promise<void>((resolve) => {
        commitTimer = window.setTimeout(resolve, remaining);
      });
      if (token !== requestRef.current) return;
      setLastThink({ ms: Date.now() - startedAt, label: plan.label });
      setThinkPlan(null);
      commit();
    };

    const run = async () => {
      if (token !== requestRef.current) return;
      try {
        if (opponent === 'random') {
          await holdAndCommit(() => {
            const move = randomMove(game.position);
            if (!move) return;
            const uci = `${'abcdefgh'[move.from & 15]}${(move.from >> 4) + 1}${'abcdefgh'[move.to & 15]}${(move.to >> 4) + 1}${move.promo ? PIECE_LETTERS[move.promo] : ''}`;
            commitAiMove(uci, null);
          });
          return;
        }

        // Human pace is not a cosmetic delay: the unit gets a real,
        // time-limited search at a deeper root than its trained baseline.
        // One extra ply over the old setting: the same model, but it now
        // sees the reply to its threat before it commits.
        const searchDepth = Math.min(
          6,
          opponentDepth + (thinkPace === 'human' ? 3 : thinkPace === 'deep' ? 4 : 0),
        );
        // The search gets part of the window, never all of it. The rest is the
        // visible pause after the engine already knows its move.
        const searchTime = searchBudgetMs(budget, mood);
        const result = await engine().think({
          fen,
          weights: opponentWeights,
          depth: searchDepth,
          noiseCp: 0,
          nodeLimit: searchDepth <= 2 ? 24_000 : searchDepth === 3 ? 120_000 : 320_000,
          timeMs: searchTime,
          history,
          exactRoot: true,
          maxCandidates: 24,
          wantSan: true,
        });
        if (token !== requestRef.current) return;
        setThinking(result);
        const best = result.candidates[0];
        if (!best) {
          const bestUci = result.bestUci;
          if (!bestUci) {
            setThinkPlan(null);
            return;
          }
          const whiteCp = turn === 0 ? result.score : -result.score;
          await holdAndCommit(() => commitAiMove(bestUci, whiteCp));
          return;
        }

        // The profile's noise is real: choose among the moves it can justify,
        // not always the engine's first line.
        const chosen = chooseRootCandidate(result.candidates, opponentNoise) ?? best;
        setChoice({ fen, uci: chosen.uci, san: chosen.san || chosen.uci, score: chosen.score });
        let review: MoveReview | null = null;
        const move = game.position.moveFromUci(chosen.uci);
        if (move) {
          const before = game.position.clone();
          const after = game.position.clone();
          after.makeMove(move);
          review = classifyMove({
            ply: moves.length + 1,
            uci: chosen.uci,
            san: chosen.san || chosen.uci,
            bestUci: best.uci,
            bestSan: best.san || best.uci,
            bestCp: best.score,
            playedCp: chosen.score,
            secondCp: result.candidates[1]?.score ?? null,
            legalMoves: before.legalMoves().length,
            inBook: isBookMove(startFen, [...moves, chosen.uci]),
            sacrificeCp: sacrificeCp(before, after, turn),
            bestMateIn: mateInFromScore(best.score),
            playedMateIn: mateInFromScore(chosen.score),
            evalBeforeWhite: turn === 0 ? best.score : -best.score,
            evalAfterWhite: turn === 0 ? chosen.score : -chosen.score,
          });
        }

        // A human would not snap the move the instant the search finishes.
        const whiteCp = review
          ? review.evalAfterWhite
          : turn === 0
            ? chosen.score
            : -chosen.score;
        await holdAndCommit(() => commitAiMove(chosen.uci, whiteCp, review));
      } catch (error) {
        if (token === requestRef.current) {
          setThinkPlan(null);
          setEngineError(error instanceof Error ? error.message : 'The engine failed to produce a move');
        }
      } finally {
        if (token === requestRef.current) setBusy(false);
      }
    };

    // A short paint delay, small enough to sit inside every plan window.
    timer = window.setTimeout(() => void run(), 60);
    return () => {
      window.clearTimeout(timer);
      if (commitTimer) window.clearTimeout(commitTimer);
      requestRef.current += 1;
      setThinkPlan(null);
      setBusy(false);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [moves.length, live, over, opponent, humanColor, isAiTurn, checkpointId, turnEpoch]);

  useEffect(() => {
    if (!busy) {
      setThinkSeconds(0);
      return;
    }
    setThinkSeconds(0);
    const interval = window.setInterval(() => setThinkSeconds((value) => value + 0.1), 100);
    return () => window.clearInterval(interval);
  }, [busy]);

  const gradeHumanMove = useCallback(
    async (input: {
      beforeFen: string;
      uci: string;
      san: string;
      ply: number;
      turn: 0 | 1;
      line: string[];
    }) => {
      if (!activeProfile) return;
      try {
        const result = await engine().think({
          fen: input.beforeFen,
          weights: activeProfile.weights,
          depth: 2,
          nodeLimit: 18_000,
          exactRoot: true,
          maxCandidates: 24,
          wantSan: true,
        });
        // The board may have moved on (undo, new game) while the grade ran.
        if (movesRef.current[input.ply - 1] !== input.uci) return;
        const best = result.candidates[0];
        const played = result.candidates.find((candidate) => candidate.uci === input.uci);
        if (!best || !played) return;
        const before = buildGame(input.beforeFen, []).position;
        const after = before.clone();
        const move = after.moveFromUci(input.uci);
        if (!move) return;
        after.makeMove(move);
        const review = classifyMove({
          ply: input.ply,
          uci: input.uci,
          san: input.san,
          bestUci: best.uci,
          bestSan: best.san || best.uci,
          bestCp: best.score,
          playedCp: played.score,
          secondCp: result.candidates[1]?.score ?? null,
          legalMoves: before.legalMoves().length,
          inBook: isBookMove(startFen, input.line),
          sacrificeCp: sacrificeCp(before, after, input.turn),
          bestMateIn: mateInFromScore(best.score),
          playedMateIn: mateInFromScore(played.score),
          evalBeforeWhite: input.turn === 0 ? best.score : -best.score,
          evalAfterWhite: input.turn === 0 ? played.score : -played.score,
        });
        setReviews((previous) =>
          [...previous.filter((entry) => entry.ply !== review.ply), review].sort((a, b) => a.ply - b.ply),
        );
        setEvalByPly((previous) => {
          const next = previous.slice();
          next[input.ply - 1] = review.evalAfterWhite;
          return next;
        });
        // Only the newest move can be the "last move". A grade that arrives
        // after the reply must not relabel the board's current tag.
        if (movesRef.current.length === input.ply) setLastMoveReview(review);
      } catch {
        // Live grading is best-effort; the manual game review still works.
      }
    },
    [activeProfile, startFen],
  );

  const applyHumanMove = useCallback(
    (from: number, to: number, promo = 0) => {
      const legal = game.legalMoves();
      const move = legal.find((entry) => entry.from === from && entry.to === to && (!entry.promo || entry.promo === promo));
      if (!move) return;
      const uci = `${'abcdefgh'[move.from & 15]}${(move.from >> 4) + 1}${'abcdefgh'[move.to & 15]}${
        (move.to >> 4) + 1
      }${move.promo ? PIECE_LETTERS[move.promo] : ''}`;
      const ply = moves.length + 1;
      const beforeFen = game.fen();
      const turn = game.turn as 0 | 1;
      const san = moveToSan(game.position, move);
      invalidateAnalysis();
      setMoves((previous) => [...previous, uci]);
      setViewPly(ply);
      setEvalByPly((previous) => {
        const next = previous.slice(0, moves.length);
        next.push(null);
        return next;
      });
      setSelected(null);
      setThinking(null);
      setLastThink(null);
      // Give the AI's own search the worker first, then grade the human move
      // once the reply is already on its way. The grade is a courtesy, not
      // part of the opponent's thinking time.
      window.setTimeout(
        () => void gradeHumanMove({ beforeFen, uci, san, ply, turn, line: [...moves, uci] }),
        500,
      );
    },
    [game, moves, gradeHumanMove, invalidateAnalysis],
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

  const tryBoardMove = (from: number, to: number) => {
    if (!live || over || busy || opponent === 'ai-vs-ai') return;
    if (opponent !== 'human' && game.turn !== humanSide) return;
    const target = game.legalMoves().find((move) => move.from === from && move.to === to);
    if (!target) return;
    if (target.promo) {
      setSelected(from);
      setPromotion({ from, to });
      return;
    }
    applyHumanMove(from, to);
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
    autoReviewRef.current = '';
    invalidateAnalysis();
    let remove = 1;
    if (opponent !== 'human' && opponent !== 'ai-vs-ai') {
      remove = game.turn === humanSide ? 2 : 1;
    }
    const nextLength = Math.max(0, moves.length - remove);
    setMoves(moves.slice(0, nextLength));
    setViewPly(nextLength);
    setEvalByPly(evalByPly.slice(0, nextLength));
    setReviews((previous) => previous.filter((review) => review.ply <= nextLength));
    setLastMoveReview(null);
    setSelected(null);
    setThinking(null);
    setThinkingFen('');
    setChoice(null);
    setThinkPlan(null);
    setLastThink(null);
    setManualResult(null);
    setSavedKey('');
    savedRef.current = '';
    setGameId(null);
    gameCreatedAtRef.current = null;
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
    const analysisKey = analysis ? analysis.map((entry) => entry.evalCp).join(',') : 'none';
    const key = `${startFen}|${moves.join(' ')}|${resultCode}|${analysisKey}`;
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
    const createdAt = gameCreatedAtRef.current ?? Date.now();
    gameCreatedAtRef.current = createdAt;
    const record: GameRecord = {
      id: gameId ?? makeId('game'),
      profileId: activeProfile?.id ?? 'local',
      createdAt,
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
    setAnalysisProgress(0);
    const limit = Math.min(moves.length, ANALYSIS_LIMIT);
    const replay = buildGame(startFen, []);
    const collected: { ply: number; evalCp: number }[] = [];
    const graded: MoveReview[] = [];
    try {
      for (let index = 0; index < limit; index += 1) {
        if (analysisRef.current !== token) break;
        const state = replay.status();
        if (state.over) break;
        const positionBefore = replay.position.clone();
        const turn = positionBefore.turn as 0 | 1;
        const result = await engine().think({
          fen: replay.fen(),
          weights: activeProfile.weights,
          depth: 3,
          nodeLimit: 45_000,
          exactRoot: true,
          maxCandidates: 40,
          wantSan: true,
        });
        if (analysisRef.current !== token) break;
        const best = result.candidates[0];
        const played = result.candidates.find((candidate) => candidate.uci === moves[index]);
        let evalAfterWhite = turn === 0 ? result.score : -result.score;
        if (best && played) {
          const after = positionBefore.clone();
          const move = after.moveFromUci(moves[index]);
          if (move) after.makeMove(move);
          evalAfterWhite = turn === 0 ? played.score : -played.score;
          graded.push(
            classifyMove({
              ply: index + 1,
              uci: moves[index],
              san: sanMoves[index]?.san ?? moves[index],
              bestUci: best.uci,
              bestSan: best.san || best.uci,
              bestCp: best.score,
              playedCp: played.score,
              secondCp: result.candidates[1]?.score ?? null,
              legalMoves: positionBefore.legalMoves().length,
              inBook: isBookMove(startFen, moves.slice(0, index + 1)),
              sacrificeCp: sacrificeCp(positionBefore, after, turn),
              bestMateIn: mateInFromScore(best.score),
              playedMateIn: mateInFromScore(played.score),
              evalBeforeWhite: turn === 0 ? best.score : -best.score,
              evalAfterWhite,
            }),
          );
        }
        collected.push({ ply: index, evalCp: evalAfterWhite });
        replay.playUci(moves[index]);
        setAnalysisProgress(index + 1);
      }
      if (analysisRef.current === token) {
        setAnalysis(collected);
        setReviews(graded);
        setLastMoveReview(null);
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Analysis failed');
    } finally {
      if (analysisRef.current === token) setAnalysing(false);
    }
  };

  // A finished game gets its report without a click, like a post-game review.
  const reviewKey = useMemo(
    () => (over && moves.length > 1 ? `${startFen}|${moves.join(' ')}|${resultCode}` : ''),
    [over, startFen, moves, resultCode],
  );
  useEffect(() => {
    if (!reviewKey || analysing || analysis) return;
    if (autoReviewRef.current === reviewKey) return;
    autoReviewRef.current = reviewKey;
    void runAnalysis();
    // Each finished game is graded once; the key guards the repeat.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reviewKey, analysing, analysis]);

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
      autoReviewRef.current = '';
      // A new import ends any turn already in flight. The epoch is part of the
      // turn effect's deps, so it always re-runs, even at the same ply count.
      setTurnEpoch((value) => value + 1);
      setBusy(false);
      setThinking(null);
      setThinkingFen('');
      setChoice(null);
      setEngineError(null);
      invalidateAnalysis();
      setStartFen(parsed.startFen);
      setMoves(parsed.moves);
      setViewPly(parsed.moves.length);
      setEvalByPly(parsed.moves.map(() => null));
      setReviews([]);
      setLastMoveReview(null);
      setManualResult(parsed.result === '*' ? null : parsed.result);
      setManualReason(parsed.result === '*' ? '' : 'Imported PGN result');
      setPgnOpen(false);
      setSelected(null);
      setSavedKey('');
      setGameId(null);
      setThinkPlan(null);
      setLastThink(null);
      gameCreatedAtRef.current = null;
      notify(`Imported ${parsed.moves.length} ${plyWord(parsed.moves.length)}.`);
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
    return sanList(thinkingFen || game.fen(), thinking.pv).map((entry) => entry.san);
  }, [thinking, thinkingFen, game]);

  const thoughtStory = useMemo(
    () =>
      thinking && thinkingFen
        ? describeSearch(
            thinkingFen,
            thinking,
            activeProfile?.weights ?? {},
            choice && choice.fen === thinkingFen ? choice : undefined,
          )
        : null,
    [thinking, thinkingFen, activeProfile, choice],
  );

  const readoutCandidates = useMemo(() => {
    if (!thinking) return [];
    const list = thinking.candidates.slice(0, 5);
    if (choice && choice.fen === thinkingFen) {
      const picked = thinking.candidates.find((candidate) => candidate.uci === choice.uci);
      if (picked && !list.some((candidate) => candidate.uci === picked.uci)) list.push(picked);
    }
    return list;
  }, [thinking, choice, thinkingFen]);

  const reviewByPly = useMemo(() => new Map(reviews.map((review) => [review.ply, review])), [reviews]);
  const openingName = useMemo(
    () => (startFen === START_FEN ? openingNameFor(moves) : null),
    [startFen, moves],
  );
  const whiteName =
    opponent === 'ai-vs-ai'
      ? 'BottleNeckMaster A'
      : humanColor === 'w'
        ? 'You'
        : `${activeProfile?.name ?? 'Unit'} · G${opponentGeneration}`;
  const blackName =
    opponent === 'ai-vs-ai'
      ? 'BottleNeckMaster B'
      : humanColor === 'w'
        ? `${activeProfile?.name ?? 'Unit'} · G${opponentGeneration}`
        : 'You';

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
              {lastMoveReview && <QualityTag quality={lastMoveReview.quality} compact />}
              {busy ? (
                <span
                  className="thinking-pulse"
                  title={
                    thinkPlan
                      ? `${thinkPlan.label} · planned ${(thinkPlan.ms / 1000).toFixed(1)} s this turn`
                      : undefined
                  }
                >
                  thinking · {thinkSeconds.toFixed(1)}s
                </span>
              ) : lastThink ? (
                <span className="mono-hint" title={lastThink.label}>
                  thought {(lastThink.ms / 1000).toFixed(1)}s
                </span>
              ) : thinking ? (
                <span className="mono-hint">depth {thinking.depth}</span>
              ) : null}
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
              onMoveAttempt={tryBoardMove}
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
              <div className="game-over-actions">
                {moves.length > 1 && (
                  <Button
                    size="sm"
                    onClick={() => {
                      document.getElementById('game-report')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
                      if (!analysis && !analysing) void runAnalysis();
                    }}
                  >
                    Game report
                  </Button>
                )}
                <Button size="sm" onClick={resetGame}>
                  Play again
                </Button>
              </div>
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
            <Field label="Unit pace" hint="Different every move">
              <Segmented
                options={[
                  { value: 'instant', label: 'Quick' },
                  { value: 'human', label: 'Human' },
                  { value: 'deep', label: 'Deep' },
                ]}
                value={thinkPace}
                onChange={setThinkPace}
                ariaLabel="Unit thinking pace"
              />
            </Field>
            <div className="setup-note">
              {opponent === 'ai-vs-ai'
                ? 'Both sides are played by the selected model. Sit back and watch.'
                : opponent === 'human'
                  ? 'Pass the device between moves. No clocks, no accounts.'
                  : opponent === 'random'
                    ? 'Random mover: any legal move goes, but it still takes its time like a person.'
                    : thinkPace === 'instant'
                      ? `${paceCopy('quick')} It uses its trained ${opponentDepth}-ply search with ${opponentNoise} cp of move noise.`
                      : `${paceCopy(thinkPace)} It looks beyond its ${opponentDepth}-ply baseline and adds ${opponentNoise} cp of move noise.${busy && thinkPlan ? ` This move is a ${thinkPlan.label}.` : ''}`}
            </div>
          </Panel>

          <Panel
            title="Engine readout"
            meta={
              thinkPlan
                ? `${thinkPlan.label} · ${(thinkPlan.ms / 1000).toFixed(1)} s`
                : thinking
                  ? `depth ${thinking.depth}`
                  : busy
                    ? 'searching'
                    : 'waiting'
            }
            actions={<Badge tone="neutral">local worker</Badge>}
          >
            {busy && !thinking ? (
              <div>
                <div className="thinking-skeleton" aria-label="Engine calculating">
                  <span />
                  <span />
                  <span />
                </div>
                {thinkPlan && (
                  <p className="panel-note">
                    {thinkPlan.label} · about {(thinkPlan.ms / 1000).toFixed(1)} s this turn, the way a person
                    answers some moves fast and others slowly.
                  </p>
                )}
              </div>
            ) : thinking ? (
              <div className="thinking-panel">
                <div className="thinking-metrics">
                  <span>
                    <em>eval</em>
                    {formatCp(thinking.score, thinking.mateIn)}
                    {thinking.mateIn == null ? ' pawns' : ''}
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
                {thoughtStory && <p className="thought-headline">{thoughtStory.headline}</p>}
                <div className="candidate-list">
                  {readoutCandidates.map((candidate, index) => {
                    const share = Math.max(6, 100 - (Math.abs(thinking.candidates[0].score - candidate.score) / 400) * 100);
                    const picked = choice?.fen === thinkingFen && choice.uci === candidate.uci;
                    return (
                      <div
                        className={`candidate ${index === 0 ? 'best' : ''} ${picked ? 'chosen' : ''}`}
                        key={candidate.uci}
                      >
                        <span className="candidate-move">
                          {candidate.san || candidate.uci}
                          {picked && <em className="chosen-mark">played</em>}
                        </span>
                        <span className="candidate-line">
                          {(candidate.pvSan ?? candidate.pv).slice(1, 4).join(' ')}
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
                    <span className="mono-label">
                      {thinking && choice && choice.uci !== thinking.bestUci
                        ? 'TOP CHOICE LINE'
                        : 'PRINCIPAL VARIATION'}
                    </span>
                    <p>{pvSan.join(' ')}</p>
                  </div>
                )}
                {thoughtStory && (
                  <div className="thought-narrative">
                    {thoughtStory.lines.slice(0, 3).map((line, index) => (
                      <p key={index}>{line}</p>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <Empty title="No search yet">Make a move, or watch the unit think.</Empty>
            )}
                            {busy && thinking && thinkPlan && (
                  <p className="panel-note">
                    The search ran for {formatDuration(thinking.timeMs)} at depth {thinking.depth}. This turn is a{' '}
                    {thinkPlan.label} of about {(thinkPlan.ms / 1000).toFixed(1)} s, so the move lands when the
                    window ends.
                  </p>
                )}
                {lastMoveReview && (
                  <div className={`last-move-review tone-${QUALITY_META[lastMoveReview.quality].tone}`}>
                <div className="last-move-review-head">
                  <QualityTag quality={lastMoveReview.quality} />
                  <span className="mono-hint">graded move</span>
                </div>
                <p>{lastMoveReview.note}</p>
              </div>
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
            meta={`${moves.length} ${plyWord(moves.length)}`}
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
                      <span className="move-san">
                        <MoveGrade review={reviewByPly.get(row * 2 + 1)} />
                        {sanMoves[row * 2]?.san}
                      </span>
                    </button>
                    <button
                      className={viewPly === row * 2 + 2 ? 'active' : ''}
                      onClick={() => setViewPly(row * 2 + 2)}
                      disabled={!sanMoves[row * 2 + 1]}
                    >
                      <span className="move-san">
                        <MoveGrade review={reviewByPly.get(row * 2 + 2)} />
                        {sanMoves[row * 2 + 1]?.san ?? ''}
                      </span>
                    </button>
                  </div>
                ))}
              </div>
            ) : (
              <Empty title="The board is waiting">Choose an opponent and make a move.</Empty>
            )}
                    </Panel>

          {!over && evalPoints.length > 1 && (
            <Panel title="Evaluation" meta={`${evalPoints.length} plies`}>
              <LineChart
                points={evalPoints}
                height={130}
                zeroLine
                formatValue={(value) => (value / 100).toFixed(1)}
                emptyLabel="Make a move to start the graph"
                color="var(--copper)"
              />
              <p className="panel-note">From White’s side. The full report opens when the game ends.</p>
            </Panel>
          )}
        </aside>
      </div>

      {over && moves.length > 1 && (
        <GameReport
          result={resultCode}
          reason={resultReason || 'Finished'}
          plies={moves.length}
          whiteName={whiteName}
          blackName={blackName}
          opening={openingName}
          sans={sanMoves.map((entry) => entry.san)}
          reviews={reviews}
          points={evalPoints}
          analysing={analysing}
          progress={analysisProgress}
          total={Math.min(moves.length, ANALYSIS_LIMIT)}
          onAnalyse={() => void runAnalysis()}
          onSelect={(ply) => {
            setViewPly(ply);
            // The report sits below the arena. Show the board the chosen move
            // belongs to instead of changing an off-screen position.
            document.querySelector('.board-with-eval')?.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }}
        />
      )}

      <p className="arena-footnote">
        {startFenToName(startFen)} · {theme.name} board · moves calculated by BottleNeckMaster running in a
        Web Worker on this device. {settings.teacherEnabled
          ? 'The optional Stockfish teacher is available on request and never chooses a move.'
          : 'No external engine is loaded.'}
      </p>
    </div>
  );
}
