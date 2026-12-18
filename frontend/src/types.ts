export type ID = string;

export type Priority = '高' | '中' | '低';

export const CONTENT_TYPES = ['校园日常', '情侣日常', '其他'] as const;
export type ContentType = (typeof CONTENT_TYPES)[number];

export const TOPIC_STATUSES = ['灵感', '已立项', '制作中', '已发布', '搁置'] as const;
export type TopicStatus = (typeof TOPIC_STATUSES)[number];

export const SCRIPT_STATUSES = ['草稿', '待拍', '待剪', '待发布', '已发布', '归档'] as const;
export type ScriptStatus = (typeof SCRIPT_STATUSES)[number];

export const SCHEDULE_STATUSES = ['计划中', '已拍摄', '已取消'] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const TASK_STATUSES = ['待办', '已完成'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const PUBLISH_STATUSES = ['待发布', '已发布'] as const;
export type PublishStatus = (typeof PUBLISH_STATUSES)[number];

export const SNAPSHOT_CHECKPOINTS = ['24h', '72h', '7天', '自定义'] as const;
export type Checkpoint = (typeof SNAPSHOT_CHECKPOINTS)[number];

export const RELATED_TYPES = ['topic', 'script', 'schedule', 'publish'] as const;
export type RelatedType = (typeof RELATED_TYPES)[number];

export interface Topic {
  id: ID;
  title: string;
  content_type: string;
  status: TopicStatus;
  priority: Priority;
  tags: string[];
  hook: string;
  notes: string;
  created_at: string;
  updated_at: string;
  script_count: number;
}

export interface TopicInput {
  title: string;
  content_type: string;
  status: TopicStatus;
  priority: Priority;
  tags: string[];
  hook: string;
  notes: string;
}

export interface ShotItem {
  seq: number;
  scene: string;
  shot_size: string;
  visual: string;
  line: string;
  on_screen_text: string;
  props: string;
  duration_sec: number;
  notes: string;
}

export interface Script {
  id: ID;
  topic_id: ID;
  title: string;
  status: ScriptStatus;
  duration_sec: number;
  cover_text: string;
  caption: string;
  hashtags: string[];
  bgm: string;
  shot_list: ShotItem[];
  notes: string;
  created_at: string;
  updated_at: string;
  topic_title: string;
  topic_content_type: string;
  topic_tags: string[];
  publish_count: number;
}

export interface ScriptInput {
  topic_id: ID;
  title: string;
  status: ScriptStatus;
  duration_sec: number;
  cover_text: string;
  caption: string;
  hashtags: string[];
  bgm: string;
  shot_list: ShotItem[];
  notes: string;
}

export interface Schedule {
  id: ID;
  script_id: ID | null;
  title: string;
  shoot_date: string;
  start_time: string;
  end_time: string;
  location: string;
  status: ScheduleStatus;
  notes: string;
  created_at: string;
  updated_at: string;
  script_title: string;
}

export interface ScheduleInput {
  script_id: ID | null;
  title: string;
  shoot_date: string;
  start_time: string | null;
  end_time: string | null;
  location: string;
  status: ScheduleStatus;
  notes: string;
}

export interface Task {
  id: ID;
  title: string;
  due_date: string;
  priority: Priority;
  status: TaskStatus;
  related_type: RelatedType | null;
  related_id: ID | null;
  notes: string;
  completed_at: string;
  created_at: string;
  updated_at: string;
  overdue: boolean;
}

export interface TaskInput {
  title: string;
  due_date: string | null;
  priority: Priority;
  status: TaskStatus;
  related_type: RelatedType | null;
  related_id: ID | null;
  notes: string;
}

export interface MetricSnapshot {
  id: ID;
  publish_id: ID;
  checkpoint: Checkpoint;
  captured_at: string;
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  favorites: number;
  followers_gained: number;
  completion_rate: number | null;
  notes: string;
  created_at: string;
}

export interface SnapshotInput {
  checkpoint: Checkpoint;
  captured_at: string;
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  favorites: number;
  followers_gained: number;
  completion_rate: number | null;
  notes: string;
}

export interface PublishRecord {
  id: ID;
  script_id: ID;
  title: string;
  status: PublishStatus;
  publish_at: string;
  video_url: string;
  cover_text: string;
  caption: string;
  hashtags: string[];
  review_good: string;
  review_improve: string;
  review_reusable: string;
  created_at: string;
  updated_at: string;
  script_title: string;
  topic_id: ID;
  topic_title: string;
  content_type: string;
  snapshot_count: number;
  latest_snapshot: MetricSnapshot | null;
}

export interface PublishDetail extends PublishRecord {
  snapshots: MetricSnapshot[];
}

export interface PublishInput {
  script_id: ID;
  title: string;
  status: PublishStatus;
  publish_at: string | null;
  video_url: string;
  cover_text: string;
  caption: string;
  hashtags: string[];
  review_good: string;
  review_improve: string;
  review_reusable: string;
}

export interface ImportIssue {
  index: number | null;
  field: string;
  message: string;
  table?: string;
  id?: string;
}

export interface ScriptImportResult {
  imported: number;
  topics_created: number;
  topics_matched: number;
  scripts: Script[];
}

export interface ImportCounts {
  topics: number;
  scripts: number;
  schedules: number;
  tasks: number;
  publish_records: number;
  metric_snapshots: number;
  app_meta: number;
}

export interface BackupItem {
  file_name: string;
  relative_path: string;
  size_bytes: number;
  created_at: string;
}

export interface BackupCreateResult extends BackupItem {
  retention?: number;
  pruned_count?: number;
}

export interface ImportResult {
  imported: boolean;
  schema_version: number | string;
  counts: Partial<ImportCounts>;
  backup_file?: BackupItem;
}

export interface HealthInfo {
  status: string;
  app: string;
  version: string;
  schema_version: string;
  server_time: string;
  db_ready: boolean;
  db_relative_path: string;
  db_journal_mode: string;
  db_foreign_keys: boolean;
  frontend_dist_relative_path: string;
  frontend_available: boolean;
}

export interface DashboardFilters {
  from: string;
  to: string;
  content_type: string;
  granularity: 'day' | 'week';
  days: number;
}

export interface DashboardSummary {
  published_count: number;
  with_snapshot_count: number;
  missing_snapshot_count: number;
  total_plays: number;
  total_likes: number;
  total_comments: number;
  total_shares: number;
  total_favorites: number;
  total_followers_gained: number;
  total_interactions: number;
  interaction_rate: number | null;
  interaction_rate_display: string;
  avg_completion_rate: number | null;
}

export interface DashboardTrendItem {
  period: string;
  period_end: string;
  period_type: string;
  publish_count: number;
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  favorites: number;
  followers_gained: number;
  interactions: number;
  interaction_rate: number | null;
  interaction_rate_display: string;
}

export interface ContentTypePerformance {
  content_type: string;
  published_count: number;
  with_snapshot_count: number;
  total_plays: number;
  total_likes: number;
  total_comments: number;
  total_shares: number;
  total_favorites: number;
  total_followers_gained: number;
  total_interactions: number;
  interaction_rate: number | null;
  interaction_rate_display: string;
}

export interface Top5Item {
  rank: number;
  publish_id: ID;
  title: string;
  script_id: ID;
  topic_id: ID;
  topic_title: string;
  content_type: string;
  publish_at: string;
  publish_date: string;
  snapshot_id: ID;
  checkpoint: string;
  captured_at: string;
  plays: number;
  likes: number;
  comments: number;
  shares: number;
  favorites: number;
  followers_gained: number;
  completion_rate: number | null;
  interactions: number;
  interaction_rate: number | null;
  interaction_rate_display: string;
}

export interface StatusDistribution {
  topics: Record<string, number>;
  scripts: Record<string, number>;
  schedules: Record<string, number>;
  tasks: Record<string, number>;
  publishes: Record<string, number>;
}

export interface MissingSnapshotItem {
  publish_id: ID;
  title: string;
  publish_at: string;
  publish_date: string;
}

export interface DashboardData {
  filters: DashboardFilters;
  summary: DashboardSummary;
  trend: DashboardTrendItem[];
  content_type_performance: ContentTypePerformance[];
  top5: Top5Item[];
  status_distribution: StatusDistribution;
  missing_snapshot: { count: number; items: MissingSnapshotItem[] };
}
