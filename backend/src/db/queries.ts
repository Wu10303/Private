import { notFoundError } from '../lib/errors.js';
import { Db } from './database.js';
import {
  ScriptJoinedRow,
  ScheduleJoinedRow,
  TopicRow,
  PublishJoinedRow,
  mapPublish,
  mapSchedule,
  mapScript,
  mapTask,
  mapTopic,
  getLatestSnapshotForPublish,
  listSnapshotsForPublish,
  ScriptRow,
  ScheduleRow,
  TaskRow,
  PublishRow,
  TopicApi,
  ScriptApi,
  ScheduleApi,
  TaskApi,
  PublishApi,
} from './mappers.js';

export const TOPIC_SELECT = `
  SELECT t.*, (SELECT COUNT(*) FROM scripts s WHERE s.topic_id = t.id) AS script_count
  FROM topics t
`;

export const SCRIPT_SELECT = `
  SELECT s.*, t.title AS topic_title, t.content_type AS topic_content_type,
         t.tags_json AS topic_tags_json,
         (SELECT COUNT(*) FROM publish_records p WHERE p.script_id = s.id) AS publish_count
  FROM scripts s
  JOIN topics t ON t.id = s.topic_id
`;

export const SCHEDULE_SELECT = `
  SELECT sc.*, s.title AS script_title
  FROM schedules sc
  LEFT JOIN scripts s ON s.id = sc.script_id
`;

export const PUBLISH_SELECT = `
  SELECT p.*, s.title AS script_title, t.id AS topic_id, t.title AS topic_title,
         t.content_type AS content_type,
         (SELECT COUNT(*) FROM metric_snapshots ms WHERE ms.publish_id = p.id) AS snapshot_count
  FROM publish_records p
  JOIN scripts s ON s.id = p.script_id
  JOIN topics t ON t.id = s.topic_id
`;

export function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export function findTopicRow(db: Db, id: string): TopicRow | undefined {
  return db.prepare('SELECT * FROM topics WHERE id = ?').get(id) as TopicRow | undefined;
}

export function getTopicApi(db: Db, id: string): TopicApi | null {
  const row = db.prepare(`${TOPIC_SELECT} WHERE t.id = ?`).get(id) as
    | (TopicRow & { script_count: number })
    | undefined;
  return row ? mapTopic(row) : null;
}

export function getTopicOrThrow(db: Db, id: string): TopicApi {
  const topic = getTopicApi(db, id);
  if (!topic) throw notFoundError('TOPIC_NOT_FOUND', '选题不存在', { id });
  return topic;
}

export function findScriptRow(db: Db, id: string): ScriptRow | undefined {
  return db.prepare('SELECT * FROM scripts WHERE id = ?').get(id) as ScriptRow | undefined;
}

export function getScriptApi(db: Db, id: string): ScriptApi | null {
  const row = db.prepare(`${SCRIPT_SELECT} WHERE s.id = ?`).get(id) as ScriptJoinedRow | undefined;
  return row ? mapScript(row) : null;
}

export function getScriptOrThrow(db: Db, id: string): ScriptApi {
  const script = getScriptApi(db, id);
  if (!script) throw notFoundError('SCRIPT_NOT_FOUND', '脚本不存在', { id });
  return script;
}

export function findScheduleRow(db: Db, id: string): ScheduleRow | undefined {
  return db.prepare('SELECT * FROM schedules WHERE id = ?').get(id) as ScheduleRow | undefined;
}

export function getScheduleOrThrow(db: Db, id: string): ScheduleApi {
  const row = db.prepare(`${SCHEDULE_SELECT} WHERE sc.id = ?`).get(id) as
    | ScheduleJoinedRow
    | undefined;
  if (!row) throw notFoundError('SCHEDULE_NOT_FOUND', '排期不存在', { id });
  return mapSchedule(row);
}

export function getTaskOrThrow(db: Db, id: string): TaskApi {
  const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
  if (!row) throw notFoundError('TASK_NOT_FOUND', '待办不存在', { id });
  return mapTask(row);
}

export function findPublishRow(db: Db, id: string): PublishRow | undefined {
  return db.prepare('SELECT * FROM publish_records WHERE id = ?').get(id) as
    | PublishRow
    | undefined;
}

export function getPublishApi(db: Db, id: string, includeSnapshots = false): PublishApi | null {
  const row = db.prepare(`${PUBLISH_SELECT} WHERE p.id = ?`).get(id) as
    | PublishJoinedRow
    | undefined;
  if (!row) return null;
  const latest = getLatestSnapshotForPublish(db, id);
  if (includeSnapshots) {
    const snapshots = listSnapshotsForPublish(db, id);
    return mapPublish(row, latest, snapshots);
  }
  return mapPublish(row, latest);
}

export function getPublishOrThrow(db: Db, id: string, includeSnapshots = false): PublishApi {
  const publish = getPublishApi(db, id, includeSnapshots);
  if (!publish) throw notFoundError('PUBLISH_NOT_FOUND', '发布记录不存在', { id });
  return publish;
}
