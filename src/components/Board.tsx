import React, { useEffect, useMemo, useRef, useState } from 'react';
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
  onMoveAttempt?: (from: number, to: number) => void;
  coordinates?: boolean;
  interactive?: boolean;
  arrow?: { from: number; to: number } | null;
  className?: string;
  ariaLabel?: string;
}

interface DragState {
  from: number;
  piece: number;
  x: number;
  y: number;
  startX: number;
  startY: number;
  active: boolean;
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
  onMoveAttempt,
  coordinates = true,
  interactive = false,
  arrow = null,
  className = '',
  ariaLabel = 'Chess board',
}: BoardProps) {
  const position = useMemo(() => new Position(fen), [fen]);
  const whiteToMove = position.turn === 0;
  const boardRef = useRef<HTMLDivElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const suppressClickRef = useRef(0);
  const [drag, setDrag] = useState<DragState | null>(null);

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

  const dragTargets = useMemo(() => {
    const map = new Map<number, boolean>();
    if (!drag?.active) return map;
    for (const move of position.legalMoves()) {
      if (move.from !== drag.from) continue;
      map.set(move.to, Boolean(position.board[move.to]) || (move.flags & 2) !== 0);
    }
    return map;
  }, [drag?.active, drag?.from, position]);

  const shownTargets = drag?.active ? dragTargets : targetMap;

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
    const tip = { x: end.x - ux * 0.24, y: end.y - uy * 0.24 };
    const tail = { x: start.x + ux * 0.34, y: start.y + uy * 0.34 };
    const head = 0.24;
    const spread = 0.17;
    const left = { x: tip.x - ux * head - uy * spread, y: tip.y - uy * head + ux * spread };
    const right = { x: tip.x - ux * head + uy * spread, y: tip.y - uy * head - ux * spread };
    return { tail, tip, left, right };
  }, [arrow, orientation]);

  const squareFromClient = (clientX: number, clientY: number): number | null => {
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return null;
    const px = (clientX - rect.left) / rect.width;
    const py = (clientY - rect.top) / rect.height;
    if (px < 0 || px >= 1 || py < 0 || py >= 1) return null;
    const file = orientation === 'white' ? Math.floor(px * 8) : 7 - Math.floor(px * 8);
    const rank = orientation === 'white' ? 7 - Math.floor(py * 8) : Math.floor(py * 8);
    return sq(Math.max(0, Math.min(7, file)), Math.max(0, Math.min(7, rank)));
  };

  const startDrag = (event: React.PointerEvent, square: number) => {
    if (!interactive || !onMoveAttempt) return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    if (targetMap.has(square)) return;
    const piece = position.board[square];
    if (!piece) return;
    const rect = boardRef.current?.getBoundingClientRect();
    if (!rect) return;
    const state: DragState = {
      from: square,
      piece,
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      startX: event.clientX,
      startY: event.clientY,
      active: false,
    };
    dragRef.current = state;
    setDrag(state);
  };

  useEffect(() => {
    if (!drag) return;
    const onPointerMove = (event: PointerEvent) => {
      const current = dragRef.current;
      const rect = boardRef.current?.getBoundingClientRect();
      if (!current || !rect) return;
      const active = current.active || Math.hypot(event.clientX - current.startX, event.clientY - current.startY) > 6;
      const next: DragState = {
        ...current,
        active,
        x: event.clientX - rect.left,
        y: event.clientY - rect.top,
      };
      dragRef.current = next;
      setDrag(next);
      if (active) event.preventDefault();
    };
    const onPointerUp = (event: PointerEvent) => {
      const current = dragRef.current;
      dragRef.current = null;
      setDrag(null);
      if (!current) return;
      if (!current.active) return; // a click: let the native click select the piece
      suppressClickRef.current = Date.now() + 320;
      const target = squareFromClient(event.clientX, event.clientY);
      if (target == null || target === current.from) return;
      const legal = position.legalMoves().some((move) => move.from === current.from && move.to === target);
      if (!legal) return;
      onMoveAttempt?.(current.from, target);
    };
    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
    // Suppression and geometry are read from refs; only a new drag needs new listeners.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drag?.from]);

  const handleClick = (square: number) => {
    if (Date.now() < suppressClickRef.current) return;
    onSquareClick?.(square);
  };

  const dragging = drag?.active ? drag : null;

  return (
    <div
      ref={boardRef}
      className={`board ${interactive ? 'board-interactive' : ''} ${className}`}
      role="group"
      aria-label={ariaLabel}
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
      <div className="board-grid">
        {squares.map(({ square, x, y, light }) => {
          const isLast = lastMove && (lastMove.from === square || lastMove.to === square);
          const isTarget = shownTargets.has(square);
          const isCapture = shownTargets.get(square);
          const isSelected = selected === square;
          const isCheck = checkSquare === square;
          const isDragOrigin = dragging?.from === square;
          const file = fileOf(square);
          const rank = rankOf(square);
          const occupant = position.board[square];
          const occupantName = occupant
            ? `${pieceColor(occupant) === 0 ? 'White' : 'Black'} ${
                ['', 'pawn', 'knight', 'bishop', 'rook', 'queen', 'king'][pieceType(occupant)]
              }`
            : 'empty';
          return (
            <div
              key={square}
              className={[
                'board-square',
                light ? 'light' : 'dark',
                isLast ? 'last' : '',
                isSelected ? 'selected' : '',
                isCheck ? 'check' : '',
                isDragOrigin ? 'drag-origin' : '',
                interactive ? 'interactive' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%` }}
              onClick={interactive ? () => handleClick(square) : undefined}
              onPointerDown={interactive ? (event) => startDrag(event, square) : undefined}
              role={interactive ? 'button' : 'img'}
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
              aria-label={`${'abcdefgh'[file]}${rank + 1}, ${occupantName}${
                isSelected ? ', selected' : ''
              }${isTarget ? ', legal target' : ''}`}
            >
              {coordinates && x === (orientation === 'white' ? 0 : 7) && (
                <span className="coord rank">{rank + 1}</span>
              )}
              {coordinates && y === 7 && <span className="coord file">{'abcdefgh'[file]}</span>}
              {isTarget && <span className={isCapture ? 'target capture' : 'target'} />}
            </div>
          );
        })}
      </div>

      {squares.map(({ square, x, y }) => {
        const piece = position.board[square];
        if (!piece) return null;
        const side = pieceColor(piece) === 0 ? 'w' : 'b';
        const isDragged = dragging?.from === square;
        return (
          <div
            key={`piece-${square}`}
            className={`board-piece ${isDragged ? 'is-dragging' : ''}`}
            style={{ left: `${x * 12.5}%`, top: `${y * 12.5}%` }}
            aria-hidden="true"
          >
            <Piece type={pieceType(piece)} side={side} />
          </div>
        );
      })}

      {arrowGeometry && (
        <svg className="board-arrow" viewBox="0 0 8 8" aria-hidden="true">
          <line
            x1={arrowGeometry.tail.x}
            y1={arrowGeometry.tail.y}
            x2={arrowGeometry.tip.x}
            y2={arrowGeometry.tip.y}
            stroke="var(--board-accent)"
            strokeWidth="0.22"
            strokeLinecap="round"
            opacity="0.24"
          />
          <polygon
            points={`${arrowGeometry.left.x},${arrowGeometry.left.y} ${arrowGeometry.tip.x},${arrowGeometry.tip.y} ${arrowGeometry.right.x},${arrowGeometry.right.y}`}
            fill="var(--board-accent)"
            opacity="0.9"
          />
          <line
            x1={arrowGeometry.tail.x}
            y1={arrowGeometry.tail.y}
            x2={arrowGeometry.tip.x}
            y2={arrowGeometry.tip.y}
            stroke="var(--board-accent)"
            strokeWidth="0.085"
            strokeLinecap="round"
            opacity="0.95"
          />
        </svg>
      )}

      {dragging && (
        <div
          className="board-drag-piece"
          aria-hidden="true"
          style={{
            left: `${((dragging.x / (boardRef.current?.clientWidth || 1)) * 100).toFixed(3)}%`,
            top: `${((dragging.y / (boardRef.current?.clientHeight || 1)) * 100).toFixed(3)}%`,
          }}
        >
          <Piece type={pieceType(dragging.piece)} side={pieceColor(dragging.piece) === 0 ? 'w' : 'b'} />
        </div>
      )}

      <div className={`board-turn ${whiteToMove ? 'white' : 'black'}`} aria-hidden="true">
        <span />
      </div>
    </div>
  );
}
