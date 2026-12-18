import {
  CONTENT_TYPES,
  PUBLISH_STATUSES,
  SCHEDULE_STATUSES,
  SCRIPT_STATUSES,
  TASK_STATUSES,
  TOPIC_STATUSES,
} from '../constants.js';
import { Db } from '../db/database.js';
import { mapSnapshot, SnapshotApi, SnapshotRow } from '../db/mappers.js';
import { assertDateRange } from '../lib/validation.js';
import {
  addDays,
  diffDaysInclusive,
  localDateOfTimestamp,
  startOfWeekMonday,
  todayLocalDate,
} from '../lib/time.js';

export interface DashboardQuery {
  from?: string;
  to?: string;
  content_type?: string;
}

interface PublishedRow {
  id: string;
  script_id: string;
  title: string;
  publish_at: string;
  created_at: string;
  script_title: string;
  topic_id: string;
  topic_title: string;
  content_type: string;
}

interface PublishedRecord {
  row: PublishedRow;
  publish_date: string;
  latest: SnapshotApi | null;
}

const RATE_FIELDS = ['plays', 'likes', 'comments', 'shares', 'favorites', 'followers_gained'] as const;

interface MetricTotals {
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  favorites: number;
  followers_gained: number;
  interactions: number;
}

function emptyTotals(): MetricTotals {
  return {
    plays: 0,
    likes: 0,
    comments: 0,
    shares: 0,
    favorites: 0,
    followers_gained: 0,
    interactions: 0,
  };
}

function addSnapshot(totals: MetricTotals, snapshot: SnapshotApi | null): void {
  if (!snapshot) return;
  for (const field of RATE_FIELDS) {
    totals[field] += snapshot[field];
  }
  totals.interactions += snapshot.likes + snapshot.comments + snapshot.shares + snapshot.favorites;
}

