import React, { useId, useMemo } from 'react';

export interface SeriesPoint {
  label: string;
  value: number;
  meta?: string;
  tone?: string;
}

function smoothLine(points: { x: number; y: number }[]): string {
  if (!points.length) return '';
  if (points.length === 1) return `M0,${points[0].y.toFixed(2)} L100,${points[0].y.toFixed(2)}`;
  let path = `M${points[0].x.toFixed(2)},${points[0].y.toFixed(2)}`;
  for (let index = 1; index < points.length; index += 1) {
    const previous = points[index - 1];
    const current = points[index];
    const before = points[index - 2] ?? previous;
    const after = points[index + 1] ?? current;
    const c1x = previous.x + (current.x - before.x) / 6;
    const c1y = previous.y + (current.y - before.y) / 6;
    const c2x = current.x - (after.x - previous.x) / 6;
    const c2y = current.y - (after.y - previous.y) / 6;
    path += ` C${c1x.toFixed(2)},${c1y.toFixed(2)} ${c2x.toFixed(2)},${c2y.toFixed(2)} ${current.x.toFixed(
      2,
    )},${current.y.toFixed(2)}`;
  }
  return path;
}

export function LineChart({
  points,
  height = 200,
  formatValue = (value: number) => String(Math.round(value)),
  color = 'var(--accent)',
  area = true,
  yPadding = 0.12,
  ticks = 4,
  emptyLabel = 'No data yet',
  className = '',
  zeroLine = false,
  pointColor,
}: {
  points: SeriesPoint[];
  height?: number;
  formatValue?: (value: number) => string;
  color?: string;
  area?: boolean;
  yPadding?: number;
  ticks?: number;
  emptyLabel?: string;
  className?: string;
  zeroLine?: boolean;
  pointColor?: (point: SeriesPoint, index: number) => string | undefined;
}) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const geometry = useMemo(() => {
    if (!points.length) return null;
    const width = 100;
    const heightUnits = 46;
    const values = points.map((point) => point.value);
    let min = Math.min(...values);
    let max = Math.max(...values);
    if (min === max) {
      min -= 1;
      max += 1;
    }
    const pad = (max - min) * yPadding;
    min -= pad;
    max += pad;
    if (zeroLine) {
      min = Math.min(min, 0);
      max = Math.max(max, 0);
    }
    const xFor = (index: number) => (points.length === 1 ? width / 2 : (index / (points.length - 1)) * width);
    const yFor = (value: number) => heightUnits - ((value - min) / (max - min)) * heightUnits;
    const xy = points.map((point, index) => ({ x: xFor(index), y: yFor(point.value) }));
    const line = smoothLine(xy);
    const areaPath = `${line} L${width},${heightUnits} L0,${heightUnits} Z`;
    const tickValues = Array.from({ length: ticks }, (_, index) => min + ((max - min) / (ticks - 1)) * index);
    return { width, heightUnits, line, areaPath, tickValues, yFor, xFor, min, max, zeroY: yFor(0) };
  }, [points, ticks, yPadding, zeroLine]);

  if (!geometry) {
    return (
      <div className={`chart-empty ${className}`} style={{ height }}>
        {emptyLabel}
      </div>
    );
  }

  return (
    <div className={`chart ${className}`}>
      <svg viewBox="0 0 100 52" preserveAspectRatio="none" style={{ height }} role="img" aria-label="line chart">
        <defs>
          <linearGradient id={`fill-${id}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={color} stopOpacity="0.26" />
            <stop offset="100%" stopColor={color} stopOpacity="0" />
          </linearGradient>
        </defs>
        {geometry.tickValues.map((tick, index) => (
          <line
            key={index}
            x1="0"
            x2="100"
            y1={geometry.yFor(tick)}
            y2={geometry.yFor(tick)}
            stroke="var(--line-soft)"
            strokeWidth="0.18"
            strokeDasharray="0.7 1.2"
          />
        ))}
        {zeroLine && (
          <line
            x1="0"
            x2="100"
            y1={geometry.zeroY}
            y2={geometry.zeroY}
            stroke="var(--line)"
            strokeWidth="0.32"
            strokeDasharray="1.4 1.1"
          />
        )}
        {area && points.length > 1 && <path d={geometry.areaPath} fill={`url(#fill-${id})`} />}
        <path
          d={geometry.line}
          fill="none"
          stroke={color}
          strokeWidth="0.65"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {points.map((point, index) => {
          const dot = pointColor?.(point, index);
          return (
            <circle
              key={index}
              cx={geometry.xFor(index)}
              cy={geometry.yFor(point.value)}
              r={dot ? '1.1' : '0.8'}
              fill={dot ?? 'var(--panel)'}
              stroke={dot ?? color}
              strokeWidth="0.4"
              vectorEffect="non-scaling-stroke"
            >
              <title>{`${point.label}: ${formatValue(point.value)}${point.meta ? ` · ${point.meta}` : ''}`}</title>
            </circle>
          );
        })}
      </svg>
      <div className="chart-axis">
        <span>{formatValue(geometry.min)}</span>
        <span className="chart-axis-mid">{formatValue((geometry.min + geometry.max) / 2)}</span>
        <span>{formatValue(geometry.max)}</span>
      </div>
      <div className="chart-x">
        <span>{points[0]?.label}</span>
        {points.length > 1 && <span>{points[points.length - 1]?.label}</span>}
      </div>
    </div>
  );
}

export function Sparkline({
  values,
  height = 34,
  color = 'var(--accent)',
}: {
  values: number[];
  height?: number;
  color?: string;
}) {
  if (values.length < 2) {
    return <div className="sparkline-empty" style={{ height }} />;
  }
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const xy = values.map((value, index) => ({
    x: (index / (values.length - 1)) * 100,
    y: 34 - ((value - min) / span) * 30,
  }));
  const path = smoothLine(xy);
  return (
    <svg className="sparkline" viewBox="0 0 100 36" preserveAspectRatio="none" style={{ height }} aria-hidden="true">
      <path d={`${path} L100,36 L0,36 Z`} fill="var(--accent-soft)" opacity="0.5" />
      <path d={path} fill="none" stroke={color} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

export function GateBars({
  records,
}: {
  records: { generation: number; score: number; promoted: boolean; note?: string }[];
}) {
  if (!records.length) return <div className="chart-empty">No gate results yet</div>;
  return (
    <div className="gate-bars">
      {records.slice(-36).map((record) => (
        <div
          key={record.generation}
          className={`gate-bar ${record.promoted ? 'promoted' : 'held'}`}
          title={`Generation ${record.generation} · ${(record.score * 100).toFixed(0)}%${record.promoted ? ' · promoted' : ' · held'}`}
        >
          <span style={{ height: `${Math.max(4, record.score * 100)}%` }} />
          <em>{record.generation}</em>
        </div>
      ))}
    </div>
  );
}

export function WeightBars({
  items,
  max = 100,
}: {
  items: { key: string; label: string; value: number; group?: string }[];
  max?: number;
}) {
  const peak = Math.max(max, ...items.map((item) => Math.abs(item.value)));
  return (
    <div className="weight-bars">
      {items.map((item) => {
        const width = (Math.abs(item.value) / peak) * 50;
        return (
          <div className="weight-row" key={item.key}>
            <span className="weight-label">{item.label}</span>
            <div className="weight-track">
              <span className="weight-zero" />
              <span
                className={`weight-fill ${item.value >= 0 ? 'positive' : 'negative'}`}
                style={{ width: `${width}%`, left: item.value >= 0 ? '50%' : `${50 - width}%` }}
              />
            </div>
            <span className="weight-value">{item.value.toFixed(0)}</span>
          </div>
        );
      })}
    </div>
  );
}

export function EvalBar({ cp, orientation = 'white' }: { cp: number | null; orientation?: 'white' | 'black' }) {
  const clamped = Math.max(-900, Math.min(900, cp ?? 0));
  const whiteShare = 1 / (1 + Math.exp(-clamped / 260));
  const topShare = orientation === 'white' ? 1 - whiteShare : whiteShare;
  return (
    <div className={`eval-bar ${orientation}`} aria-label="evaluation bar">
      <span className="eval-black" style={{ height: `${topShare * 100}%` }} />
      <span className="eval-tick" style={{ top: `calc(${topShare * 100}% - 1px)` }} />
    </div>
  );
}
