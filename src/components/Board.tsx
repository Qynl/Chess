import React, { useMemo } from 'react';
import { Position } from '../engine/position';
import { fileOf, pieceColor, pieceType, rankOf, sq } from '../engine/constants';
import { BoardTheme } from '../lib/types';
import { Piece } from './Piece';

export interface BoardTarget {
  square: number;
  capture: boolean;
}

interface BoardProps {
  fen: string;
  theme: BoardTheme;
  orientation?: 'white' | 'black';
  lastMove?: { from: number; to: number } | null;
  selected?: number | null;
  targets?: BoardTarget[];
  checkSquare?: number | null;
  onSquareClick?: (square: number) => void;
  coordinates?: boolean;
  interactive?: boolean;
  arrow?: { from: number; to: number } | null;
  className?: string;
}

export function Board({
  fen,
  theme,
  orientation = 'white',
  lastMove = null,
  selected = null,
  targets = [],
  checkSquare = null,
  onSquareClick,
  coordinates = true,
  interactive = false,
  arrow = null,
  className = '',
}: BoardProps) {
  const position = useMemo(() => new Position(fen), [fen]);
  const whiteToMove = position.turn === 0;

  const squares = useMemo(() => {
    const list: { square: number; x: number; y: number; light: boolean }[] = [];
    for (let y = 0; y < 8; y += 1) {
      for (let x = 0; x < 8; x += 1) {
        const file = orientation === 'white' ? x : 7 - x;
        const rank = orientation === 'white' ? 7 - y : y;
        list.push({ square: sq(file, rank), x, y, light: (file + rank) % 2 === 0 });
      }
    }
    return list;
  }, [orientation]);

  const targetMap = useMemo(() => {
    const map = new Map<number, boolean>();
    for (const target of targets) map.set(target.square, target.capture);
    return map;
  }, [targets]);

  const arrowGeometry = useMemo(() => {
    if (!arrow) return null;
    const fromFile = fileOf(arrow.from);
    const fromRank = rankOf(arrow.from);
    const toFile = fileOf(arrow.to);
    const toRank = rankOf(arrow.to);
    const toXY = (file: number, rank: number) => ({
      x: orientation === 'white' ? file + 0.5 : 7.5 - file,
      y: orientation === 'white' ? 7.5 - rank : rank + 0.5,
    });
    const start = toXY(fromFile, fromRank);
    const end = toXY(toFile, toRank);
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const length = Math.hypot(dx, dy) || 1;
    const ux = dx / length;
    const uy = dy / length;
    const tip = { x: end.x - ux * 0.28, y: end.y - uy * 0.28 };
    const tail = { x: start.x + ux * 0.32, y: start.y + uy * 0.32 };
    const head = 0.34;
    const left = { x: tip.x - ux * head - uy * head * 0.6, y: tip.y - uy * head + ux * head * 0.6 };
    const right = { x: tip.x - ux * head + uy * head * 0.6, y: tip.y - uy * head - ux * head * 0.6 };
    return { tail, tip, left, right };
  }, [arrow, orientation]);

  return (
    <div
      className={`board ${className}`}
      style={
        {
          '--square-light': theme.light,
          '--square-dark': theme.dark,
          '--piece-light': theme.pieceLight,
          '--piece-dark': theme.pieceDark,
          '--board-accent': theme.accent,
        } as React.CSSProperties
      }
    >
      {squares.map(({ square, x, y, light }) => {
        const isLast = lastMove && (lastMove.from === square || lastMove.to === square);
        const isTarget = targetMap.has(square);
        const isCapture = targetMap.get(square);
        const isSelected = selected === square;
        const isCheck = checkSquare === square;
        const file = fileOf(square);
        const rank = rankOf(square);
        return (
          <div
            key={square}
            className={[
              'board-square',
              light ? 'light' : 'dark',
              isLast ? 'last' : '',
              isSelected ? 'selected' : '',
              isCheck ? 'check' : '',
              interactive ? 'interactive' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%` }}
            onClick={interactive ? () => onSquareClick?.(square) : undefined}
            role={interactive ? 'button' : undefined}
            tabIndex={interactive ? 0 : undefined}
            onKeyDown={
              interactive
                ? (event) => {
                    if (event.key === 'Enter' || event.key === ' ') {
                      event.preventDefault();
                      onSquareClick?.(square);
                    }
                  }
                : undefined
            }
            aria-label={`${'abcdefgh'[file]}${rank + 1}${isTarget ? ', legal target' : ''}`}
          >
            {coordinates && x === (orientation === 'white' ? 0 : 7) && (
              <span className="coord rank">{rank + 1}</span>
            )}
            {coordinates && y === 7 && <span className="coord file">{'abcdefgh'[file]}</span>}
            {isTarget && <span className={isCapture ? 'target capture' : 'target'} />}
          </div>
        );
      })}

      {squares.map(({ square, x, y }) => {
        const piece = position.board[square];
        if (!piece) return null;
        const side = pieceColor(piece) === 0 ? 'w' : 'b';
        return (
          <div
            key={`piece-${square}`}
            className="board-piece"
            style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%` }}
          >
            <Piece type={pieceType(piece)} side={side} />
          </div>
        );
      })}

      {arrowGeometry && (
        <svg className="board-arrow" viewBox="0 0 8 8" aria-hidden="true">
          <polygon
            points={`${arrowGeometry.left.x},${arrowGeometry.left.y} ${arrowGeometry.tip.x},${arrowGeometry.tip.y} ${arrowGeometry.right.x},${arrowGeometry.right.y}`}
            fill="var(--board-accent)"
            opacity="0.85"
          />
          <line
            x1={arrowGeometry.tail.x}
            y1={arrowGeometry.tail.y}
            x2={arrowGeometry.tip.x}
            y2={arrowGeometry.tip.y}
            stroke="var(--board-accent)"
            strokeWidth="0.14"
            strokeLinecap="round"
            opacity="0.55"
          />
        </svg>
      )}

      <div className={`board-turn ${whiteToMove ? 'white' : 'black'}`} aria-hidden="true">
        <span />
      </div>
    </div>
  );
}
