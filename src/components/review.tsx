import React from 'react';
import { accuracyFor, MoveQuality, MoveReview, QUALITY_META, qualityCounts, reviewsForSide } from '../lib/review';

export function QualityTag({
  quality,
  compact = false,
  note,
}: {
  quality: MoveQuality;
  compact?: boolean;
  note?: string;
}) {
  const meta = QUALITY_META[quality] ?? QUALITY_META.unknown;
  return (
    <span className={`quality-tag tone-${meta.tone} ${compact ? 'compact' : ''}`} title={note ?? meta.blurb}>
      <span className="quality-symbol">{meta.symbol}</span>
      {!compact && <span className="quality-label">{meta.label}</span>}
    </span>
  );
}

export function MoveGrade({ review }: { review?: MoveReview }) {
  if (!review) return null;
  const meta = QUALITY_META[review.quality];
  return (
    <span
      className={`move-grade tone-${meta.tone}`}
      title={`${meta.label}: ${review.note}`}
      aria-label={meta.label}
    >
      {meta.symbol}
    </span>
  );
}

function AccuracySide({
  name,
  reviews,
  accent,
}: {
  name: string;
  reviews: MoveReview[];
  accent: 'light' | 'dark';
}) {
  const accuracy = accuracyFor(reviews);
  const counts = qualityCounts(reviews);
  return (
    <div className="accuracy-side">
      <div className="accuracy-head">
        <span className={`accuracy-side-dot ${accent}`} />
        <span className="accuracy-name">{name}</span>
        <strong>{accuracy}%</strong>
      </div>
      <div className="accuracy-track" role="img" aria-label={`${name} accuracy ${accuracy}%`}>
        <i style={{ width: `${accuracy}%` }} />
      </div>
      <div className="accuracy-caption">review accuracy · {reviews.length} graded moves</div>
      <div className="quality-chips">
        {counts.map(({ quality, count }) => {
          const meta = QUALITY_META[quality];
          return (
            <span className={`quality-chip tone-${meta.tone}`} key={quality} title={meta.blurb}>
              <b>{meta.symbol}</b>
              {meta.label}
              <em>{count}</em>
            </span>
          );
        })}
        {!counts.length && <span className="muted-cell">No graded moves yet.</span>}
      </div>
    </div>
  );
}

export function AccuracyPanel({
  reviews,
  whiteName = 'White',
  blackName = 'Black',
}: {
  reviews: MoveReview[];
  whiteName?: string;
  blackName?: string;
}) {
  const white = reviewsForSide(reviews, 0);
  const black = reviewsForSide(reviews, 1);
  return (
    <div className="accuracy-panel">
      <AccuracySide name={whiteName} reviews={white} accent="light" />
      <AccuracySide name={blackName} reviews={black} accent="dark" />
    </div>
  );
}

export function KeyMoments({
  moments,
  onSelect,
}: {
  moments: MoveReview[];
  onSelect?: (ply: number) => void;
}) {
  if (!moments.length) {
    return <p className="panel-note">No key moments in this pass. The review graded every move.</p>;
  }
  return (
    <ul className="key-moments">
      {moments.map((moment) => {
        const meta = QUALITY_META[moment.quality];
        const number = Math.floor((moment.ply - 1) / 2) + 1;
        return (
          <li key={moment.ply}>
            <button onClick={() => onSelect?.(moment.ply)} title={moment.note}>
              <span className="km-index">
                {number}
                {moment.ply % 2 === 1 ? '.' : '…'}
              </span>
              <span className={`km-glyph tone-${meta.tone}`}>{meta.symbol}</span>
              <span className="km-move">
                {moment.san}
                <em>{meta.label}</em>
              </span>
              <span className="km-note">{moment.note}</span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

export function QualityLegend() {
  const entries: MoveQuality[] = [
    'brilliant',
    'great',
    'best',
    'excellent',
    'good',
    'book',
    'inaccuracy',
    'mistake',
    'miss',
    'blunder',
  ];
  return (
    <div className="quality-legend" aria-label="Move review legend">
      {entries.map((quality) => (
        <QualityTag key={quality} quality={quality} compact />
      ))}
    </div>
  );
}
