import React from 'react';
import {
  accuracyFor,
  ERROR_QUALITIES,
  keyMoments,
  MoveReview,
  QUALITY_COLOR,
  QUALITY_META,
  qualityCounts,
  ratingFor,
  reviewsForSide,
} from '../lib/review';
import { SeriesPoint, LineChart } from './charts';
import { KeyMoments, MoveGrade } from './review';
import { Button, ProgressBar } from './ui';

const RESULT_TEXT: Record<string, string> = {
  '1-0': 'White wins',
  '0-1': 'Black wins',
  '1/2-1/2': 'Draw',
};

const TOP_QUALITIES = new Set(['brilliant', 'great', 'best', 'excellent']);

const plyLabel = (ply: number) => `${Math.floor((ply - 1) / 2) + 1}${ply % 2 === 1 ? '.' : '…'}`;

function ScoreCard({
  name,
  side,
  reviews,
}: {
  name: string;
  side: 'White' | 'Black';
  reviews: MoveReview[];
}) {
  const usable = reviews.filter((review) => review.quality !== 'book' && review.quality !== 'forced');
  const accuracy = usable.length ? accuracyFor(reviews) : null;
  const rating = ratingFor(reviews);
  const counts = qualityCounts(reviews);
  const top = counts.filter((entry) => TOP_QUALITIES.has(entry.quality)).reduce((sum, entry) => sum + entry.count, 0);
  const errors = counts
    .filter((entry) => ERROR_QUALITIES.has(entry.quality))
    .reduce((sum, entry) => sum + entry.count, 0);

  return (
    <div className="report-score">
      <div className="report-score-top">
        <span className={`accuracy-side-dot ${side === 'White' ? 'light' : 'dark'}`} />
        <span className="accuracy-caption">{side}</span>
        <span className="report-score-name">{name}</span>
      </div>
      <div className="report-score-values">
        <strong>
          {accuracy == null ? '—' : accuracy}
          {accuracy != null && <em>%</em>}
        </strong>
        {rating != null && (
          <span className="report-rating">
            <em>est. rating</em>
            {rating}
          </span>
        )}
      </div>
      <div className="accuracy-track" role="img" aria-label={`${name} accuracy ${accuracy ?? 0}%`}>
        <i style={{ width: `${accuracy ?? 0}%` }} />
      </div>
      <span className="accuracy-caption">
        {reviews.length} {reviews.length === 1 ? 'move' : 'moves'} ·{' '}
        {usable.length
          ? `${top} top · ${errors} ${errors === 1 ? 'error' : 'errors'}`
          : 'all book or forced'}
      </span>
    </div>
  );
}

