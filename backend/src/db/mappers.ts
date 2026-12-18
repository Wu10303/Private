import { CHECKPOINTS, Checkpoint, ContentType, Priority, PublishStatus, RelatedType, ScheduleStatus, ScriptStatus, TaskStatus, TopicStatus } from '../constants.js';
import { todayLocalDate } from '../lib/time.js';
import { ShotItem } from '../lib/validation.js';
import { Db } from './database.js';

export interface TopicRow {
  id: string;
  title: string;
  content_type: string;
  status: string;
  priority: string;
  tags_json: string;
  hook: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TopicApi {
  id: string;
  title: string;
  content_type: ContentType;
  status: TopicStatus;
  priority: Priority;
  tags: string[];
  hook: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
  script_count: number;
}

export interface ScriptRow {
  id: string;
  topic_id: string;
  title: string;
  status: string;
  duration_sec: number;
  cover_text: string | null;
  caption: string | null;
  hashtags_json: string;
  bgm: string | null;
  shot_list_json: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScriptJoinedRow extends ScriptRow {
  topic_title: string;
  topic_content_type: string;
  topic_tags_json: string;
  publish_count: number;
}

export interface ScriptApi {
  id: string;
  topic_id: string;
  title: string;
  status: ScriptStatus;
  duration_sec: number;
  cover_text: string | null;
  caption: string | null;
  hashtags: string[];
  bgm: string | null;
  shot_list: ShotItem[];
  notes: string | null;
  created_at: string;
  updated_at: string;
  topic_title: string;
  topic_content_type: ContentType;
  topic_tags: string[];
  publish_count: number;
}

export interface ScheduleRow {
  id: string;
  script_id: string | null;
  title: string;
  shoot_date: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  status: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface ScheduleJoinedRow extends ScheduleRow {
  script_title: string | null;
}

export interface ScheduleApi {
  id: string;
  script_id: string | null;
  script_title: string | null;
  title: string;
  shoot_date: string;
  start_time: string | null;
  end_time: string | null;
  location: string | null;
  status: ScheduleStatus;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskRow {
  id: string;
  title: string;
  due_date: string | null;
  priority: string;
  status: string;
  related_type: string | null;
  related_id: string | null;
  notes: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface TaskApi {
  id: string;
  title: string;
  due_date: string | null;
  priority: Priority;
  status: TaskStatus;
  related_type: RelatedType | null;
  related_id: string | null;
  notes: string | null;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
  overdue: boolean;
}

export interface PublishRow {
  id: string;
  script_id: string;
  title: string;
  status: string;
  publish_at: string | null;
  video_url: string | null;
  cover_text: string | null;
  caption: string | null;
  hashtags_json: string;
  review_good: string | null;
  review_improve: string | null;
  review_reusable: string | null;
  created_at: string;
  updated_at: string;
}

export interface PublishJoinedRow extends PublishRow {
  script_title: string;
  topic_id: string;
  topic_title: string;
  content_type: string;
  snapshot_count: number;
}

export interface SnapshotRow {
  id: string;
  publish_id: string;
  checkpoint: string;
  captured_at: string;
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  favorites: number;
  followers_gained: number;
  completion_rate: number | null;
  notes: string | null;
  created_at: string;
}

export interface SnapshotApi {
  id: string;
  publish_id: string;
  checkpoint: Checkpoint;
  captured_at: string;
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  favorites: number;
  followers_gained: number;
  completion_rate: number | null;
  notes: string | null;
  created_at: string;
}

export interface PublishApi {
  id: string;
  script_id: string;
  title: string;
  status: PublishStatus;
  publish_at: string | null;
  video_url: string | null;
  cover_text: string | null;
  caption: string | null;
  hashtags: string[];
  review_good: string | null;
  review_improve: string | null;
  review_reusable: string | null;
  created_at: string;
  updated_at: string;
  script_title: string;
  topic_id: string;
  topic_title: string;
  content_type: ContentType;
  snapshot_count: number;
  latest_snapshot: SnapshotApi | null;
  snapshots?: SnapshotApi[];
}

export function parseJsonArray<T>(text: string | null | undefined): T[] {
  if (!text) return [];
  try {
    const parsed = JSON.parse(text);
    return Array.isArray(parsed) ? (parsed as T[]) : [];
  } catch {
    return [];
  }
}

export function mapTopic(row: TopicRow & { script_count?: number | null }): TopicApi {
  return {
    id: row.id,
    title: row.title,
    content_type: row.content_type as ContentType,
    status: row.status as TopicStatus,
    priority: row.priority as Priority,
    tags: parseJsonArray<string>(row.tags_json),
    hook: row.hook,
    notes: row.notes,
    created_at: row.created_at,
    updated_at: row.updated_at,
    script_count: Number(row.script_count ?? 0),
  };
}

export function mapScript(row: ScriptJoinedRow): ScriptApi {
  return {
    id: row.id,
    topic_id: row.topic_id,
    title: row.title,
    status: row.status as ScriptStatus,
    duration_sec: row.duration_sec,
    cover_text: row.cover_text,
    caption: row.caption,
    hashtags: parseJsonArray<string>(row.hashtags_json),
    bgm: row.bgm,
    shot_list: parseJsonArray<ShotItem>(row.shot_list_json),
    notes: row.notes,
    created_at: row.created_at,
    updated_at: row.updated_at,
    topic_title: row.topic_title,
    topic_content_type: row.topic_content_type as ContentType,
    topic_tags: parseJsonArray<string>(row.topic_tags_json),
    publish_count: Number(row.publish_count ?? 0),
  };
}

export function mapSchedule(row: ScheduleJoinedRow): ScheduleApi {
  return {
    id: row.id,
    script_id: row.script_id,
    script_title: row.script_title,
    title: row.title,
    shoot_date: row.shoot_date,
    start_time: row.start_time,
    end_time: row.end_time,
    location: row.location,
    status: row.status as ScheduleStatus,
    notes: row.notes,
    created_at: row.created_at,
    updated_at: row.updated_at,
  };
}

export function mapTask(row: TaskRow, today: string = todayLocalDate()): TaskApi {
  const overdue =
    row.status === '待办' && row.due_date !== null && row.due_date !== '' && row.due_date < today;
  return {
    id: row.id,
    title: row.title,
    due_date: row.due_date,
    priority: row.priority as Priority,
    status: row.status as TaskStatus,
    related_type: (row.related_type as RelatedType | null) ?? null,
    related_id: row.related_id,
    notes: row.notes,
    completed_at: row.completed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,
    overdue,
  };
}

export function mapSnapshot(row: SnapshotRow): SnapshotApi {
  let checkpoint = row.checkpoint as Checkpoint;
  if (!CHECKPOINTS.includes(checkpoint)) checkpoint = '自定义';
  return {
    id: row.id,
    publish_id: row.publish_id,
    checkpoint,
    captured_at: row.captured_at,
    plays: row.plays,
    likes: row.likes,
    comments: row.comments,
    shares: row.shares,
    favorites: row.favorites,
    followers_gained: row.followers_gained,
    completion_rate: row.completion_rate,
    notes: row.notes,
    created_at: row.created_at,
  };
}

export function mapPublish(
  row: PublishJoinedRow,
  latestSnapshot: SnapshotApi | null,
  snapshots?: SnapshotApi[],
): PublishApi {
  const api: PublishApi = {
    id: row.id,
    script_id: row.script_id,
    title: row.title,
    status: row.status as PublishStatus,
    publish_at: row.publish_at,
    video_url: row.video_url,
    cover_text: row.cover_text,
    caption: row.caption,
    hashtags: parseJsonArray<string>(row.hashtags_json),
    review_good: row.review_good,
    review_improve: row.review_improve,
    review_reusable: row.review_reusable,
    created_at: row.created_at,
    updated_at: row.updated_at,
    script_title: row.script_title,
    topic_id: row.topic_id,
    topic_title: row.topic_title,
    content_type: row.content_type as ContentType,
    snapshot_count: Number(row.snapshot_count ?? 0),
    latest_snapshot: latestSnapshot,
  };
  if (snapshots !== undefined) api.snapshots = snapshots;
  return api;
}

const SNAPSHOT_SELECT = `
  SELECT id, publish_id, checkpoint, captured_at, plays, likes, comments, shares, favorites,
         followers_gained, completion_rate, notes, created_at
  FROM metric_snapshots
`;

export function listSnapshotsForPublish(db: Db, publishId: string): SnapshotApi[] {
  const rows = db
    .prepare(`${SNAPSHOT_SELECT} WHERE publish_id = ? ORDER BY captured_at ASC, created_at ASC, id ASC`)
    .all(publishId) as SnapshotRow[];
  return rows.map(mapSnapshot);
}

export function getLatestSnapshotForPublish(db: Db, publishId: string): SnapshotApi | null {
  const row = db
    .prepare(
      `${SNAPSHOT_SELECT} WHERE publish_id = ? ORDER BY captured_at DESC, created_at DESC, id DESC LIMIT 1`,
    )
    .get(publishId) as SnapshotRow | undefined;
  return row ? mapSnapshot(row) : null;
}
