import type {
  BackupItem,
  DashboardData,
  HealthInfo,
  ID,
  ImportResult,
  PublishDetail,
  PublishInput,
  PublishRecord,
  Schedule,
  ScheduleInput,
  Script,
  ScriptImportResult,
  ScriptInput,
  ShotItem,
  SnapshotInput,
  Task,
  TaskInput,
  Topic,
  TopicInput,
  MetricSnapshot,
  ContentTypePerformance,
} from '../types';
import { downloadBlob, nowStamp } from '../utils/format';
import { apiDownload, apiRequest, unwrapEntity, unwrapList } from './http';
import {
  normalizeBackupItem,
  normalizeDashboard,
  normalizeHealth,
  normalizeImportResult,
  normalizePublish,
  normalizePublishDetail,
  normalizeSchedule,
  normalizeScript,
  normalizeScriptImportResult,
  normalizeSnapshot,
  normalizeTask,
  normalizeTopic,
} from './normalize';

function serializeTopic(input: TopicInput) {
  return {
    title: input.title.trim(),
    content_type: input.content_type,
    status: input.status,
    priority: input.priority,
    tags: input.tags,
    hook: input.hook,
    notes: input.notes,
  };
}

export type ShotPayload = Omit<ShotItem, 'seq'> & { seq?: number };

function serializeShots(shots: ShotPayload[]) {
  return shots.map((s, index) => ({
    seq: index + 1,
    scene: s.scene ?? '',
    shot_size: s.shot_size ?? '',
    visual: s.visual ?? '',
    line: s.line ?? '',
    on_screen_text: s.on_screen_text ?? '',
    props: s.props ?? '',
    duration_sec: Number.isFinite(Number(s.duration_sec)) ? Number(s.duration_sec) : 0,
    notes: s.notes ?? '',
  }));
}

export function sumShotDuration(shots: Array<{ duration_sec?: number | null }> | undefined | null): number {
  return (shots ?? []).reduce((sum, s) => {
    const n = Number(s.duration_sec);
    return sum + (Number.isFinite(n) && n > 0 ? n : 0);
  }, 0);
}

function serializeScript(input: ScriptInput) {
  return {
    topic_id: input.topic_id,
    title: input.title.trim(),
    status: input.status,
    duration_sec: Math.round(sumShotDuration(input.shot_list)),
    cover_text: input.cover_text,
    caption: input.caption,
    hashtags: input.hashtags,
    bgm: input.bgm,
    shot_list: serializeShots(input.shot_list),
    notes: input.notes,
  };
}

function serializeSchedule(input: ScheduleInput) {
  return {
    script_id: input.script_id ?? null,
    title: input.title.trim(),
    shoot_date: input.shoot_date,
    start_time: input.start_time || null,
    end_time: input.end_time || null,
    location: input.location,
    status: input.status,
    notes: input.notes,
  };
}

function serializeTask(input: TaskInput) {
  return {
    title: input.title.trim(),
    due_date: input.due_date || null,
    priority: input.priority,
    status: input.status,
    related_type: input.related_type ?? null,
    related_id: input.related_type ? (input.related_id ?? null) : null,
    notes: input.notes,
  };
}

function serializePublish(input: PublishInput) {
  return {
    script_id: input.script_id,
    title: input.title.trim(),
    status: input.status,
    publish_at: input.publish_at || null,
    video_url: input.video_url,
    cover_text: input.cover_text,
    caption: input.caption,
    hashtags: input.hashtags,
    review_good: input.review_good,
    review_improve: input.review_improve,
    review_reusable: input.review_reusable,
  };
}

export function serializeSnapshot(input: SnapshotInput) {
  return {
    checkpoint: input.checkpoint,
    captured_at: input.captured_at,
    plays: Math.max(0, Math.round(Number(input.plays) || 0)),
    likes: Math.max(0, Math.round(Number(input.likes) || 0)),
    comments: Math.max(0, Math.round(Number(input.comments) || 0)),
    shares: Math.max(0, Math.round(Number(input.shares) || 0)),
    favorites: Math.max(0, Math.round(Number(input.favorites) || 0)),
    followers_gained: Math.max(0, Math.round(Number(input.followers_gained) || 0)),
    completion_rate:
      input.completion_rate === null || input.completion_rate === undefined || Number.isNaN(Number(input.completion_rate))
        ? null
        : Number(input.completion_rate),
    notes: input.notes ?? '',
  };
}

export interface BackupPayload extends BackupItem {
  retention?: number;
  pruned_count?: number;
}