export function GameReport({
  result,
  reason,
  plies,
  whiteName,
  blackName,
  opening,
  sans,
  reviews,
  points,
  analysing,
  progress,
  total,
  onAnalyse,
  onSelect,
}: {
  result: string;
  reason: string;
  plies: number;
  whiteName: string;
  blackName: string;
  opening?: string | null;
  sans?: string[];
  reviews: MoveReview[];
  points: SeriesPoint[];
  analysing: boolean;
  progress: number;
  total: number;
  onAnalyse: () => void;
  onSelect: (ply: number) => void;
}) {
  const white = reviewsForSide(reviews, 0);
  const black = reviewsForSide(reviews, 1);
  const rows = qualityCounts(reviews);
  const whiteCounts = new Map(qualityCounts(white).map((entry) => [entry.quality, entry.count]));
  const blackCounts = new Map(qualityCounts(black).map((entry) => [entry.quality, entry.count]));
  const reviewByPly = new Map(reviews.map((review) => [review.ply, review]));
  const moments = keyMoments(reviews, 8);
  const score = result === '1/2-1/2' ? '½–½' : result === '*' ? '—' : result.replace('-', '–');

  const usable = reviews.filter((review) => review.quality !== 'book' && review.quality !== 'forced');
  const worst = usable.length
    ? [...usable].sort((a, b) => b.loss - a.loss)[0]
    : null;
  const anyRating = ratingFor(white) != null || ratingFor(black) != null;
  const scoredAcc = (name: string, list: MoveReview[]) => {
    const scored = list.filter((review) => review.quality !== 'book' && review.quality !== 'forced');
    return scored.length ? `${name} ${accuracyFor(scored)}%` : `${name} —`;
  };
  const summary = (() => {
    if (!usable.length) return '';
    const parts = [
      `Accuracy: ${scoredAcc(whiteName, white)}, ${scoredAcc(blackName, black)}.`,
    ];
    if (worst && ERROR_QUALITIES.has(worst.quality)) {
      parts.push(
        `The costliest move was ${worst.san} at ${plyLabel(worst.ply)} (${QUALITY_META[
          worst.quality
        ].label.toLowerCase()}; best ${worst.bestSan}).`,
      );
    }
    return parts.join(' ');
  })();

  return (
    <section className="game-report" id="game-report" aria-label="Game report">
      <header className="report-head">
        <div>
          <span className="mono-label">GAME REPORT</span>
          <h2 className="report-title">
            {RESULT_TEXT[result] ?? 'Game over'} · {score}
          </h2>
          <p className="report-sub">
            {reason || 'Finished'} · {plies} plies · {opening ? `${opening} · ` : ''}local model, depth 3
          </p>
        </div>
        <Button size="sm" onClick={onAnalyse} disabled={analysing || total < 2}>
          {analysing ? `Analysing ${progress}/${total}` : reviews.length ? 'Analyse again' : 'Analyse game'}
        </Button>
      </header>

      {analysing && (
        <div className="report-progress">
          <ProgressBar value={progress} max={total} label="Game analysis progress" />
          <p>
            Grading move {Math.min(progress + 1, total)} of {total} with the same model that played the game.
          </p>
        </div>
      )}

      {!reviews.length ? (
        !analysing && (
          <div className="report-empty">
            <p>
              The report grades every move against the best move the local model can find, then counts
              accuracy, top moves and errors for each side. No external engine is involved.
            </p>
            <Button size="sm" variant="primary" onClick={onAnalyse} disabled={total < 2}>
              Run game analysis
            </Button>
          </div>
        )
      ) : (
        <>
          <div className="report-scores">
            <ScoreCard name={whiteName} side="White" reviews={white} />
            <ScoreCard name={blackName} side="Black" reviews={black} />
          </div>

          {!analysing && summary && <p className="report-summary">{summary}</p>}

          <div className="report-body">
            <div className="report-block">
              <span className="report-label">Move breakdown</span>
              <table className="report-table">
                <thead>
                  <tr>
                    <th scope="col">White</th>
                    <th scope="col">Move</th>
                    <th scope="col">Black</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map(({ quality }) => {
                    const meta = QUALITY_META[quality];
                    return (
                      <tr key={quality}>
                        <td>{whiteCounts.get(quality) ?? ''}</td>
                        <td>
                          <span className={`report-quality tone-${meta.tone}`} title={meta.blurb}>
                            <b>{meta.symbol}</b>
                            {meta.label}
                          </span>
                        </td>
                        <td>{blackCounts.get(quality) ?? ''}</td>
                      </tr>
                    );
                  })}
                  <tr className="report-total">
                    <td>{white.length}</td>
                    <td>Moves</td>
                    <td>{black.length}</td>
                  </tr>
                </tbody>
              </table>
              <p className="report-note">
                Book and forced moves appear in the list but do not score. Each grade compares the move
                with the model’s best move in the same position.
              </p>
            </div>

            <div className="report-block">
              <span className="report-label">Evaluation</span>
              <LineChart
                points={points}
                height={150}
                zeroLine
                formatValue={(value) => (value / 100).toFixed(1)}
                emptyLabel="No graded positions"
                color="var(--copper)"
                pointColor={(_point, index) => {
                  const review = reviewByPly.get(index + 1);
                  return review ? QUALITY_COLOR[review.quality] : undefined;
                }}
              />
              <p className="report-note">From White’s side. Colour dots show the grade of that move.</p>
            </div>
          </div>

          <div className="report-body report-moments">
            <div className="report-block">
              <span className="report-label">Key moments</span>
              <KeyMoments moments={moments} onSelect={onSelect} />
            </div>
          </div>

          {sans && sans.length > 0 && (
            <div className="report-block report-moves-block">
              <span className="report-label">Move list · click a move to view it</span>
              <div className="report-movelist">
                {sans.map((san, index) => {
                  const ply = index + 1;
                  const review = reviewByPly.get(ply);
                  const meta = review ? QUALITY_META[review.quality] : null;
                  return (
                    <button
                      key={ply}
                      className={`report-move ${meta ? `tone-${meta.tone}` : ''}`}
                      onClick={() => onSelect(ply)}
                      title={review ? `${QUALITY_META[review.quality].label}: ${review.note}` : san}
                    >
                      <span className="report-move-no">{plyLabel(ply)}</span>
                      <MoveGrade review={review} />
                      <span className="report-move-san">{san}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {anyRating && (
            <p className="report-note report-estimate">
              Est. rating is a rough Elo estimate from the accuracy score, using one fixed curve. It
              appears after three scored moves and is not a measured rating.
            </p>
          )}

          {plies > total && (
            <p className="report-note report-cap">
              This pass covers the first {total} plies so the local worker stays responsive.
            </p>
          )}
        </>
      )}
    </section>
  );
}
