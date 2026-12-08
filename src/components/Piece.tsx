import React from 'react';
import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK } from '../engine/constants';

const SHAPES: Record<number, React.ReactNode> = {
  [PAWN]: (
    <>
      <circle cx="22.5" cy="12.8" r="6.1" />
      <path d="M16.2 20.6h12.6l-1.5 5.2H17.7z" />
      <path d="M13.4 33.4h18.2l-2-6.4H15.4z" />
    </>
  ),
  [KNIGHT]: (
    <path d="M13.4 34h19.4v-4.6c0-4.6-1.7-7.6-4.7-10.2l1.9-8.5-4.7 3.3-4.2-.6c-4.8 0-7.8 3.9-7.8 8.7 0 2.1.8 3.9 2.1 5.3l-3.2 1.7 3.1 1.4-.7 3.5z" />
  ),
  [BISHOP]: (
    <>
      <circle cx="22.5" cy="9.4" r="3.1" />
      <path d="M22.5 12.4c6.1 6.2 8.9 10.2 8.9 13.9 0 3.6-3.5 5.6-8.9 5.6s-8.9-2-8.9-5.6c0-3.7 2.8-7.7 8.9-13.9z" />
      <path d="M14.6 32.4h15.8l2.4 4.6H12.2z" />
      <path
        d="M22.5 17.4v9M18.2 21.9h8.6"
        fill="none"
        stroke="var(--piece-detail)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </>
  ),
  [ROOK]: (
    <path d="M9.6 12.4h6v3h4v-3h5.8v3h4v-3h6v8.8l-3 2.4v7.9l3 2.3v5.2H9.6v-5.2l3-2.3v-7.9l-3-2.4z" />
  ),
  [QUEEN]: (
    <>
      <circle cx="8.6" cy="13.2" r="2.5" />
      <circle cx="16.6" cy="9.6" r="2.5" />
      <circle cx="28.4" cy="9.6" r="2.5" />
      <circle cx="36.4" cy="13.2" r="2.5" />
      <path d="M7.8 15.9l4.7 13.1h20l4.7-13.1-5.3 6.2-4.4-9.6-4.4 9.6z" />
      <path d="M12.8 31.4h19.4l2.1 5.2H10.7z" />
    </>
  ),
  [KING]: (
    <>
      <path
        d="M22.5 4.6v9.6M17.6 9.4h9.8"
        fill="none"
        stroke="var(--piece-detail)"
        strokeWidth="2.5"
        strokeLinecap="round"
      />
      <path d="M9.4 16.2l4.6 11.6h17l4.6-11.6-6.2 5.7-4.9-9.4-4.9 9.4z" />
      <path d="M12.6 30.6h19.8l2.4 5.6H10.2z" />
    </>
  ),
};

export function Piece({
  type,
  side,
  className = '',
}: {
  type: number;
  side: 'w' | 'b';
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 45 45"
      className={`piece-svg ${side} ${className}`}
      role="img"
      aria-label={`${side === 'w' ? 'white' : 'black'} ${['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'][type]}`}
    >
      {SHAPES[type] ?? null}
    </svg>
  );
}
