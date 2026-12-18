import dayjs from 'dayjs';
import type {
  BackupCreateResult,
  BackupItem,
  ContentTypePerformance,
  DashboardData,
  DashboardSummary,
  DashboardTrendItem,
  HealthInfo,
  ID,
  ImportCounts,
  ImportIssue,
  ImportResult,
  MetricSnapshot,
  MissingSnapshotItem,
  Priority,
  PublishDetail,
  PublishRecord,
  RelatedType,
  Schedule,
  Script,
  ScriptImportResult,
  ShotItem,
  StatusDistribution,
  Task,
  Top5Item,
  Topic,
} from '../types';
import {
  CONTENT_TYPES,
  PUBLISH_STATUSES,
  RELATED_TYPES,
  SCHEDULE_STATUSES,
  SCRIPT_STATUSES,
  SNAPSHOT_CHECKPOINTS,
  TASK_STATUSES,
  TOPIC_STATUSES,
} from '../types';

type Raw = Record<string, unknown>;

function pick(r: Raw, key: string, ...aliases: string[]): unknown {
  const candidates = [key, ...aliases];
  const camel = key.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
  candidates.push(camel);
  for (const c of candidates) {
    if (r[c] !== undefined) return r[c];
  }
  return undefined;
}

export function toId(v: unknown): ID {
  if (typeof v === 'string') return v;
  if (typeof v === 'number') return String(v);
  return '';
}

export function toStr(v: unknown): string {
  if (v === null || v === undefined) return '';
  if (typeof v === 'string') return v;
  if (typeof v === 'number' || typeof v === 'boolean') return String(v);
  return '';
}

export function toNum(v: unknown): number {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  if (typeof v === 'string' && v.trim() !== '') {
    const n = Number(v);
    return Number.isFinite(n) ? n : 0;
  }
  return 0;
}

export function toNullableNum(v: unknown): number | null {
  if (v === null || v === undefined || v === '') return null;
  const n = typeof v === 'number' ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

export function toNullableStr(v: unknown): string {
  return v === null || v === undefined ? '' : toStr(v);
}

export function toNullableId(v: unknown): ID | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  return null;
}

