import dayjs, { type Dayjs } from 'dayjs';
import type { ID, MetricSnapshot, PublishRecord, Script, ShotItem, Task } from '../types';

export function idKey(id: ID | null | undefined): string {
  return id === null || id === undefined ? '' : String(id);
}

export function uid(): string {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 9)}`;
}

export function errorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  if (typeof err === 'string' && err) return err;
  return '操作失败，请稍后重试';
}

export function fmtDate(v?: string | null): string {
  if (!v) return '—';
  const d = dayjs(v);
  if (!d.isValid()) return String(v);
  return d.format('YYYY-MM-DD');
}

export function fmtDateTime(v?: string | null): string {
  if (!v) return '—';
  const d = dayjs(v);
  if (!d.isValid()) return String(v);
  return d.format('YYYY-MM-DD HH:mm');
}

export function publishDateStr(p: Pick<PublishRecord, 'publish_at'>): string {
  if (!p.publish_at) return '';
  const d = dayjs(p.publish_at);
  return d.isValid() ? d.format('YYYY-MM-DD') : '';
}

export function fmtNumber(v?: number | null): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  return Number(v).toLocaleString('zh-CN');
}

function trimZero(s: string): string {
  return s.replace(/\.0+$/, '').replace(/(\.\d*?)0+$/, '$1');
}

export function fmtCompact(v?: number | null): string {
  if (v === null || v === undefined || Number.isNaN(Number(v))) return '—';
  const n = Number(v);
  const abs = Math.abs(n);
  if (abs >= 100000000) return `${trimZero((n / 100000000).toFixed(2))}亿`;
  if (abs >= 10000) return `${trimZero((n / 10000).toFixed(1))}万`;
  return n.toLocaleString('zh-CN');
}

export function fmtSeconds(seconds?: number | null): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(Number(seconds))) return '0 秒';
  const total = Math.max(0, Number(seconds));
  const rounded = Math.round(total * 10) / 10;
  if (rounded < 60) return `${trimZero(rounded.toFixed(1))} 秒`;
  const m = Math.floor(rounded / 60);
  const s = Math.round((rounded - m * 60) * 10) / 10;
  if (s === 0) return `${m} 分 0 秒`;
  return `${m} 分 ${trimZero(s.toFixed(1))} 秒`;
}

export function fmtBytes(bytes?: number | null): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(Number(bytes))) return '—';
  const units = ['B', 'KB', 'MB', 'GB'];
  let value = Number(bytes);
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i += 1;
  }
  return `${i === 0 ? value : value.toFixed(1)} ${units[i]}`;
}

export function calcRate(
  plays: number,
  likes: number,
  comments: number,
  favorites: number,
  shares: number,
): number | null {
  if (!plays || plays <= 0) return null;
  return (likes + comments + favorites + shares) / plays;
}

export function fmtRate(rate: number | null | undefined): string {
  if (rate === null || rate === undefined || !Number.isFinite(Number(rate))) return '—';
  return `${(Number(rate) * 100).toFixed(2)}%`;
}

export function fmtCompletion(v?: number | null): string {
  if (v === null || v === undefined || !Number.isFinite(Number(v))) return '—';
  return `${trimZero(Number(v).toFixed(1))}%`;
}

export interface SnapshotMetrics {
  plays: number;
  likes: number;
  comments: number;
  favorites: number;
  shares: number;
  followers_gained: number;
  interactions: number;
  rate: number | null;
  rateDisplay: string;
}

export function snapshotMetrics(s?: MetricSnapshot | null): SnapshotMetrics {
  if (!s) {
    return {
      plays: 0,
      likes: 0,
      comments: 0,
      favorites: 0,
      shares: 0,
      followers_gained: 0,
      interactions: 0,
      rate: null,
      rateDisplay: '—',
    };
  }
  const plays = Number(s.plays) || 0;
  const likes = Number(s.likes) || 0;
  const comments = Number(s.comments) || 0;
  const favorites = Number(s.favorites) || 0;
  const shares = Number(s.shares) || 0;
  const followers_gained = Number(s.followers_gained) || 0;
  const interactions = likes + comments + favorites + shares;
  const rate = calcRate(plays, likes, comments, favorites, shares);
  return {
    plays,
    likes,
    comments,
    favorites,
    shares,
    followers_gained,
    interactions,
    rate,
    rateDisplay: fmtRate(rate),
  };
}

function timeValue(v?: string | null): number {
  if (!v) return 0;
  const t = dayjs(v).valueOf();
  return Number.isFinite(t) ? t : 0;
}

export function sortSnapshotsDesc(snapshots: MetricSnapshot[] | undefined | null): MetricSnapshot[] {
  if (!snapshots || !snapshots.length) return [];
  return [...snapshots].sort(
    (a, b) =>
      timeValue(b.captured_at) - timeValue(a.captured_at) ||
      timeValue(b.created_at) - timeValue(a.created_at) ||
      String(b.id).localeCompare(String(a.id)),
  );
}

export function latestSnapshot(snapshots: MetricSnapshot[] | undefined | null): MetricSnapshot | null {
  return sortSnapshotsDesc(snapshots)[0] ?? null;
}

export function shotDuration(shots: Array<Pick<ShotItem, 'duration_sec'>> | undefined | null): number {
  return (shots ?? []).reduce((sum, s) => {
    const n = Number(s.duration_sec);
    return sum + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
}

export function scriptDuration(script: Pick<Script, 'shot_list'>): number {
  return shotDuration(script.shot_list);
}

export function isReviewed(
  p: Pick<PublishRecord, 'review_good' | 'review_improve' | 'review_reusable'>,
): boolean {
  return Boolean((p.review_good ?? '').trim() || (p.review_improve ?? '').trim() || (p.review_reusable ?? '').trim());
}

export function isTaskOverdue(task: Pick<Task, 'status' | 'due_date'>): boolean {
  return task.status === '待办' && Boolean(task.due_date) && task.due_date < dayjs().format('YYYY-MM-DD');
}

export function dayjsSafe(v?: string | null): Dayjs | null {
  if (!v) return null;
  const d = dayjs(v);
  return d.isValid() ? d : null;
}

export function nowStamp(): string {
  return dayjs().format('YYYYMMDD-HHmmss');
}

export function todayStr(): string {
  return dayjs().format('YYYY-MM-DD');
}

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}
