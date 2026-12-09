import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '../state/AppContext';
import { Board, BoardTarget } from '../components/Board';
import { Badge, Button, Empty, Panel, ProgressBar, Segmented } from '../components/ui';
import { EvalBar } from '../components/charts';
import { QualityTag } from '../components/review';
import { LESSONS, Lesson, loadLessonsDone, saveLessonsDone } from '../lib/lessons';
import { BOARD_THEMES } from '../lib/types';
import { Game } from '../engine/game';
import { Position, moveToSan } from '../engine/position';
import { QUEEN, parseSquare, pieceColor, moveToUci } from '../engine/constants';
import { buildGame, checkSquareFor, sanList, START_FEN } from '../lib/chess';
import { evaluateWhite } from '../engine/eval';
import { engine } from '../lib/engineClient';
import { SearchResult, chooseRootCandidate } from '../engine/search';
import {
  accuracyFor,
  classifyMove,
  isBookMove,
  MoveQuality,
  MoveReview,
  QUALITY_META,
  qualityCounts,
  sacrificeCp,
} from '../lib/review';
import { coachingNote, describeSearch } from '../lib/insight';
import { handoffGame } from '../lib/handoff';
import { MATE_SCORE } from '../engine/constants';

type Mode = 'lessons' | 'practice';
type Tone = 'good' | 'bad' | 'neutral';

interface Feedback {
  tone: Tone;
  title: string;
  text: string;
  quality?: MoveQuality;
}

function mateInFromScore(score: number): number | null {
  if (Math.abs(score) < MATE_SCORE - 1000) return null;
  return Math.sign(score) * Math.ceil((MATE_SCORE - Math.abs(score)) / 2);
}

function arrowFor(uci: string | undefined): { from: number; to: number } | null {
  if (!uci || uci.length < 4) return null;
  const from = parseSquare(uci.slice(0, 2));
  const to = parseSquare(uci.slice(2, 4));
  if (from < 0 || to < 0) return null;
  return { from, to };
}

function pickLegal(from: number, to: number, fen: string) {
  const game = new Game(fen);
  const moves = game.legalMoves().filter((move) => move.from === from && move.to === to);
  if (!moves.length) return { game, move: null, san: '', afterFen: '', uci: '', status: game.status() };
  const move = moves.find((entry) => !entry.promo) ?? moves.find((entry) => entry.promo === QUEEN) ?? moves[0];
  const san = moveToSan(game.position, move);
  game.playMove(move);
  return {
    game,
    move,
    san,
    afterFen: game.fen(),
    uci: moveToUci(move),
    status: game.status(),
  };
}