function round4(n: number): number {
  return Math.round(n * 10000) / 10000;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function rateFields(plays: number, interactions: number): {
  interaction_rate: number | null;
  interaction_rate_display: string;
} {
  if (plays <= 0) {
    return { interaction_rate: null, interaction_rate_display: '—' };
  }
  const rate = round4(interactions / plays);
  return {
    interaction_rate: rate,
    interaction_rate_display: `${(rate * 100).toFixed(2)}%`,
  };
}

interface TrendBucket extends MetricTotals {
  period: string;
  period_end: string;
  period_type: 'day' | 'week';
  publish_count: number;
}

function makeBucket(period: string, periodEnd: string, periodType: 'day' | 'week'): TrendBucket {
  return {
    period,
    period_end: periodEnd,
    period_type: periodType,
    publish_count: 0,
    ...emptyTotals(),
  };
}

function finalizeBucket(bucket: TrendBucket) {
  const { interactions, ...rest } = bucket;
  return {
    period: rest.period,
    period_end: rest.period_end,
    period_type: rest.period_type,
    publish_count: rest.publish_count,
    plays: rest.plays,
    likes: rest.likes,
    comments: rest.comments,
    shares: rest.shares,
    favorites: rest.favorites,
    followers_gained: rest.followers_gained,
    interactions,
    ...rateFields(rest.plays, interactions),
  };
}

export function buildDashboard(db: Db, query: DashboardQuery) {
  const today = todayLocalDate();
  const to = query.to ?? today;
  const from = query.from ?? addDays(to, -29);
  assertDateRange(from, to);
  const days = diffDaysInclusive(from, to);
  const granularity: 'day' | 'week' = days <= 31 ? 'day' : 'week';
  const contentTypeFilter = query.content_type;

  const publishedRows = db
    .prepare(
      `SELECT p.id, p.script_id, p.title, p.publish_at, p.created_at,
              s.title AS script_title, t.id AS topic_id, t.title AS topic_title,
              t.content_type AS content_type
       FROM publish_records p
       JOIN scripts s ON s.id = p.script_id
       JOIN topics t ON t.id = s.topic_id
       WHERE p.status = '已发布' AND p.publish_at IS NOT NULL`,
    )
    .all() as PublishedRow[];

  const snapshotRows = db
    .prepare(
      `SELECT id, publish_id, checkpoint, captured_at, plays, likes, comments, shares, favorites,
              followers_gained, completion_rate, notes, created_at
       FROM metric_snapshots
       ORDER BY publish_id ASC, captured_at DESC, created_at DESC, id DESC`,
    )
    .all() as SnapshotRow[];
  const latestSnapshotByPublish = new Map<string, SnapshotApi>();
  for (const row of snapshotRows) {
    if (!latestSnapshotByPublish.has(row.publish_id)) {
      latestSnapshotByPublish.set(row.publish_id, mapSnapshot(row));
    }
  }

  const records: PublishedRecord[] = [];
  for (const row of publishedRows) {
    const publishDate = localDateOfTimestamp(row.publish_at);
    if (!publishDate) continue;
    if (publishDate < from || publishDate > to) continue;
    if (contentTypeFilter && row.content_type !== contentTypeFilter) continue;
    records.push({
      row,
      publish_date: publishDate,
      latest: latestSnapshotByPublish.get(row.id) ?? null,
    });
  }

  // Summary
  const summaryTotals = emptyTotals();
  let withSnapshotCount = 0;
  const completionRates: number[] = [];
  for (const rec of records) {
    addSnapshot(summaryTotals, rec.latest);
    if (rec.latest) {
      withSnapshotCount += 1;
      if (rec.latest.completion_rate !== null) completionRates.push(rec.latest.completion_rate);
    }
  }
  const missingRecords = records
    .filter((rec) => !rec.latest)
    .sort((a, b) => {
      if (a.row.publish_at !== b.row.publish_at) return a.row.publish_at < b.row.publish_at ? 1 : -1;
      return a.row.id < b.row.id ? -1 : a.row.id > b.row.id ? 1 : 0;
    });

  const summary = {
    published_count: records.length,
    with_snapshot_count: withSnapshotCount,
    missing_snapshot_count: missingRecords.length,
    total_plays: summaryTotals.plays,
    total_likes: summaryTotals.likes,
    total_comments: summaryTotals.comments,
    total_shares: summaryTotals.shares,
    total_favorites: summaryTotals.favorites,
    total_followers_gained: summaryTotals.followers_gained,
    total_interactions: summaryTotals.interactions,
    ...rateFields(summaryTotals.plays, summaryTotals.interactions),
    avg_completion_rate:
      completionRates.length > 0
        ? round2(completionRates.reduce((a, b) => a + b, 0) / completionRates.length)
        : null,
  };

  // Trend buckets
  const buckets: TrendBucket[] = [];
  const bucketMap = new Map<string, TrendBucket>();
  if (granularity === 'day') {
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const bucket = makeBucket(d, d, 'day');
      buckets.push(bucket);
      bucketMap.set(d, bucket);
    }
  } else {
    const firstMonday = startOfWeekMonday(from);
    for (let start = firstMonday; start <= to; start = addDays(start, 7)) {
      const bucket = makeBucket(start, addDays(start, 6), 'week');
      buckets.push(bucket);
      bucketMap.set(start, bucket);
    }
  }
  for (const rec of records) {
    const key = granularity === 'day' ? rec.publish_date : startOfWeekMonday(rec.publish_date);
    const bucket = bucketMap.get(key);
    if (!bucket) continue;
    bucket.publish_count += 1;
    addSnapshot(bucket, rec.latest);
  }
  const trend = buckets.map(finalizeBucket);

  // Content type performance
  const content_type_performance = CONTENT_TYPES.map((ct) => {
    const ctRecords = records.filter((rec) => rec.row.content_type === ct);
    const totals = emptyTotals();
    let ctWithSnapshot = 0;
    for (const rec of ctRecords) {
      addSnapshot(totals, rec.latest);
      if (rec.latest) ctWithSnapshot += 1;
    }
    return {
      content_type: ct,
      published_count: ctRecords.length,
      with_snapshot_count: ctWithSnapshot,
      total_plays: totals.plays,
      total_likes: totals.likes,
      total_comments: totals.comments,
      total_shares: totals.shares,
      total_favorites: totals.favorites,
      total_followers_gained: totals.followers_gained,
      total_interactions: totals.interactions,
      ...rateFields(totals.plays, totals.interactions),
    };
  });

  // Top 5 (only records with at least one snapshot)
  const topCandidates = records
    .filter((rec) => rec.latest !== null)
    .map((rec) => {
      const snap = rec.latest as SnapshotApi;
      const interactions = snap.likes + snap.comments + snap.shares + snap.favorites;
      return { rec, snap, interactions };
    })
    .sort((a, b) => {
      if (b.snap.plays !== a.snap.plays) return b.snap.plays - a.snap.plays;
      if (b.interactions !== a.interactions) return b.interactions - a.interactions;
      if (a.rec.row.publish_at !== b.rec.row.publish_at) {
        return a.rec.row.publish_at < b.rec.row.publish_at ? 1 : -1;
      }
      return a.rec.row.id < b.rec.row.id ? -1 : a.rec.row.id > b.rec.row.id ? 1 : 0;
    })
    .slice(0, 5);

  const top5 = topCandidates.map(({ rec, snap, interactions }, idx) => ({
    rank: idx + 1,
    publish_id: rec.row.id,
    title: rec.row.title,
    script_id: rec.row.script_id,
    topic_id: rec.row.topic_id,
    topic_title: rec.row.topic_title,
    content_type: rec.row.content_type,
    publish_at: rec.row.publish_at,
    publish_date: rec.publish_date,
    snapshot_id: snap.id,
    checkpoint: snap.checkpoint,
    captured_at: snap.captured_at,
    plays: snap.plays,
    likes: snap.likes,
    comments: snap.comments,
    shares: snap.shares,
    favorites: snap.favorites,
    followers_gained: snap.followers_gained,
    completion_rate: snap.completion_rate,
    interactions,
    ...rateFields(snap.plays, interactions),
  }));

  // Status distribution (overall, not filtered)
  const countBy = (table: string, field: string): Map<string, number> => {
    const rows = db
      .prepare(`SELECT ${field} AS k, COUNT(*) AS c FROM ${table} GROUP BY ${field}`)
      .all() as Array<{ k: string | null; c: number }>;
    const map = new Map<string, number>();
    for (const r of rows) {
      if (r.k !== null) map.set(r.k, r.c);
    }
    return map;
  };
  const topicCounts = countBy('topics', 'status');
  const scriptCounts = countBy('scripts', 'status');
  const scheduleCounts = countBy('schedules', 'status');
  const taskCounts = countBy('tasks', 'status');
  const publishCounts = countBy('publish_records', 'status');
  const overdueTasks = (
    db
      .prepare(
        "SELECT COUNT(*) AS c FROM tasks WHERE status = '待办' AND due_date IS NOT NULL AND due_date < ?",
      )
      .get(today) as { c: number }
  ).c;

  const fillCounts = (keys: readonly string[], source: Map<string, number>) => {
    const out: Record<string, number> = {};
    for (const key of keys) out[key] = source.get(key) ?? 0;
    return out;
  };

  const status_distribution = {
    topics: fillCounts(TOPIC_STATUSES, topicCounts),
    scripts: fillCounts(SCRIPT_STATUSES, scriptCounts),
    schedules: fillCounts(SCHEDULE_STATUSES, scheduleCounts),
    tasks: {
      ...fillCounts(TASK_STATUSES, taskCounts),
      逾期: overdueTasks,
    },
    publishes: fillCounts(PUBLISH_STATUSES, publishCounts),
  };

  const missing_snapshot = {
    count: missingRecords.length,
    items: missingRecords.map((rec) => ({
      publish_id: rec.row.id,
      title: rec.row.title,
      publish_at: rec.row.publish_at,
      publish_date: rec.publish_date,
    })),
  };

  return {
    filters: {
      from,
      to,
      content_type: contentTypeFilter ?? null,
      granularity,
      days,
    },
    summary,
    trend,
    content_type_performance,
    top5,
    status_distribution,
    missing_snapshot,
  };
}