export function toTags(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v
      .map((x) => toStr(x).trim())
      .filter(Boolean);
  }
  if (typeof v === 'string') {
    return v
      .split(/[,，;；\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return [];
}

function dedupeTags(tags: string[]): string[] {
  return Array.from(new Set(tags));
}

export function toDateStr(v: unknown): string {
  const s = toStr(v).trim();
  if (!s) return '';
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (m?.[1]) return m[1];
  const d = dayjs(s);
  return d.isValid() ? d.format('YYYY-MM-DD') : s;
}

function toTimeStr(v: unknown): string {
  const s = toStr(v).trim();
  if (!s) return '';
  const m = /^(\d{1,2}:\d{2})/.exec(s);
  if (m?.[1]) {
    const [h, min] = m[1].split(':');
    return `${h.padStart(2, '0')}:${min}`;
  }
  return s;
}

function enumOr<T extends string>(v: unknown, allowed: readonly T[], fallback: T): T {
  const s = toStr(v);
  if ((allowed as readonly string[]).includes(s)) return s as T;
  return s ? (s as T) : fallback;
}

export function normalizeTopic(raw: unknown): Topic {
  const r = (raw ?? {}) as Raw;
  return {
    id: toId(pick(r, 'id')),
    title: toStr(pick(r, 'title')),
    content_type: toStr(pick(r, 'content_type')) || '校园日常',
    status: enumOr(pick(r, 'status'), TOPIC_STATUSES, '灵感'),
    priority: (toStr(pick(r, 'priority')) || '中') as Priority,
    tags: dedupeTags(toTags(pick(r, 'tags'))),
    hook: toNullableStr(pick(r, 'hook')),
    notes: toNullableStr(pick(r, 'notes')),
    created_at: toStr(pick(r, 'created_at')),
    updated_at: toStr(pick(r, 'updated_at')),
    script_count: toNum(pick(r, 'script_count')),
  };
}

export function normalizeShotItem(raw: unknown, index = 0): ShotItem {
  const r = (raw ?? {}) as Raw;
  const seqRaw = pick(r, 'seq');
  const seq = seqRaw === undefined || seqRaw === null || seqRaw === '' ? index + 1 : toNum(seqRaw);
  return {
    seq: seq > 0 ? seq : index + 1,
    scene: toStr(pick(r, 'scene')),
    shot_size: toStr(pick(r, 'shot_size')),
    visual: toStr(pick(r, 'visual')),
    line: toStr(pick(r, 'line')),
    on_screen_text: toStr(pick(r, 'on_screen_text')),
    props: toStr(pick(r, 'props')),
    duration_sec: toNum(pick(r, 'duration_sec')),
    notes: toStr(pick(r, 'notes')),
  };
}

export function normalizeScript(raw: unknown): Script {
  const r = (raw ?? {}) as Raw;
  const shotsRaw = pick(r, 'shot_list', 'storyboards');
  const shot_list = Array.isArray(shotsRaw)
    ? shotsRaw.map((s, i) => normalizeShotItem(s, i)).sort((a, b) => a.seq - b.seq)
    : [];
  return {
    id: toId(pick(r, 'id')),
    topic_id: toId(pick(r, 'topic_id')),
    title: toStr(pick(r, 'title')),
    status: enumOr(pick(r, 'status'), SCRIPT_STATUSES, '草稿'),
    duration_sec: toNum(pick(r, 'duration_sec')),
    cover_text: toNullableStr(pick(r, 'cover_text')),
    caption: toNullableStr(pick(r, 'caption', 'publish_copy')),
    hashtags: dedupeTags(toTags(pick(r, 'hashtags', 'tags'))),
    bgm: toNullableStr(pick(r, 'bgm')),
    shot_list,
    notes: toNullableStr(pick(r, 'notes')),
    created_at: toStr(pick(r, 'created_at')),
    updated_at: toStr(pick(r, 'updated_at')),
    topic_title: toStr(pick(r, 'topic_title')),
    topic_content_type: toStr(pick(r, 'topic_content_type')),
    topic_tags: toTags(pick(r, 'topic_tags')),
    publish_count: toNum(pick(r, 'publish_count')),
  };
}

export function normalizeSchedule(raw: unknown): Schedule {
  const r = (raw ?? {}) as Raw;
  return {
    id: toId(pick(r, 'id')),
    script_id: toNullableId(pick(r, 'script_id')),
    title: toStr(pick(r, 'title')),
    shoot_date: toDateStr(pick(r, 'shoot_date')),
    start_time: toTimeStr(pick(r, 'start_time')),
    end_time: toTimeStr(pick(r, 'end_time')),
    location: toNullableStr(pick(r, 'location')),
    status: enumOr(pick(r, 'status'), SCHEDULE_STATUSES, '计划中'),
    notes: toNullableStr(pick(r, 'notes')),
    created_at: toStr(pick(r, 'created_at')),
    updated_at: toStr(pick(r, 'updated_at')),
    script_title: toNullableStr(pick(r, 'script_title')),
  };
}

export function normalizeTask(raw: unknown): Task {
  const r = (raw ?? {}) as Raw;
  const status = enumOr(pick(r, 'status'), TASK_STATUSES, '待办');
  const due = toDateStr(pick(r, 'due_date'));
  const relRaw = toStr(pick(r, 'related_type'));
  const related_type = (RELATED_TYPES as readonly string[]).includes(relRaw) ? (relRaw as RelatedType) : null;
  const related_id = related_type ? toNullableId(pick(r, 'related_id')) : null;
  const overdueRaw = pick(r, 'overdue');
  const overdue =
    typeof overdueRaw === 'boolean'
      ? overdueRaw
      : status === '待办' && Boolean(due) && due < dayjs().format('YYYY-MM-DD');
  return {
    id: toId(pick(r, 'id')),
    title: toStr(pick(r, 'title')),
    due_date: due,
    priority: (toStr(pick(r, 'priority')) || '中') as Priority,
    status,
    related_type,
    related_id,
    notes: toNullableStr(pick(r, 'notes')),
    completed_at: toNullableStr(pick(r, 'completed_at')),
    created_at: toStr(pick(r, 'created_at')),
    updated_at: toStr(pick(r, 'updated_at')),
    overdue,
  };
}

export function normalizeSnapshot(raw: unknown): MetricSnapshot {
  const r = (raw ?? {}) as Raw;
  return {
    id: toId(pick(r, 'id')),
    publish_id: toId(pick(r, 'publish_id')),
    checkpoint: enumOr(pick(r, 'checkpoint', 'node'), SNAPSHOT_CHECKPOINTS, '自定义'),
    captured_at: toStr(pick(r, 'captured_at', 'collected_at')),
    plays: toNum(pick(r, 'plays', 'views')),
    likes: toNum(pick(r, 'likes')),
    comments: toNum(pick(r, 'comments')),
    shares: toNum(pick(r, 'shares')),
    favorites: toNum(pick(r, 'favorites', 'collects')),
    followers_gained: toNum(pick(r, 'followers_gained')),
    completion_rate: toNullableNum(pick(r, 'completion_rate')),
    notes: toNullableStr(pick(r, 'notes')),
    created_at: toStr(pick(r, 'created_at')),
  };
}

export function normalizePublish(raw: unknown): PublishRecord {
  const r = (raw ?? {}) as Raw;
  const latestRaw = pick(r, 'latest_snapshot');
  return {
    id: toId(pick(r, 'id')),
    script_id: toId(pick(r, 'script_id')),
    title: toStr(pick(r, 'title')),
    status: enumOr(pick(r, 'status'), PUBLISH_STATUSES, '待发布'),
    publish_at: toNullableStr(pick(r, 'publish_at')),
    video_url: toNullableStr(pick(r, 'video_url')),
    cover_text: toNullableStr(pick(r, 'cover_text')),
    caption: toNullableStr(pick(r, 'caption', 'publish_copy')),
    hashtags: dedupeTags(toTags(pick(r, 'hashtags', 'tags'))),
    review_good: toNullableStr(pick(r, 'review_good')),
    review_improve: toNullableStr(pick(r, 'review_improve')),
    review_reusable: toNullableStr(pick(r, 'review_reusable', 'review_reusable_hook')),
    created_at: toStr(pick(r, 'created_at')),
    updated_at: toStr(pick(r, 'updated_at')),
    script_title: toStr(pick(r, 'script_title')),
    topic_id: toId(pick(r, 'topic_id')),
    topic_title: toStr(pick(r, 'topic_title')),
    content_type: toStr(pick(r, 'content_type')),
    snapshot_count: toNum(pick(r, 'snapshot_count')),
    latest_snapshot: latestRaw && typeof latestRaw === 'object' ? normalizeSnapshot(latestRaw) : null,
  };
}

export function normalizePublishDetail(raw: unknown): PublishDetail {
  const base = normalizePublish(raw);
  const r = (raw ?? {}) as Raw;
  const snapsRaw = pick(r, 'snapshots');
  const snapshots = Array.isArray(snapsRaw) ? snapsRaw.map(normalizeSnapshot) : [];
  return { ...base, snapshots };
}

export function normalizeScriptImportResult(raw: unknown): ScriptImportResult {
  const r = (raw ?? {}) as Raw;
  const scriptsRaw = pick(r, 'scripts');
  const scripts = Array.isArray(scriptsRaw) ? scriptsRaw.map(normalizeScript) : [];
  return {
    imported: toNum(pick(r, 'imported')) || scripts.length,
    topics_created: toNum(pick(r, 'topics_created')),
    topics_matched: toNum(pick(r, 'topics_matched')),
    scripts,
  };
}

export function normalizeImportIssues(raw: unknown): ImportIssue[] {
  const list = Array.isArray(raw)
    ? raw
    : raw && typeof raw === 'object' && Array.isArray((raw as Raw).errors)
      ? ((raw as Raw).errors as unknown[])
      : [];
  const out: ImportIssue[] = [];
  for (const item of list) {
    if (typeof item === 'string') {
      out.push({ index: null, field: '', message: item });
      continue;
    }
    if (item && typeof item === 'object') {
      const r = item as Raw;
      const idxRaw = r.index ?? r.row ?? r.item ?? r.row_index;
      let index: number | null = null;
      if (typeof idxRaw === 'number' && Number.isFinite(idxRaw)) index = idxRaw;
      else if (typeof idxRaw === 'string' && idxRaw.trim() !== '' && Number.isFinite(Number(idxRaw))) index = Number(idxRaw);
      const field = toStr(r.path ?? r.field ?? r.property ?? r.column ?? '');
      const message = toStr(r.message ?? r.msg ?? r.error ?? JSON.stringify(item));
      const issue: ImportIssue = { index, field, message };
      if (typeof r.table === 'string') issue.table = r.table;
      if (typeof r.id === 'string') issue.id = r.id;
      out.push(issue);
    }
  }
  return out;
}

export function normalizeHealth(raw: unknown): HealthInfo {
  const r = (raw ?? {}) as Raw;
  const db = (pick(r, 'db') ?? {}) as Raw;
  const frontend = (pick(r, 'frontend') ?? {}) as Raw;
  return {
    status: toStr(pick(r, 'status')),
    app: toStr(pick(r, 'app')),
    version: toStr(pick(r, 'version')),
    schema_version: toStr(pick(r, 'schema_version')),
    server_time: toStr(pick(r, 'server_time')),
    db_ready: Boolean(pick(db, 'ready')),
    db_relative_path: toStr(pick(db, 'relative_path')),
    db_journal_mode: toStr(pick(db, 'journal_mode')),
    db_foreign_keys: Boolean(pick(db, 'foreign_keys')),
    frontend_dist_relative_path: toStr(pick(frontend, 'dist_relative_path')),
    frontend_available: Boolean(pick(frontend, 'available')),
  };
}

export function normalizeBackupItem(raw: unknown): BackupItem & { retention?: number; pruned_count?: number } {
  const r = (raw ?? {}) as Raw;
  const item: BackupCreateResult = {
    file_name: toStr(pick(r, 'file_name')),
    relative_path: toStr(pick(r, 'relative_path')),
    size_bytes: toNum(pick(r, 'size_bytes')),
    created_at: toStr(pick(r, 'created_at')),
  };
  const retention = toNullableNum(pick(r, 'retention'));
  const pruned = toNullableNum(pick(r, 'pruned_count'));
  if (retention !== null) item.retention = retention;
  if (pruned !== null) item.pruned_count = pruned;
  return item;
}

export function normalizeImportResult(raw: unknown): ImportResult {
  const r = (raw ?? {}) as Raw;
  const countsRaw = (pick(r, 'counts') ?? {}) as Raw;
  const counts: Partial<ImportCounts> = {};
  (['topics', 'scripts', 'schedules', 'tasks', 'publish_records', 'metric_snapshots', 'app_meta'] as const).forEach((k) => {
    const v = pick(countsRaw, k);
    if (v !== undefined && v !== null) counts[k] = toNum(v);
  });
  const backupRaw = pick(r, 'backup_file');
  return {
    imported: Boolean(pick(r, 'imported')),
    schema_version: toStr(pick(r, 'schema_version')),
    counts,
    ...(backupRaw && typeof backupRaw === 'object' ? { backup_file: normalizeBackupItem(backupRaw) } : {}),
  };
}

function numMap(raw: unknown, keys: readonly string[]): Record<string, number> {
  const r = (raw ?? {}) as Raw;
  const out: Record<string, number> = {};
  keys.forEach((k) => {
    out[k] = toNum(pick(r, k));
  });
  return out;
}

export function normalizeDashboard(raw: unknown): DashboardData {
  const r = (raw ?? {}) as Raw;
  const fRaw = (pick(r, 'filters') ?? {}) as Raw;
  const sRaw = (pick(r, 'summary') ?? {}) as Raw;
  const summary: DashboardSummary = {
    published_count: toNum(pick(sRaw, 'published_count')),
    with_snapshot_count: toNum(pick(sRaw, 'with_snapshot_count')),
    missing_snapshot_count: toNum(pick(sRaw, 'missing_snapshot_count')),
    total_plays: toNum(pick(sRaw, 'total_plays')),
    total_likes: toNum(pick(sRaw, 'total_likes')),
    total_comments: toNum(pick(sRaw, 'total_comments')),
    total_shares: toNum(pick(sRaw, 'total_shares')),
    total_favorites: toNum(pick(sRaw, 'total_favorites')),
    total_followers_gained: toNum(pick(sRaw, 'total_followers_gained')),
    total_interactions: toNum(pick(sRaw, 'total_interactions')),
    interaction_rate: toNullableNum(pick(sRaw, 'interaction_rate')),
    interaction_rate_display: toStr(pick(sRaw, 'interaction_rate_display')) || '—',
    avg_completion_rate: toNullableNum(pick(sRaw, 'avg_completion_rate')),
  };
  const trendRaw = pick(r, 'trend');
  const trend: DashboardTrendItem[] = Array.isArray(trendRaw)
    ? trendRaw.map((t) => {
        const tr = (t ?? {}) as Raw;
        return {
          period: toStr(pick(tr, 'period')),
          period_end: toStr(pick(tr, 'period_end')),
          period_type: toStr(pick(tr, 'period_type')),
          publish_count: toNum(pick(tr, 'publish_count')),
          plays: toNum(pick(tr, 'plays')),
          likes: toNum(pick(tr, 'likes')),
          comments: toNum(pick(tr, 'comments')),
          shares: toNum(pick(tr, 'shares')),
          favorites: toNum(pick(tr, 'favorites')),
          followers_gained: toNum(pick(tr, 'followers_gained')),
          interactions: toNum(pick(tr, 'interactions')),
          interaction_rate: toNullableNum(pick(tr, 'interaction_rate')),
          interaction_rate_display: toStr(pick(tr, 'interaction_rate_display')) || '—',
        };
      })
    : [];
  const ctpRaw = pick(r, 'content_type_performance');
  const content_type_performance: ContentTypePerformance[] = Array.isArray(ctpRaw)
    ? ctpRaw.map((t) => {
        const tr = (t ?? {}) as Raw;
        return {
          content_type: toStr(pick(tr, 'content_type')) || '其他',
          published_count: toNum(pick(tr, 'published_count')),
          with_snapshot_count: toNum(pick(tr, 'with_snapshot_count')),
          total_plays: toNum(pick(tr, 'total_plays')),
          total_likes: toNum(pick(tr, 'total_likes')),
          total_comments: toNum(pick(tr, 'total_comments')),
          total_shares: toNum(pick(tr, 'total_shares')),
          total_favorites: toNum(pick(tr, 'total_favorites')),
          total_followers_gained: toNum(pick(tr, 'total_followers_gained')),
          total_interactions: toNum(pick(tr, 'total_interactions')),
          interaction_rate: toNullableNum(pick(tr, 'interaction_rate')),
          interaction_rate_display: toStr(pick(tr, 'interaction_rate_display')) || '—',
        };
      })
    : [];
  const top5Raw = pick(r, 'top5');
  const top5: Top5Item[] = Array.isArray(top5Raw)
    ? top5Raw.map((t, i) => {
        const tr = (t ?? {}) as Raw;
        return {
          rank: toNum(pick(tr, 'rank')) || i + 1,
          publish_id: toId(pick(tr, 'publish_id')),
          title: toStr(pick(tr, 'title')),
          script_id: toId(pick(tr, 'script_id')),
          topic_id: toId(pick(tr, 'topic_id')),
          topic_title: toStr(pick(tr, 'topic_title')),
          content_type: toStr(pick(tr, 'content_type')),
          publish_at: toStr(pick(tr, 'publish_at')),
          publish_date: toStr(pick(tr, 'publish_date')),
          snapshot_id: toId(pick(tr, 'snapshot_id')),
          checkpoint: toStr(pick(tr, 'checkpoint')),
          captured_at: toStr(pick(tr, 'captured_at')),
          plays: toNum(pick(tr, 'plays')),
          likes: toNum(pick(tr, 'likes')),
          comments: toNum(pick(tr, 'comments')),
          shares: toNum(pick(tr, 'shares')),
          favorites: toNum(pick(tr, 'favorites')),
          followers_gained: toNum(pick(tr, 'followers_gained')),
          completion_rate: toNullableNum(pick(tr, 'completion_rate')),
          interactions: toNum(pick(tr, 'interactions')),
          interaction_rate: toNullableNum(pick(tr, 'interaction_rate')),
          interaction_rate_display: toStr(pick(tr, 'interaction_rate_display')) || '—',
        };
      })
    : [];
  const sdRaw = (pick(r, 'status_distribution') ?? {}) as Raw;
  const status_distribution: StatusDistribution = {
    topics: numMap(pick(sdRaw, 'topics'), TOPIC_STATUSES),
    scripts: numMap(pick(sdRaw, 'scripts'), SCRIPT_STATUSES),
    schedules: numMap(pick(sdRaw, 'schedules'), SCHEDULE_STATUSES),
    tasks: numMap(pick(sdRaw, 'tasks'), ['待办', '已完成', '逾期']),
    publishes: numMap(pick(sdRaw, 'publishes'), PUBLISH_STATUSES),
  };
  const msRaw = (pick(r, 'missing_snapshot') ?? {}) as Raw;
  const msItemsRaw = pick(msRaw, 'items');
  const items: MissingSnapshotItem[] = Array.isArray(msItemsRaw)
    ? msItemsRaw.map((it) => {
        const ir = (it ?? {}) as Raw;
        return {
          publish_id: toId(pick(ir, 'publish_id')),
          title: toStr(pick(ir, 'title')),
          publish_at: toStr(pick(ir, 'publish_at')),
          publish_date: toStr(pick(ir, 'publish_date')),
        };
      })
    : [];
  return {
    filters: {
      from: toStr(pick(fRaw, 'from')),
      to: toStr(pick(fRaw, 'to')),
      content_type: toStr(pick(fRaw, 'content_type')),
      granularity: toStr(pick(fRaw, 'granularity')) === 'week' ? 'week' : 'day',
      days: toNum(pick(fRaw, 'days')),
    },
    summary,
    trend,
    content_type_performance,
    top5,
    status_distribution,
    missing_snapshot: {
      count: toNum(pick(msRaw, 'count')) || items.length,
      items,
    },
  };
}

export const CONTENT_TYPE_OPTIONS = CONTENT_TYPES;
