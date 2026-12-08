export function formatNumber(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('en-US').format(Math.round(value));
}

export function formatCompact(value: number | null | undefined): string {
  if (value == null || !Number.isFinite(value)) return '—';
  if (Math.abs(value) < 1000) return String(Math.round(value));
  return new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 }).format(value);
}

export function formatDuration(ms: number | null | undefined): string {
  if (ms == null || !Number.isFinite(ms)) return '—';
  if (ms < 1000) return `${Math.round(ms)} ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)} s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m ${Math.round(seconds % 60)}s`;
}

export function relativeTime(timestamp: number | null | undefined): string {
  if (!timestamp) return 'never';
  const delta = Date.now() - timestamp;
  if (delta < 45_000) return 'just now';
  const minutes = Math.round(delta / 60_000);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.round(hours / 24);
  return `${days} d ago`;
}

const MATE_BAND = 90_000;

/** Format a centipawn score. Scores inside the mate band are shown as a mate distance. */
export function formatCp(cp: number | null | undefined, mateIn?: number | null): string {
  if (cp == null) return '—';
  if (mateIn != null) return `#${Math.abs(mateIn)}`;
  if (Math.abs(cp) >= MATE_BAND) {
    const distance = Math.max(1, Math.ceil((100_000 - Math.abs(cp)) / 2));
    return `${cp > 0 ? '' : '-'}#${distance}`;
  }
  const pawns = cp / 100;
  return `${pawns > 0 ? '+' : ''}${pawns.toFixed(2)}`;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function pct(value: number): string {
  return `${Math.round(value * 100)}%`;
}