export const api = {
  // ---------- 健康检查 ----------
  getHealth: async (): Promise<HealthInfo> => {
    const raw = await apiRequest<unknown>('/health');
    return normalizeHealth(unwrapEntity(raw));
  },

  // ---------- 选题 ----------
  listTopics: async (): Promise<Topic[]> => {
    const raw = await apiRequest<unknown>('/topics');
    return unwrapList<unknown>(raw).map(normalizeTopic);
  },
  getTopic: async (id: ID): Promise<Topic> => {
    const raw = await apiRequest<unknown>(`/topics/${encodeURIComponent(id)}`);
    return normalizeTopic(unwrapEntity(raw));
  },
  createTopic: async (input: TopicInput): Promise<Topic> => {
    const raw = await apiRequest<unknown>('/topics', { method: 'POST', body: serializeTopic(input) });
    return normalizeTopic(unwrapEntity(raw));
  },
  updateTopic: async (id: ID, input: TopicInput): Promise<Topic> => {
    const raw = await apiRequest<unknown>(`/topics/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: serializeTopic(input),
    });
    return normalizeTopic(unwrapEntity(raw));
  },
  deleteTopic: async (id: ID): Promise<void> => {
    await apiRequest<unknown>(`/topics/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  createScriptFromTopic: async (topicId: ID): Promise<Script> => {
    const raw = await apiRequest<unknown>(`/topics/${encodeURIComponent(topicId)}/scripts`, {
      method: 'POST',
      body: {},
    });
    return normalizeScript(unwrapEntity(raw));
  },

  // ---------- 脚本 ----------
  listScripts: async (): Promise<Script[]> => {
    const raw = await apiRequest<unknown>('/scripts');
    return unwrapList<unknown>(raw).map(normalizeScript);
  },
  getScript: async (id: ID): Promise<Script> => {
    const raw = await apiRequest<unknown>(`/scripts/${encodeURIComponent(id)}`);
    return normalizeScript(unwrapEntity(raw));
  },
  createScript: async (input: ScriptInput): Promise<Script> => {
    const raw = await apiRequest<unknown>('/scripts', { method: 'POST', body: serializeScript(input) });
    return normalizeScript(unwrapEntity(raw));
  },
  updateScript: async (id: ID, input: ScriptInput): Promise<Script> => {
    const raw = await apiRequest<unknown>(`/scripts/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: serializeScript(input),
    });
    return normalizeScript(unwrapEntity(raw));
  },
  deleteScript: async (id: ID): Promise<void> => {
    await apiRequest<unknown>(`/scripts/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  importScripts: async (payload: unknown): Promise<ScriptImportResult> => {
    const raw = await apiRequest<unknown>('/scripts/import', { method: 'POST', body: payload });
    return normalizeScriptImportResult(unwrapEntity(raw));
  },

  // ---------- 拍摄排期 ----------
  listSchedules: async (): Promise<Schedule[]> => {
    const raw = await apiRequest<unknown>('/schedules');
    return unwrapList<unknown>(raw).map(normalizeSchedule);
  },
  createSchedule: async (input: ScheduleInput): Promise<Schedule> => {
    const raw = await apiRequest<unknown>('/schedules', { method: 'POST', body: serializeSchedule(input) });
    return normalizeSchedule(unwrapEntity(raw));
  },
  updateSchedule: async (id: ID, input: ScheduleInput): Promise<Schedule> => {
    const raw = await apiRequest<unknown>(`/schedules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: serializeSchedule(input),
    });
    return normalizeSchedule(unwrapEntity(raw));
  },
  updateScheduleStatus: async (id: ID, status: Schedule['status']): Promise<Schedule> => {
    const raw = await apiRequest<unknown>(`/schedules/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { status },
    });
    return normalizeSchedule(unwrapEntity(raw));
  },
  deleteSchedule: async (id: ID): Promise<void> => {
    await apiRequest<unknown>(`/schedules/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // ---------- 待办 ----------
  listTasks: async (): Promise<Task[]> => {
    const raw = await apiRequest<unknown>('/tasks');
    return unwrapList<unknown>(raw).map(normalizeTask);
  },
  createTask: async (input: TaskInput): Promise<Task> => {
    const raw = await apiRequest<unknown>('/tasks', { method: 'POST', body: serializeTask(input) });
    return normalizeTask(unwrapEntity(raw));
  },
  updateTask: async (id: ID, input: TaskInput): Promise<Task> => {
    const raw = await apiRequest<unknown>(`/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: serializeTask(input),
    });
    return normalizeTask(unwrapEntity(raw));
  },
  updateTaskStatus: async (id: ID, status: Task['status']): Promise<Task> => {
    const raw = await apiRequest<unknown>(`/tasks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: { status },
    });
    return normalizeTask(unwrapEntity(raw));
  },
  deleteTask: async (id: ID): Promise<void> => {
    await apiRequest<unknown>(`/tasks/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },

  // ---------- 发布记录 ----------
  listPublishes: async (): Promise<PublishRecord[]> => {
    const raw = await apiRequest<unknown>('/publishes');
    return unwrapList<unknown>(raw).map(normalizePublish);
  },
  getPublish: async (id: ID): Promise<PublishDetail> => {
    const raw = await apiRequest<unknown>(`/publishes/${encodeURIComponent(id)}`);
    return normalizePublishDetail(unwrapEntity(raw));
  },
  createPublish: async (input: PublishInput): Promise<PublishRecord> => {
    const raw = await apiRequest<unknown>('/publishes', { method: 'POST', body: serializePublish(input) });
    return normalizePublish(unwrapEntity(raw));
  },
  updatePublish: async (id: ID, input: PublishInput): Promise<PublishRecord> => {
    const raw = await apiRequest<unknown>(`/publishes/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: serializePublish(input),
    });
    return normalizePublish(unwrapEntity(raw));
  },
  deletePublish: async (id: ID): Promise<void> => {
    await apiRequest<unknown>(`/publishes/${encodeURIComponent(id)}`, {
      method: 'DELETE',
      query: { confirm: 'true' },
    });
  },

  // ---------- 指标快照 ----------
  listSnapshots: async (publishId: ID): Promise<MetricSnapshot[]> => {
    const raw = await apiRequest<unknown>(`/publishes/${encodeURIComponent(publishId)}/snapshots`);
    return unwrapList<unknown>(raw).map(normalizeSnapshot);
  },
  createSnapshot: async (
    publishId: ID,
    input: SnapshotInput,
    overwrite = false,
  ): Promise<MetricSnapshot> => {
    const raw = await apiRequest<unknown>(`/publishes/${encodeURIComponent(publishId)}/snapshots`, {
      method: 'POST',
      body: { ...serializeSnapshot(input), overwrite },
    });
    return normalizeSnapshot(unwrapEntity(raw));
  },
  updateSnapshot: async (
    publishId: ID,
    snapshotId: ID,
    input: Partial<SnapshotInput>,
  ): Promise<MetricSnapshot> => {
    const body: Record<string, unknown> = {};
    if (input.checkpoint !== undefined) body.checkpoint = input.checkpoint;
    if (input.captured_at !== undefined) body.captured_at = input.captured_at;
    const numericKeys = ['plays', 'likes', 'comments', 'shares', 'favorites', 'followers_gained'] as const;
    numericKeys.forEach((k) => {
      if (input[k] !== undefined) body[k] = Math.max(0, Math.round(Number(input[k]) || 0));
    });
    if (input.completion_rate !== undefined) {
      body.completion_rate =
        input.completion_rate === null || Number.isNaN(Number(input.completion_rate))
          ? null
          : Number(input.completion_rate);
    }
    if (input.notes !== undefined) body.notes = input.notes;
    const raw = await apiRequest<unknown>(
      `/publishes/${encodeURIComponent(publishId)}/snapshots/${encodeURIComponent(snapshotId)}`,
      { method: 'PATCH', body },
    );
    return normalizeSnapshot(unwrapEntity(raw));
  },
  deleteSnapshot: async (publishId: ID, snapshotId: ID): Promise<void> => {
    await apiRequest<unknown>(
      `/publishes/${encodeURIComponent(publishId)}/snapshots/${encodeURIComponent(snapshotId)}`,
      { method: 'DELETE' },
    );
  },

  // ---------- 看板 ----------
  getDashboard: async (params?: {
    from?: string;
    to?: string;
    content_type?: string;
  }): Promise<DashboardData> => {
    const raw = await apiRequest<unknown>('/dashboard', {
      query: {
        from: params?.from,
        to: params?.to,
        content_type: params?.content_type,
      },
    });
    return normalizeDashboard(unwrapEntity(raw));
  },

  // ---------- 备份 / 导出 / 导入 ----------
  listBackups: async (): Promise<{ items: BackupPayload[]; total: number; retention: number | null }> => {
    const raw = await apiRequest<unknown>('/backup');
    const data = unwrapEntity<Record<string, unknown>>(raw) ?? {};
    const items = unwrapList<unknown>({ items: (data as Record<string, unknown>).items }).map(normalizeBackupItem);
    const totalRaw = (data as Record<string, unknown>).total;
    const retentionRaw = (data as Record<string, unknown>).retention;
    return {
      items,
      total: typeof totalRaw === 'number' ? totalRaw : items.length,
      retention: typeof retentionRaw === 'number' ? retentionRaw : null,
    };
  },
  createBackup: async (): Promise<BackupPayload> => {
    const raw = await apiRequest<unknown>('/backup', { method: 'POST' });
    return normalizeBackupItem(unwrapEntity(raw));
  },
  exportJson: async (): Promise<string> => {
    return apiDownload('/export', `workbench-export-${nowStamp()}.json`, downloadBlob);
  },
  importJson: async (payload: unknown): Promise<ImportResult> => {
    const raw = await apiRequest<unknown>('/import', { method: 'POST', body: payload });
    return normalizeImportResult(unwrapEntity(raw));
  },
  downloadBackup: async (): Promise<{ created: BackupPayload; filename: string }> => {
    const created = await api.createBackup();
    const filename = await apiDownload(
      `/backup/${encodeURIComponent(created.file_name)}/download`,
      created.file_name,
      downloadBlob,
    );
    return { created, filename };
  },
  downloadBackupFile: async (fileName: string): Promise<string> => {
    return apiDownload(`/backup/${encodeURIComponent(fileName)}/download`, fileName, downloadBlob);
  },
};

export type { ContentTypePerformance };
