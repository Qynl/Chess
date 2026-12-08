import React, { useId, useMemo } from 'react';

export interface SeriesPoint {
  label: string;
  value: number;
  meta?: string;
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
}) {
  const id = useId().replace(/[:]/g, '');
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
    const xFor = (index: number) => (points.length === 1 ? width / 2 : (index / (points.length - 1)) * width);
    const yFor = (value: number) => heightUnits - ((value - min) / (max - min)) * heightUnits;
    const line =
      points.length === 1
        ? `0,${yFor(points[0].value).toFixed(2)} ${width},${yFor(points[0].value).toFixed(2)}`
        : points.map((point, index) => `${xFor(index).toFixed(2)},${yFor(point.value).toFixed(2)}`).join(' ');
    const areaPath = `M0,${heightUnits} L${points
      .map((point, index) => `${xFor(index).toFixed(2)},${yFor(point.value).toFixed(2)}`)
      .join(' L')} L${width},${heightUnits} Z`;
    const tickValues = Array.from({ length: ticks }, (_, index) => min + ((max - min) / (ticks - 1)) * index);
    return { width, heightUnits, line, areaPath, tickValues, yFor, xFor, min, max };
  }, [points, ticks, yPadding]);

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
            <stop offset="0%" stopColor={color} stopOpacity="0.22" />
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
        {area && points.length > 1 && <path d={geometry.areaPath} fill={`url(#fill-${id})`} />}
        <polyline
          points={geometry.line}
          fill="none"
          stroke={color}
          strokeWidth="0.55"
          strokeLinejoin="round"
          strokeLinecap="round"
          vectorEffect="non-scaling-stroke"
        />
        {points.map((point, index) => (
          <circle
            key={index}
            cx={geometry.xFor(index)}
            cy={geometry.yFor(point.value)}
            r="0.75"
            fill="var(--panel)"
            stroke={color}
            strokeWidth="0.4"
            vectorEffect="non-scaling-stroke"
          >
            <title>{`${point.label}: ${formatValue(point.value)}`}</title>
          </circle>
        ))}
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
  const path = values
    .map((value, index) => `${(index / (values.length - 1)) * 100},${34 - ((value - min) / span) * 30}`)
    .join(' ');
  return (
    <svg className="sparkline" viewBox="0 0 100 36" preserveAspectRatio="none" style={{ height }} aria-hidden="true">
      <polyline points={path} fill="none" stroke={color} strokeWidth="1.4" strokeLinejoin="round" strokeLinecap="round" />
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