export function Learn() {
  const { activeProfile, settings, notify } = useApp();
  const [mode, setMode] = useState<Mode>('lessons');
  const [index, setIndex] = useState(0);
  const [boardFen, setBoardFen] = useState(LESSONS[0].fen);
  const [selected, setSelected] = useState<number | null>(null);
  const [solved, setSolved] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [hintLevel, setHintLevel] = useState(0);
  const [arrow, setArrow] = useState<{ from: number; to: number } | null>(null);
  const [attempts, setAttempts] = useState(0);
  const [done, setDone] = useState<Set<string>>(() => loadLessonsDone());
  const [lessonFlipped, setLessonFlipped] = useState(false);

  const [practiceMoves, setPracticeMoves] = useState<string[]>([]);
  const [practiceReviews, setPracticeReviews] = useState<MoveReview[]>([]);
  const [practiceFeedback, setPracticeFeedback] = useState<Feedback | null>(null);
  const [practiceArrow, setPracticeArrow] = useState<{ from: number; to: number } | null>(null);
  const [practiceCoach, setPracticeCoach] = useState<SearchResult | null>(null);
  const [practiceThinking, setPracticeThinking] = useState(false);
  const [coachBusy, setCoachBusy] = useState(false);
  const [practiceHint, setPracticeHint] = useState<string>('');
  const [practiceFlipped, setPracticeFlipped] = useState(false);

  const coachToken = useRef(0);
  const replyToken = useRef(0);

  const theme = BOARD_THEMES.find((entry) => entry.id === settings.boardTheme) ?? BOARD_THEMES[0];
  const lesson: Lesson = LESSONS[index];
  const weights = activeProfile?.weights ?? {};
  const practiceGame = useMemo(() => buildGame(START_FEN, practiceMoves), [practiceMoves]);
  const practiceOver = practiceGame.status();
  const practiceEval = useMemo(() => {
    try {
      return practiceCoach ? practiceCoach.score : evaluateWhite(practiceGame.position, weights);
    } catch {
      return 0;
    }
  }, [practiceCoach, practiceGame, weights]);

  const resetLessonState = useCallback(
    (next: Lesson) => {
      setBoardFen(next.fen);
      setSelected(null);
      setSolved(false);
      setFeedback(null);
      setHintLevel(0);
      setArrow(null);
      setAttempts(0);
    },
    [],
  );

  useEffect(() => {
    resetLessonState(LESSONS[index]);
  }, [index, resetLessonState]);

  const lessonPosition = useMemo(() => {
    try {
      return new Position(boardFen);
    } catch {
      return new Position(START_FEN);
    }
  }, [boardFen]);

  const lessonTargets: BoardTarget[] = useMemo(() => {
    if (selected == null) return [];
    return lessonPosition
      .legalMoves()
      .filter((move) => move.from === selected)
      .map((move) => ({
        square: move.to,
        capture: Boolean(lessonPosition.board[move.to]) || (move.flags & 2) !== 0,
      }));
  }, [lessonPosition, selected]);

  const attemptLesson = useCallback(
    (from: number, to: number) => {
      if (solved) return;
      const played = pickLegal(from, to, lesson.fen);
      if (!played.move) {
        setSelected(null);
        return;
      }
      const won =
        lesson.kind === 'mate'
          ? played.status.over && played.status.reason.toLowerCase().includes('checkmate')
          : lesson.solutions.includes(played.uci);
      setSelected(null);
      if (!won) {
        const meta = QUALITY_META.unknown;
        setAttempts((value) => value + 1);
        setFeedback({
          tone: 'bad',
          title: `${played.san} is not the move`,
          text:
            attempts >= 1
              ? `Look again: ${lesson.hints[0]} Use the hint button if you want the next clue.`
              : `That move is legal, but it does not achieve the goal. ${meta.blurb} The task is: ${lesson.goal}`,
        });
        setHintLevel((value) => Math.max(value, 1));
        return;
      }
      setBoardFen(played.afterFen);
      setSolved(true);
      setAttempts((value) => value + 1);
      setArrow(null);
      setFeedback({
        tone: 'good',
        title: `${played.san} — solved`,
        text: 'You found it. The reason it works, and the habit to take away, are below.',
      });
      const next = new Set(done);
      next.add(lesson.id);
      setDone(next);
      saveLessonsDone(next);
    },
    [attempts, done, lesson, solved],
  );

  const handleLessonSquare = (square: number) => {
    if (solved) return;
    if (selected != null) {
      const target = lessonPosition.legalMoves().find((move) => move.from === selected && move.to === square);
      if (target) {
        attemptLesson(selected, square);
        return;
      }
    }
    const piece = lessonPosition.board[square];
    if (piece && pieceColor(piece) === lessonPosition.turn) setSelected(square);
    else setSelected(null);
  };

  const revealHint = () => {
    const next = Math.min(3, hintLevel + 1);
    setHintLevel(next);
    if (next === 3) setArrow(arrowFor(lesson.solutions[0]));
    setFeedback({
      tone: 'neutral',
      title: `Clue ${next} of 3`,
      text: lesson.hints[next - 1],
    });
  };

  const goToLesson = (next: number) => {
    setIndex(next);
    setFeedback(null);
  };

  const nextLesson = () => {
    goToLesson((index + 1) % LESSONS.length);
  };

  const resetLesson = () => {
    resetLessonState(lesson);
    setBoardFen(lesson.fen);
  };

  // ------------------------------------------------------------------
  // Practice mode: you are White, the unit is Black, with a coach.
  // ------------------------------------------------------------------

  const practiceStatus = practiceGame.status();
  const practiceTargets: BoardTarget[] = useMemo(() => {
    if (selected == null) return [];
    return practiceGame
      .legalMoves()
      .filter((move) => move.from === selected)
      .map((move) => ({
        square: move.to,
        capture: Boolean(practiceGame.position.board[move.to]) || (move.flags & 2) !== 0,
      }));
  }, [practiceGame, selected]);

  const resetPractice = useCallback(() => {
    coachToken.current += 1;
    replyToken.current += 1;
    setPracticeMoves([]);
    setPracticeReviews([]);
    setPracticeFeedback(null);
    setPracticeArrow(null);
    setPracticeCoach(null);
    setPracticeThinking(false);
    setPracticeHint('');
    setSelected(null);
    setCoachBusy(false);
  }, []);

  const practiceReview = useCallback(
    (uci: string, san: string, fenBefore: string, mover: 0 | 1, ply: number) => {
      if (!practiceCoach || !practiceCoach.candidates.length) {
        setPracticeFeedback({
          tone: 'neutral',
          title: san,
          text: 'The coach is still reading the position. Make the move and keep going — a full review is one click away in the arena.',
        });
        return;
      }
      const best = practiceCoach.candidates[0];
      const played = practiceCoach.candidates.find((candidate) => candidate.uci === uci);
      if (!played) return;
      const positionBefore = new Position(fenBefore);
      const legalCount = positionBefore.legalMoves().length;
      const positionAfter = positionBefore.clone();
      const move = positionAfter.legalMoves().find((entry) => moveToUci(entry) === uci);
      if (!move) return;
      positionAfter.makeMove(move);
      const review = classifyMove({
        ply,
        uci,
        san,
        bestUci: best.uci,
        bestSan: best.san || best.uci,
        bestCp: best.score,
        playedCp: played.score,
        secondCp: practiceCoach.candidates[1]?.score ?? null,
        legalMoves: legalCount,
        inBook: isBookMove(START_FEN, [...practiceMoves, uci]),
        sacrificeCp: sacrificeCp(positionBefore, positionAfter, mover),
        bestMateIn: mateInFromScore(best.score),
        playedMateIn: mateInFromScore(played.score),
        evalBeforeWhite: mover === 0 ? best.score : -best.score,
        evalAfterWhite: mover === 0 ? played.score : -played.score,
      });
      const meta = QUALITY_META[review.quality];
      setPracticeReviews((previous) => [...previous, review]);
      setPracticeFeedback({
        tone:
          review.quality === 'blunder' || review.quality === 'mistake' || review.quality === 'miss'
            ? 'bad'
            : review.quality === 'best' || review.quality === 'excellent' || review.quality === 'brilliant'
              ? 'good'
              : 'neutral',
        title: `${san} · ${meta.label}`,
        text: coachingNote(review.quality, san, best.san || best.uci, review.note),
        quality: review.quality,
      });
    },
    [practiceCoach, practiceMoves],
  );

  const attemptPracticeMove = useCallback(
    (from: number, to: number) => {
      if (
        !activeProfile ||
        coachBusy ||
        practiceThinking ||
        practiceGame.status().over ||
        practiceGame.turn !== 0
      )
        return;
      const candidates = practiceGame.legalMoves().filter((entry) => entry.from === from && entry.to === to);
      if (!candidates.length) {
        setSelected(null);
        return;
      }
      const move = candidates.find((entry) => !entry.promo) ?? candidates.find((entry) => entry.promo === QUEEN) ?? candidates[0];
      const san = moveToSan(practiceGame.position, move);
      const uci = moveToUci(move);
      practiceReview(uci, san, practiceGame.fen(), 0, practiceMoves.length + 1);
      setPracticeMoves((previous) => [...previous, uci]);
      setPracticeArrow(null);
      setPracticeHint('');
      setSelected(null);
    },
    [activeProfile, coachBusy, practiceGame, practiceMoves.length, practiceReview, practiceThinking],
  );

  const handlePracticeSquare = (square: number) => {
    if (!activeProfile || coachBusy || practiceThinking || practiceOver.over || practiceGame.turn !== 0) return;
    if (selected != null) {
      const target = practiceGame.legalMoves().find((entry) => entry.from === selected && entry.to === square);
      if (target) {
        attemptPracticeMove(selected, square);
        return;
      }
    }
    const piece = practiceGame.position.board[square];
    if (piece && pieceColor(piece) === 0) setSelected(square);
    else setSelected(null);
  };

  // A quiet pre-move search, so a move can be graded the moment it is played.
  useEffect(() => {
    if (mode !== 'practice' || !activeProfile) return;
    if (practiceGame.status().over) return;
    if (practiceGame.turn !== 0 || practiceThinking) {
      setPracticeCoach(null);
      return;
    }
    let cancelled = false;
    const token = (coachToken.current += 1);
    setCoachBusy(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await engine().think({
          fen: practiceGame.fen(),
          weights: activeProfile.weights,
          depth: 2,
          nodeLimit: 14_000,
          exactRoot: true,
          maxCandidates: 20,
          wantSan: true,
          history: practiceGame.hashHistory(),
        });
        if (!cancelled && token === coachToken.current) setPracticeCoach(result);
      } catch {
        // A failed coach read simply leaves the next move ungraded.
      } finally {
        if (!cancelled && token === coachToken.current) setCoachBusy(false);
      }
    }, 260);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, practiceMoves.length, practiceThinking, activeProfile]);

  // The unit replies at a deliberately gentle level.
  useEffect(() => {
    if (mode !== 'practice' || !activeProfile) return;
    if (practiceMoves.length === 0) return;
    const status = practiceGame.status();
    if (status.over || practiceGame.turn !== 1) return;
    let cancelled = false;
    const token = (replyToken.current += 1);
    const fen = practiceGame.fen();
    setPracticeThinking(true);
    const delay = 650 + Math.random() * 650;
    const timer = window.setTimeout(async () => {
      try {
        const result = await engine().think({
          fen,
          weights: activeProfile.weights,
          depth: 1,
          nodeLimit: 4000,
          exactRoot: true,
          maxCandidates: 16,
          wantSan: true,
          history: practiceGame.hashHistory(),
        });
        if (cancelled || token !== replyToken.current) return;
        const choice = chooseRootCandidate(result.candidates, 85) ?? result.candidates[0];
        if (!choice) return;
        setPracticeMoves((previous) => [...previous, choice.uci]);
        setPracticeFeedback((previous) =>
          previous ?? {
            tone: 'neutral',
            title: `${choice.san || choice.uci} · the unit replies`,
            text: 'Watch how it develops. Hover the hint button on your turn to ask the coach for a move.',
          },
        );
      } catch {
        // Leave the board where it is; the reset button is always available.
      } finally {
        if (!cancelled && token === replyToken.current) setPracticeThinking(false);
      }
    }, delay);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, practiceMoves.length, activeProfile]);

  const askPracticeHint = async () => {
    if (!activeProfile || coachBusy) return;
    if (practiceCoach?.candidates.length) {
      const best = practiceCoach.candidates[0];
      setPracticeArrow(arrowFor(best.uci));
      setPracticeHint(`Try ${best.san || best.uci}. ${describeSearch(practiceGame.fen(), practiceCoach, activeProfile.weights).lines[0] ?? ''}`);
      return;
    }
    setCoachBusy(true);
    try {
      const result = await engine().think({
        fen: practiceGame.fen(),
        weights: activeProfile.weights,
        depth: 2,
        nodeLimit: 12_000,
        exactRoot: true,
        maxCandidates: 12,
        wantSan: true,
        history: practiceGame.hashHistory(),
      });
      setPracticeCoach(result);
      const best = result.candidates[0];
      if (best) {
        setPracticeArrow(arrowFor(best.uci));
        setPracticeHint(`Try ${best.san || best.uci}. ${result.candidates[1] ? `The next choice is ${(result.candidates[0].score - result.candidates[1].score) / 100} pawns behind.` : ''}`);
      }
    } catch (error) {
      notify(error instanceof Error ? error.message : 'The coach could not read this position');
    } finally {
      setCoachBusy(false);
    }
  };

  const openPracticeInArena = () => {
    if (!practiceMoves.length) return;
    try {
      handoffGame({ startFen: START_FEN, moves: practiceMoves, pgn: practiceGame.pgn({ White: 'You', Black: activeProfile?.name ?? 'Unit' }) });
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

  const completedCount = LESSONS.filter((entry) => done.has(entry.id)).length;
  const practiceCounts = qualityCounts(practiceReviews);
  const practiceAccuracy = accuracyFor(practiceReviews);
  const practiceSan = sanList(START_FEN, practiceMoves);

  return (
    <div className="page learn-page">
      <div className="learn-head">
        <div>
          <div className="eyebrow">
            <span className="eyebrow-line" />
            ACADEMY · LEARN WITH THE UNIT
          </div>
          <h1 className="page-title">Learn the game</h1>
          <p className="page-lede">
            Six positions with one job each, then a live practice game where the coach reads your moves and
            explains the idea behind them. The unit never plays the move for you — it shows you what it sees.
          </p>
        </div>
        <div className="learn-switch">
          <Segmented
            options={[
              { value: 'lessons', label: 'Lessons' },
              { value: 'practice', label: 'Practice' },
            ]}
            value={mode}
            onChange={(next) => {
              setMode(next);
              setSelected(null);
            }}
            ariaLabel="Learn mode"
          />
          <Badge tone="accent">{completedCount}/{LESSONS.length} solved</Badge>
        </div>
      </div>

      {mode === 'lessons' ? (
        <>
          <div className="lesson-pills">
            {LESSONS.map((entry, entryIndex) => (
              <button
                key={entry.id}
                className={`lesson-pill ${entryIndex === index ? 'active' : ''} ${done.has(entry.id) ? 'done' : ''}`}
                onClick={() => goToLesson(entryIndex)}
              >
                <span>{done.has(entry.id) ? '✓' : String(entryIndex + 1).padStart(2, '0')}</span>
                {entry.title}
              </button>
            ))}
          </div>

          <div className="learn-grid">
            <div className="learn-board-column">
              <div className="board-with-eval large">
                <EvalBar
                  cp={(() => {
                    try {
                      return evaluateWhite(new Position(boardFen), weights);
                    } catch {
                      return 0;
                    }
                  })()}
                  orientation={lessonFlipped ? 'black' : 'white'}
                />
                <Board
                  fen={boardFen}
                  theme={theme}
                  orientation={lessonFlipped ? 'black' : 'white'}
                  lastMove={null}
                  selected={selected}
                  targets={lessonTargets}
                  checkSquare={checkSquareFor(buildGame(boardFen, []))}
                    onSquareClick={handleLessonSquare}
                  onMoveAttempt={attemptLesson}
                  coordinates={settings.coordinates}
                  interactive={!solved}
                  arrow={arrow}
                  ariaLabel={`Lesson board: ${lesson.title}`}
                />
              </div>

              <div className="learn-board-meta">
                <div>
                  <span className="mono-label">YOUR TASK</span>
                  <strong>{lesson.goal}</strong>
                </div>
                <div className="learn-board-meta-right">
                  <span className="mono-label">MOVE</span>
                  <strong>{lessonPosition.turn === 0 ? 'White' : 'Black'}</strong>
                </div>
              </div>

              <div className="learn-board-controls">
                <Button size="sm" variant="ghost" onClick={resetLesson}>
                  Reset position
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setLessonFlipped((value) => !value)}>
                  Flip
                </Button>
                <Button size="sm" variant="default" onClick={revealHint} disabled={solved || hintLevel >= 3}>
                  {hintLevel ? `Another clue (${hintLevel}/3)` : 'Ask the coach for a clue'}
                </Button>
              </div>
            </div>

            <div className="learn-panel">
              <Panel
                title={lesson.title}
                meta={lesson.level}
                actions={<Badge tone={solved ? 'good' : 'neutral'}>{solved ? 'solved' : lesson.concept}</Badge>}
              >
                <p className="lesson-goal">{lesson.goal}</p>
                <p className="panel-note">
                  {lesson.concept}. The coach will not play the move for you; it will tell you what to look at.
                </p>

                {hintLevel > 0 && (
                  <div className="hint-list">
                    {lesson.hints.slice(0, hintLevel).map((hint, hintIndex) => (
                      <div className="hint" key={hintIndex}>
                        <span>0{hintIndex + 1}</span>
                        <p>{hint}</p>
                      </div>
                    ))}
                  </div>
                )}

                {feedback && (
                  <div className={`coach-note ${feedback.tone}`}>
                    <div className="coach-note-head">
                      <strong>{feedback.title}</strong>
                      {feedback.quality && <QualityTag quality={feedback.quality} />}
                    </div>
                    <p>{feedback.text}</p>
                  </div>
                )}

                {solved && (
                  <div className="lesson-follow-up">
                    <span className="mono-label">WHY IT WORKS</span>
                    <p>{lesson.explanation}</p>
                    <span className="mono-label">CARRY IT FORWARD</span>
                    <p>{lesson.followUp}</p>
                  </div>
                )}

                <div className="lesson-actions">
                  <Button size="sm" variant="primary" onClick={solved ? nextLesson : revealHint} disabled={!solved && hintLevel >= 3}>
                    {solved ? 'Next lesson' : 'Give me a clue'}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={resetLesson}>
                    Try again
                  </Button>
                  <span className="lesson-progress">
                    {attempts} {attempts === 1 ? 'try' : 'tries'} ·{' '}
                    {solved ? 'solved' : 'no move yet'}
                  </span>
                </div>
              </Panel>

              {arrow && !solved && (
                <Panel title="The coach’s arrow" meta="revealed at clue 3" actions={<Badge tone="accent">arrow</Badge>}>
                  <p className="panel-note">
                    The arrow shows the first move of the solution. Play it on the board yourself — the coach
                    is pointing, not moving.
                  </p>
                </Panel>
              )}

              <Panel title="Progress" meta={`${completedCount} of ${LESSONS.length}`}>
                <ProgressBar value={completedCount} max={LESSONS.length} label="Lessons solved" />
                <div className="lesson-checklist">
                  {LESSONS.map((entry) => (
                    <span key={entry.id} className={done.has(entry.id) ? 'done' : ''}>
                      {done.has(entry.id) ? '✓' : '○'} {entry.title}
                    </span>
                  ))}
                </div>
              </Panel>
            </div>
          </div>
        </>
      ) : (
        <div className="learn-grid practice-grid">
          <div className="learn-board-column">
            <div className="practice-players">
              <div className={`practice-player ${practiceGame.turn === 0 && !practiceOver.over ? 'active' : ''}`}>
                <span className="player-swatch light" />
                <div>
                  <strong>You</strong>
                  <span>White · coach on</span>
                </div>
                <Badge tone="neutral">human</Badge>
              </div>
              <span className="practice-vs">vs</span>
              <div className={`practice-player dark ${practiceThinking ? 'active' : ''}`}>
                <span className="player-swatch dark" />
                <div>
                  <strong>{activeProfile.name}</strong>
                  <span>Black · gentle 1-ply sparring</span>
                </div>
                <Badge tone={practiceThinking ? 'accent' : 'neutral'} dot>
                  {practiceThinking ? 'thinking' : `G${activeProfile.generation}`}
                </Badge>
              </div>
            </div>

            <div className="board-with-eval large">
              <EvalBar cp={practiceEval} orientation={practiceFlipped ? 'black' : 'white'} />
              <Board
                fen={practiceGame.fen()}
                theme={theme}
                orientation={practiceFlipped ? 'black' : 'white'}
                lastMove={
                  practiceGame.lastMove()
                    ? { from: practiceGame.lastMove()!.move.from, to: practiceGame.lastMove()!.move.to }
                    : null
                }
                selected={selected}
                targets={practiceTargets}
                checkSquare={checkSquareFor(practiceGame)}
                onSquareClick={handlePracticeSquare}
                onMoveAttempt={attemptPracticeMove}
                coordinates={settings.coordinates}
                interactive={!coachBusy && !practiceThinking && !practiceOver.over && practiceGame.turn === 0}
                arrow={practiceArrow}
                ariaLabel="Practice board"
              />
            </div>

            <div className="learn-board-meta">
              <div>
                <span className="mono-label">GAME</span>
                <strong>
                  {practiceOver.over
                    ? practiceOver.reason
                    : practiceGame.turn === 0
                      ? practiceThinking
                        ? 'The unit is replying'
                        : coachBusy
                          ? 'The coach is reading…'
                          : 'Your move'
                      : 'The unit is thinking'}
                </strong>
              </div>
              <div className="learn-board-meta-right">
                <span className="mono-label">MOVES</span>
                <strong>{practiceMoves.length}</strong>
              </div>
            </div>

            <div className="learn-board-controls">
              <Button size="sm" variant="primary" onClick={askPracticeHint} disabled={coachBusy || practiceThinking || practiceOver.over}>
                {coachBusy ? 'Reading…' : 'Ask for a hint'}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setPracticeFlipped((value) => !value)}>
                Flip
              </Button>
              <Button size="sm" variant="ghost" onClick={resetPractice}>
                New practice game
              </Button>
              <Button size="sm" variant="ghost" onClick={openPracticeInArena} disabled={!practiceMoves.length}>
                Open in arena
              </Button>
            </div>

            {practiceHint && (
              <div className="practice-hint">
                <span className="mono-label">COACH</span>
                <p>{practiceHint}</p>
              </div>
            )}
          </div>

          <div className="learn-panel">
            <Panel
              title="Coach’s read"
              meta={practiceGame.turn === 0 ? 'your move' : 'watching'}
              actions={
                <Badge tone={coachBusy || practiceThinking ? 'accent' : 'neutral'}>
                  {coachBusy ? 'reading' : practiceThinking ? 'unit thinking' : 'live'}
                </Badge>
              }
            >
              {practiceFeedback ? (
                <div className={`coach-note ${practiceFeedback.tone}`}>
                  <div className="coach-note-head">
                    <strong>{practiceFeedback.title}</strong>
                    {practiceFeedback.quality && <QualityTag quality={practiceFeedback.quality} />}
                  </div>
                  <p>{practiceFeedback.text}</p>
                </div>
              ) : (
                <p className="panel-note">
                  Move a white piece to start. The coach reads the position in the background, grades your move
                  the moment it lands, and never moves for you.
                </p>
              )}

              <div className="practice-score">
                <div>
                  <span className="mono-label">YOUR ACCURACY</span>
                  <strong>{practiceReviews.length ? `${practiceAccuracy}%` : '—'}</strong>
                  <em>{practiceReviews.length} graded moves</em>
                </div>
                <div className="quality-chips">
                  {practiceCounts.map(({ quality, count }) => {
                    const meta = QUALITY_META[quality];
                    return (
                      <span className={`quality-chip tone-${meta.tone}`} key={quality}>
                        <b>{meta.symbol}</b>
                        {meta.label}
                        <em>{count}</em>
                      </span>
                    );
                  })}
                  {!practiceCounts.length && <span className="muted-cell">Grades appear after your first move.</span>}
                </div>
              </div>

              <div className="practice-hints">
                <span className="mono-label">HOW THE COACH HELPS</span>
                <ul>
                  <li>It scores every legal move, then compares yours with the best one.</li>
                  <li>It explains the cost in expected points, not in vague praise.</li>
                  <li>Hint arrow and the unit’s own line are always available.</li>
                </ul>
              </div>
            </Panel>

            <Panel title="Recent moves" meta={`${practiceMoves.length} plies`} flush>
              {practiceMoves.length ? (
                <div className="practice-moves">
                  {Array.from({ length: Math.ceil(practiceMoves.length / 2) }).map((_, row) => {
                    const whiteMove = practiceSan[row * 2]?.san;
                    const blackMove = practiceSan[row * 2 + 1]?.san;
                    return (
                      <div className="practice-move-row" key={row}>
                        <span>{row + 1}.</span>
                        <span>{whiteMove ?? ''}</span>
                        <span>{blackMove ?? ''}</span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="panel-body">
                  <p className="panel-note">The move list fills in as you play. Open the arena afterwards for the full review.</p>
                </div>
              )}
            </Panel>
          </div>
        </div>
      )}

      <div className="learn-strip">
        <div>
          <span className="mono-label">REAL POSITIONS</span>
          <p>Every lesson is checked against the same rules engine the unit uses. Nothing is staged.</p>
        </div>
        <div>
          <span className="mono-label">REAL COACHING</span>
          <p>Grades come from local root scores, the same search that picks the unit’s moves.</p>
        </div>
        <div>
          <span className="mono-label">NO ACCOUNTS</span>
          <p>Lesson progress stays in this browser. Nothing is uploaded.</p>
        </div>
      </div>
    </div>
  );
}

