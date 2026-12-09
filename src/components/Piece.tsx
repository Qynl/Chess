import React, { useId } from 'react';
import { BISHOP, KING, KNIGHT, PAWN, QUEEN, ROOK } from '../engine/constants';

/**
 * A hand-drawn Staunton set. Each piece is built from a gradient body plus
 * engraved detail, a base and a specular highlight so it reads as a solid
 * object on any board theme. Everything is vector: no sprite sheets, no
 * downloads, no runtime dependencies.
 */

const BASE =
  'M9.6 35.8h25.8c1.5 0 2.8 1.3 2.8 2.8v1.2c0 1.5-1.3 2.8-2.8 2.8H9.6c-1.5 0-2.8-1.3-2.8-2.8v-1.2c0-1.5 1.3-2.8 2.8-2.8z';

const BASE_LINE = 'M8.2 38.6h28.6';

function Base() {
  return (
    <>
      <path d={BASE} />
      <path
        d={BASE_LINE}
        fill="none"
        stroke="var(--piece-detail)"
        strokeWidth="0.7"
        strokeLinecap="round"
        opacity="0.55"
      />
    </>
  );
}

function Pawn({ id }: { id: string }) {
  return (
    <>
      <circle cx="22.5" cy="12.7" r="5.7" />
      <path
        d="M18.4 17.1c0 3 1.2 5.4 2.8 7.5-2.1 2.3-3.3 4.8-3.6 7.6h12.8c-.3-2.8-1.5-5.3-3.6-7.6 1.6-2.1 2.8-4.5 2.8-7.5z"
        fill={`url(#${id}-body)`}
      />
      <path d="M16.4 32.2h12.2c1.1 0 2 .9 2 2v.6H14.4v-.6c0-1.1.9-2 2-2z" />
      <Base />
      <path
        d="M19.6 18.3c.7 1.5 1.7 2.8 3 3.9"
        fill="none"
        stroke="var(--piece-shine)"
        strokeWidth="1.2"
        strokeLinecap="round"
        opacity="0.75"
      />
      <ellipse cx="20.5" cy="10.7" rx="2.3" ry="1.35" transform="rotate(-28 20.5 10.7)" fill="var(--piece-shine)" opacity="0.55" />
    </>
  );
}

function Knight({ id }: { id: string }) {
  return (
    <>
      <path
        d="M13.6 35.6c.2-2.4 1.3-4.8 3.8-7.2-2.5-1.5-4.2-4.1-4.3-7-.1-1.8.9-3.3 2.6-4l4.2-1.7c.9-2 2.3-3.7 4-4.9l3.7-2.6.3 4.4 6-2.5-2.7 6.6c2.6 1.9 4.1 4.7 3.8 7.7-.4 3.7-3.1 6.9-4.1 11.2z"
        fill={`url(#${id}-body)`}
      />
      <path
        d="M27.5 8.1 27.9 12.5 33.9 9.9 31.2 16.7"
        fill="none"
        stroke="var(--piece-detail)"
        strokeWidth="0.9"
        strokeLinejoin="round"
        opacity="0.65"
      />
      <circle cx="19.3" cy="19.9" r="0.95" fill="var(--piece-detail)" />
      <ellipse cx="15.5" cy="20.8" rx="0.85" ry="1.15" fill="var(--piece-detail)" opacity="0.7" />
      <path
        d="M14.6 23.3c1.2-.3 2.3-.1 3.2.5M27.5 14.4c1.3 2.3 1.8 4.7 1.3 7.1M25 17.1c1 1.7 1.4 3.5 1.1 5.4"
        fill="none"
        stroke="var(--piece-detail)"
        strokeWidth="0.85"
        strokeLinecap="round"
        opacity="0.55"
      />
      <path
        d="M20.5 15.9c1.8-.8 3.8-.4 5.4 1"
        fill="none"
        stroke="var(--piece-shine)"
        strokeWidth="1.3"
        strokeLinecap="round"
        opacity="0.6"
      />
      <Base />
    </>
  );
}

function Bishop({ id }: { id: string }) {
  return (
    <>
      <circle cx="22.5" cy="7.7" r="2.7" />
      <path
        d="M22.5 10.5c-5.2 5.4-8.1 9.3-8.1 13.1 0 3.6 3.6 5.5 8.1 5.5s8.1-1.9 8.1-5.5c0-3.8-2.9-7.7-8.1-13.1z"
        fill={`url(#${id}-body)`}
      />
      <path
        d="M22.5 15.9v8.7"
        fill="none"
        stroke="var(--piece-detail)"
        strokeWidth="1.1"
        strokeLinecap="round"
        opacity="0.6"
      />
      <path
        d="M16.1 29.1h12.8l-1.3 3.3H17.4z"
        fill={`url(#${id}-body)`}
      />
      <path d="M15.4 32.4h14.2c1 0 1.8.8 1.8 1.8v.6H13.6v-.6c0-1 .8-1.8 1.8-1.8z" />
      <Base />
      <path
        d="M19.3 13.8c-2.2 2.8-3.5 5.3-3.5 7.7"
        fill="none"
        stroke="var(--piece-shine)"
        strokeWidth="1.3"
        strokeLinecap="round"
        opacity="0.65"
      />
      <ellipse cx="21" cy="6.8" rx="1.2" ry="0.75" transform="rotate(-30 21 6.8)" fill="var(--piece-shine)" opacity="0.6" />
    </>
  );
}

function Rook({ id }: { id: string }) {
  return (
    <>
      <path
        d="M11.6 10.2h5.1v3.2h3.1v-3.2h5.4v3.2h3.2v-3.2h5.1v8.4l-2.9 2.4v9.4l2.9 2.4v2.3H11.6v-2.3l2.9-2.4v-9.4l-2.9-2.4z"
        fill={`url(#${id}-body)`}
      />
      <path
        d="M14.8 21.9h15.4M17.9 24.6v6.1M22.5 24.6v7.5M27.1 24.6v6.1"
        fill="none"
        stroke="var(--piece-detail)"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.4"
      />
      <path d="M12.7 32.7h19.6c1.1 0 2 .9 2 2v.5H10.7v-.5c0-1.1.9-2 2-2z" />
      <Base />
      <path
        d="M13.2 12h3.2v6.3M22.4 11.9h5.2v6.1"
        fill="none"
        stroke="var(--piece-shine)"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.4"
      />
    </>
  );
}

function Queen({ id }: { id: string }) {
  return (
    <>
      <circle cx="8.2" cy="12.3" r="2.15" />
      <circle cx="15.2" cy="9.1" r="2.15" />
      <circle cx="22.5" cy="7.8" r="2.15" />
      <circle cx="29.8" cy="9.1" r="2.15" />
      <circle cx="36.8" cy="12.3" r="2.15" />
      <path
        d="M7.2 13.6 11 27.1h23l3.8-13.5-6.2 6-3.9-9.7-4.9 8.6-5.2-8.6-3.9 9.7z"
        fill={`url(#${id}-body)`}
      />
      <path
        d="M10.4 14.9 13.6 26M34.6 14.9 31.4 26"
        fill="none"
        stroke="var(--piece-detail)"
        strokeWidth="0.8"
        strokeLinecap="round"
        opacity="0.35"
      />
      <path d="M12 27.1h21l-.8 3.2H12.8z" fill={`url(#${id}-body)`} />
      <path d="M11.2 30.3h22.6c1 0 1.8.8 1.8 1.8v.5H9.4v-.5c0-1 .8-1.8 1.8-1.8z" />
      <Base />
      <path
        d="M14.2 17.2 16.6 25M22.5 11.2v11.9"
        fill="none"
        stroke="var(--piece-shine)"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.4"
      />
      <circle cx="21.7" cy="6.8" r="0.8" fill="var(--piece-shine)" opacity="0.6" />
      <circle cx="27.9" cy="8.1" r="0.8" fill="var(--piece-shine)" opacity="0.5" />
    </>
  );
}

function King({ id }: { id: string }) {
  return (
    <>
      <path
        d="M21.3 3.2h2.4v2.6h2.7v2.4h-2.7v3.3h-2.4V8.2h-2.7V5.8h2.7z"
        fill={`url(#${id}-body)`}
      />
      <path
        d="M12.4 18.4c0-1.7 1.3-3 3-3 .9 0 1.7.4 2.3 1l2.4 2.7 2.4-5.2 2.4 5.2 2.4-2.7c.6-.6 1.4-1 2.3-1 1.7 0 3 1.3 3 3 0 .7-.2 1.3-.6 1.9l-3.2 8.2H16.2l-3.2-8.2c-.4-.6-.6-1.2-.6-1.9z"
        fill={`url(#${id}-body)`}
      />
      <path
        d="M16.2 27.5h12.6"
        fill="none"
        stroke="var(--piece-detail)"
        strokeWidth="0.9"
        strokeLinecap="round"
        opacity="0.6"
      />
      <path d="M14.7 28.1h15.6c1.1 0 2 .9 2 2v.4H12.7v-.4c0-1.1.9-2 2-2z" fill={`url(#${id}-body)`} />
      <path d="M12 30.5h21c1.1 0 2 .9 2 2v.5H10v-.5c0-1.1.9-2 2-2z" />
      <Base />
      <path
        d="M16.6 20.3c.5 2.4 1.4 4.5 2.6 6.3M22.5 12v7.8"
        fill="none"
        stroke="var(--piece-shine)"
        strokeWidth="1.1"
        strokeLinecap="round"
        opacity="0.5"
      />
    </>
  );
}

const PIECES: Record<number, (props: { id: string }) => JSX.Element> = {
  [PAWN]: Pawn,
  [KNIGHT]: Knight,
  [BISHOP]: Bishop,
  [ROOK]: Rook,
  [QUEEN]: Queen,
  [KING]: King,
};

export function Piece({
  type,
  side,
  className = '',
  size,
}: {
  type: number;
  side: 'w' | 'b';
  className?: string;
  size?: number;
}) {
  const rawId = useId();
  const id = `p${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;
  const Shape = PIECES[type];
  return (
    <svg
      viewBox="0 0 45 45"
      className={`piece-svg ${side} ${className}`}
      role="img"
      aria-label={`${side === 'w' ? 'white' : 'black'} ${['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'][type]}`}
      style={size ? { width: size, height: size } : undefined}
    >
      <defs>
        <linearGradient id={`${id}-body`} x1="0.18" y1="0" x2="0.8" y2="1">
          <stop offset="0" stopColor="var(--piece-top)" />
          <stop offset="0.52" stopColor="var(--piece-fill)" />
          <stop offset="1" stopColor="var(--piece-bottom)" />
        </linearGradient>
      </defs>
      <g fill={`url(#${id}-body)`} stroke="var(--piece-stroke)" strokeWidth="0.9" strokeLinejoin="round">
        {Shape ? <Shape id={id} /> : null}
      </g>
    </svg>
  );
}
