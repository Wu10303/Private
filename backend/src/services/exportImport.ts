import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { SCHEMA_VERSION } from '../config.js';
import { Db } from '../db/database.js';
import {
  PublishRow,
  ScriptRow,
  ScheduleRow,
  SnapshotRow,
  TaskRow,
  TopicRow,
  parseJsonArray,
} from '../db/mappers.js';
import { AppError } from '../lib/errors.js';
import {
  ShotItem,
  exportAppMetaRowSchema,
  exportPublishRowSchema,
  exportScheduleRowSchema,
  exportScriptRowSchema,
  exportSnapshotRowSchema,
  exportTaskRowSchema,
  exportTopicRowSchema,
} from '../lib/validation.js';
import { formatFileStamp, toLocalDateTimeStamp } from '../lib/time.js';
import { createBackup, exportsDir, relativeToBackend } from './backup.js';

export type ExportTopicRow = z.infer<typeof exportTopicRowSchema>;
export type ExportScriptRow = z.infer<typeof exportScriptRowSchema>;
export type ExportScheduleRow = z.infer<typeof exportScheduleRowSchema>;
export type ExportTaskRow = z.infer<typeof exportTaskRowSchema>;
export type ExportPublishRow = z.infer<typeof exportPublishRowSchema>;
export type ExportSnapshotRow = z.infer<typeof exportSnapshotRowSchema>;
export type ExportAppMetaRow = z.infer<typeof exportAppMetaRowSchema>;

export interface ExportTables {
  topics: ExportTopicRow[];
  scripts: ExportScriptRow[];
  schedules: ExportScheduleRow[];
  tasks: ExportTaskRow[];
  publish_records: ExportPublishRow[];
  metric_snapshots: ExportSnapshotRow[];
  app_meta: ExportAppMetaRow[];
}

export interface ExportCounts {
  topics: number;
  scripts: number;
  schedules: number;
  tasks: number;
  publish_records: number;
  metric_snapshots: number;
  app_meta: number;
}

export interface ExportPayload {
  schema_version: number;
  app: string;
  exported_at: string;
  tables: ExportTables;
}

export interface ExportFileMeta {
  file_name: string;
  relative_path: string;
  created_at: string;
  schema_version: number;
  counts: ExportCounts;
}

export interface ImportIssue {
  table: string;
  index: number | null;
  id: string | null;
  field: string;
  message: string;
}

function countTables(tables: ExportTables): ExportCounts {
  return {
    topics: tables.topics.length,
    scripts: tables.scripts.length,
    schedules: tables.schedules.length,
    tasks: tables.tasks.length,
    publish_records: tables.publish_records.length,
    metric_snapshots: tables.metric_snapshots.length,
    app_meta: tables.app_meta.length,
  };
}

export function buildExportPayload(db: Db, now: Date = new Date()): ExportPayload {
  const readAll = db.transaction((): ExportTables => {
    const topics = (
      db.prepare('SELECT * FROM topics ORDER BY id ASC').all() as TopicRow[]
    ).map((r): ExportTopicRow => ({
      id: r.id,
      title: r.title,
      content_type: r.content_type as ExportTopicRow['content_type'],
      status: r.status as ExportTopicRow['status'],
      priority: r.priority as ExportTopicRow['priority'],
      tags: parseJsonArray<string>(r.tags_json),
      hook: r.hook,
      notes: r.notes,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));

    const scripts = (
      db.prepare('SELECT * FROM scripts ORDER BY id ASC').all() as ScriptRow[]
    ).map((r): ExportScriptRow => ({
      id: r.id,
      topic_id: r.topic_id,
      title: r.title,
      status: r.status as ExportScriptRow['status'],
      duration_sec: r.duration_sec,
      cover_text: r.cover_text,
      caption: r.caption,
      hashtags: parseJsonArray<string>(r.hashtags_json),
      bgm: r.bgm,
      shot_list: parseJsonArray<ShotItem>(r.shot_list_json),
      notes: r.notes,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));

    const schedules = (
      db.prepare('SELECT * FROM schedules ORDER BY id ASC').all() as ScheduleRow[]
    ).map((r): ExportScheduleRow => ({
      id: r.id,
      script_id: r.script_id,
      title: r.title,
      shoot_date: r.shoot_date,
      start_time: r.start_time,
      end_time: r.end_time,
      location: r.location,
      status: r.status as ExportScheduleRow['status'],
      notes: r.notes,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));

    const tasks = (
      db.prepare('SELECT * FROM tasks ORDER BY id ASC').all() as TaskRow[]
    ).map((r): ExportTaskRow => ({
      id: r.id,
      title: r.title,
      due_date: r.due_date,
      priority: r.priority as ExportTaskRow['priority'],
      status: r.status as ExportTaskRow['status'],
      related_type: (r.related_type as ExportTaskRow['related_type']) ?? null,
      related_id: r.related_id,
      notes: r.notes,
      completed_at: r.completed_at,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));

    const publish_records = (
      db.prepare('SELECT * FROM publish_records ORDER BY id ASC').all() as PublishRow[]
    ).map((r): ExportPublishRow => ({
      id: r.id,
      script_id: r.script_id,
      title: r.title,
      status: r.status as ExportPublishRow['status'],
      publish_at: r.publish_at,
      video_url: r.video_url,
      cover_text: r.cover_text,
      caption: r.caption,
      hashtags: parseJsonArray<string>(r.hashtags_json),
      review_good: r.review_good,
      review_improve: r.review_improve,
      review_reusable: r.review_reusable,
      created_at: r.created_at,
      updated_at: r.updated_at,
    }));

    const metric_snapshots = (
      db.prepare('SELECT * FROM metric_snapshots ORDER BY id ASC').all() as SnapshotRow[]
    ).map((r): ExportSnapshotRow => ({
      id: r.id,
      publish_id: r.publish_id,
      checkpoint: r.checkpoint as ExportSnapshotRow['checkpoint'],
      captured_at: r.captured_at,
      plays: r.plays,
      likes: r.likes,
      comments: r.comments,
      shares: r.shares,
      favorites: r.favorites,
      followers_gained: r.followers_gained,
      completion_rate: r.completion_rate,
      notes: r.notes,
      created_at: r.created_at,
    }));

    const app_meta = (
      db.prepare('SELECT key, value FROM app_meta ORDER BY key ASC').all() as Array<{
        key: string;
        value: string | null;
      }>
    ).map((r): ExportAppMetaRow => ({ key: r.key, value: r.value ?? '' }));

    return { topics, scripts, schedules, tasks, publish_records, metric_snapshots, app_meta };
  });

  const tables = readAll();
  return {
    schema_version: SCHEMA_VERSION,
    app: 'douyin-workbench',
    exported_at: now.toISOString(),
    tables,
  };
}

export function writeExportFile(
  db: Db,
  dataDir: string,
  now: Date = new Date(),
): { payload: ExportPayload; json: string; meta: ExportFileMeta } {
  const payload = buildExportPayload(db, now);
  const dir = exportsDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });

  let offset = 0;
  let fileName = `workbench-export-${formatFileStamp(now)}.json`;
  while (fs.existsSync(path.join(dir, fileName))) {
    offset += 1;
    fileName = `workbench-export-${toLocalDateTimeStamp(now, offset)}.json`;
  }
  const full = path.join(dir, fileName);
  const json = `${JSON.stringify(payload, null, 2)}\n`;
  fs.writeFileSync(full, json, 'utf8');

  return {
    payload,
    json,
    meta: {
      file_name: fileName,
      relative_path: relativeToBackend(full),
      created_at: now.toISOString(),
      schema_version: SCHEMA_VERSION,
      counts: countTables(payload.tables),
    },
  };
}

interface ValidatedImportData {
  topics: ExportTopicRow[];
  scripts: ExportScriptRow[];
  schedules: ExportScheduleRow[];
  tasks: ExportTaskRow[];
  publish_records: ExportPublishRow[];
  metric_snapshots: ExportSnapshotRow[];
  app_meta: ExportAppMetaRow[];
}

function validateImportTables(tables: unknown): {
  errors: ImportIssue[];
  data: ValidatedImportData;
} {
  const errors: ImportIssue[] = [];
  const data: ValidatedImportData = {
    topics: [],
    scripts: [],
    schedules: [],
    tasks: [],
    publish_records: [],
    metric_snapshots: [],
    app_meta: [],
  };

  if (tables === null || typeof tables !== 'object' || Array.isArray(tables)) {
    errors.push({
      table: 'tables',
      index: null,
      id: null,
      field: 'tables',
      message: 'tables 必须为对象',
    });
    return { errors, data };
  }
  const rawTables = tables as Record<string, unknown>;

  const specs: Array<{
    name: keyof ValidatedImportData;
    schema: z.ZodTypeAny;
    required: boolean;
  }> = [
    { name: 'topics', schema: exportTopicRowSchema, required: true },
    { name: 'scripts', schema: exportScriptRowSchema, required: true },
    { name: 'schedules', schema: exportScheduleRowSchema, required: true },
    { name: 'tasks', schema: exportTaskRowSchema, required: true },
    { name: 'publish_records', schema: exportPublishRowSchema, required: true },
    { name: 'metric_snapshots', schema: exportSnapshotRowSchema, required: true },
    { name: 'app_meta', schema: exportAppMetaRowSchema, required: false },
  ];

  for (const spec of specs) {
    let raw = rawTables[spec.name];
    if (raw === undefined && !spec.required) raw = [];
    if (!Array.isArray(raw)) {
      errors.push({
        table: 'tables',
        index: null,
        id: null,
        field: spec.name,
        message: `tables.${spec.name} 必须为数组`,
      });
      continue;
    }
    const seen = new Set<string>();
    raw.forEach((entry, index) => {
      const rawId =
        entry && typeof entry === 'object' && typeof (entry as { id?: unknown }).id === 'string'
          ? ((entry as { id: string }).id)
          : null;
      const result = spec.schema.safeParse(entry);
      if (!result.success) {
        for (const issue of result.error.issues) {
          errors.push({
            table: spec.name,
            index,
            id: rawId,
            field: issue.path.length > 0 ? issue.path.join('.') : '(row)',
            message: issue.message,
          });
        }
        return;
      }
      const row = result.data as { id?: string; key?: string };
      const uniqueKey = spec.name === 'app_meta' ? (row.key as string) : (row.id as string);
      if (seen.has(uniqueKey)) {
        errors.push({
          table: spec.name,
          index,
          id: rawId,
          field: spec.name === 'app_meta' ? 'key' : 'id',
          message: spec.name === 'app_meta' ? 'key 在表内重复' : 'id 在表内重复',
        });
        return;
      }
      seen.add(uniqueKey);
      (data[spec.name] as unknown[]).push(result.data);
    });
  }

  // Cross-table / business-rule checks on rows that parsed successfully.
  const topicIds = new Set(data.topics.map((t) => t.id));
  const scriptIds = new Set(data.scripts.map((s) => s.id));
  const publishIds = new Set(data.publish_records.map((p) => p.id));

  data.scripts.forEach((row, index) => {
    if (!topicIds.has(row.topic_id)) {
      errors.push({
        table: 'scripts',
        index,
        id: row.id,
        field: 'topic_id',
        message: '引用的选题不存在',
      });
    }
  });

  data.schedules.forEach((row, index) => {
    if (row.script_id !== null && !scriptIds.has(row.script_id)) {
      errors.push({
        table: 'schedules',
        index,
        id: row.id,
        field: 'script_id',
        message: '引用的脚本不存在',
      });
    }
    if (row.start_time !== null && row.end_time !== null && row.end_time <= row.start_time) {
      errors.push({
        table: 'schedules',
        index,
        id: row.id,
        field: 'end_time',
        message: '结束时间必须晚于开始时间',
      });
    }
  });

  data.tasks.forEach((row, index) => {
    if ((row.related_type === null) !== (row.related_id === null)) {
      errors.push({
        table: 'tasks',
        index,
        id: row.id,
        field: row.related_id === null ? 'related_id' : 'related_type',
        message: 'related_type 与 related_id 需同时提供或同时为空',
      });
    }
  });

  data.publish_records.forEach((row, index) => {
    if (!scriptIds.has(row.script_id)) {
      errors.push({
        table: 'publish_records',
        index,
        id: row.id,
        field: 'script_id',
        message: '引用的脚本不存在',
      });
    }
    if (row.status === '已发布' && !row.publish_at) {
      errors.push({
        table: 'publish_records',
        index,
        id: row.id,
        field: 'publish_at',
        message: '发布状态为已发布时必须填写 publish_at',
      });
    }
  });

  const snapshotKeys = new Set<string>();
  data.metric_snapshots.forEach((row, index) => {
    if (!publishIds.has(row.publish_id)) {
      errors.push({
        table: 'metric_snapshots',
        index,
        id: row.id,
        field: 'publish_id',
        message: '引用的发布记录不存在',
      });
    }
    const key = `${row.publish_id}\u0000${row.checkpoint}`;
    if (snapshotKeys.has(key)) {
      errors.push({
        table: 'metric_snapshots',
        index,
        id: row.id,
        field: 'checkpoint',
        message: '同一发布记录的快照节点重复',
      });
    }
    snapshotKeys.add(key);
  });

  return { errors, data };
}

export function validateImportPayload(raw: unknown): {
  errors: ImportIssue[];
  data?: ValidatedImportData;
} {
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) {
    return {
      errors: [
        {
          table: 'root',
          index: null,
          id: null,
          field: '(root)',
          message: '导入数据必须为 JSON 对象',
        },
      ],
    };
  }
  const body = raw as Record<string, unknown>;
  const { errors, data } = validateImportTables(body.tables);
  return errors.length > 0 ? { errors } : { errors, data };
}

export interface ImportResult {
  imported: true;
  schema_version: number;
  counts: ExportCounts;
  backup_file: {
    file_name: string;
    relative_path: string;
    size_bytes: number;
    created_at: string;
  };
}

export function importData(
  db: Db,
  dataDir: string,
  raw: unknown,
  now: Date = new Date(),
): ImportResult {
  const isObject = raw !== null && typeof raw === 'object' && !Array.isArray(raw);
  const body = isObject ? (raw as Record<string, unknown>) : {};
  const rawVersion = isObject ? body.schema_version : undefined;
  if (rawVersion !== SCHEMA_VERSION) {
    const received = rawVersion === undefined ? null : rawVersion;
    const display = rawVersion === undefined ? '空' : JSON.stringify(rawVersion);
    throw new AppError(
      400,
      'SCHEMA_VERSION_MISMATCH',
      `schema_version 不匹配：当前仅支持 ${SCHEMA_VERSION}，收到 ${display}`,
      { expected: SCHEMA_VERSION, received },
    );
  }

  // Back up current database after version check, before validating/writing.
  const backup = createBackup(db, dataDir, now);

  const validation = validateImportPayload(raw);
  if (validation.errors.length > 0 || !validation.data) {
    const count = validation.errors.length;
    throw new AppError(
      400,
      'IMPORT_VALIDATION_FAILED',
      `导入数据校验失败，共 ${count} 处错误，未修改任何数据`,
      validation.errors,
    );
  }
  const data = validation.data;

  try {
    const replace = db.transaction(() => {
      db.exec(`
        DELETE FROM metric_snapshots;
        DELETE FROM publish_records;
        DELETE FROM schedules;
        DELETE FROM tasks;
        DELETE FROM scripts;
        DELETE FROM topics;
        DELETE FROM app_meta;
      `);

      const insertTopic = db.prepare(`
        INSERT INTO topics (id, title, content_type, status, priority, tags_json, hook, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of data.topics) {
        insertTopic.run(
          row.id,
          row.title,
          row.content_type,
          row.status,
          row.priority,
          JSON.stringify(row.tags),
          row.hook,
          row.notes,
          row.created_at,
          row.updated_at,
        );
      }

      const insertScript = db.prepare(`
        INSERT INTO scripts (id, topic_id, title, status, duration_sec, cover_text, caption, hashtags_json, bgm, shot_list_json, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of data.scripts) {
        insertScript.run(
          row.id,
          row.topic_id,
          row.title,
          row.status,
          row.duration_sec,
          row.cover_text,
          row.caption,
          JSON.stringify(row.hashtags),
          row.bgm,
          JSON.stringify(row.shot_list),
          row.notes,
          row.created_at,
          row.updated_at,
        );
      }

      const insertSchedule = db.prepare(`
        INSERT INTO schedules (id, script_id, title, shoot_date, start_time, end_time, location, status, notes, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of data.schedules) {
        insertSchedule.run(
          row.id,
          row.script_id,
          row.title,
          row.shoot_date,
          row.start_time,
          row.end_time,
          row.location,
          row.status,
          row.notes,
          row.created_at,
          row.updated_at,
        );
      }

      const insertTask = db.prepare(`
        INSERT INTO tasks (id, title, due_date, priority, status, related_type, related_id, notes, completed_at, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of data.tasks) {
        insertTask.run(
          row.id,
          row.title,
          row.due_date,
          row.priority,
          row.status,
          row.related_type,
          row.related_id,
          row.notes,
          row.completed_at,
          row.created_at,
          row.updated_at,
        );
      }

      const insertPublish = db.prepare(`
        INSERT INTO publish_records (id, script_id, title, status, publish_at, video_url, cover_text, caption, hashtags_json, review_good, review_improve, review_reusable, created_at, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of data.publish_records) {
        insertPublish.run(
          row.id,
          row.script_id,
          row.title,
          row.status,
          row.publish_at,
          row.video_url,
          row.cover_text,
          row.caption,
          JSON.stringify(row.hashtags),
          row.review_good,
          row.review_improve,
          row.review_reusable,
          row.created_at,
          row.updated_at,
        );
      }

      const insertSnapshot = db.prepare(`
        INSERT INTO metric_snapshots (id, publish_id, checkpoint, captured_at, plays, likes, comments, shares, favorites, followers_gained, completion_rate, notes, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `);
      for (const row of data.metric_snapshots) {
        insertSnapshot.run(
          row.id,
          row.publish_id,
          row.checkpoint,
          row.captured_at,
          row.plays,
          row.likes,
          row.comments,
          row.shares,
          row.favorites,
          row.followers_gained,
          row.completion_rate,
          row.notes,
          row.created_at,
        );
      }

      const insertMeta = db.prepare('INSERT INTO app_meta (key, value) VALUES (?, ?)');
      for (const row of data.app_meta) {
        insertMeta.run(row.key, row.value);
      }
      db.prepare(
        "INSERT INTO app_meta (key, value) VALUES ('schema_version', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      ).run(String(SCHEMA_VERSION));
    });
    replace();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new AppError(400, 'IMPORT_ROLLBACK', `导入失败已回滚：${message}`);
  }

  const count = (table: string): number => {
    const row = db.prepare(`SELECT COUNT(*) AS c FROM ${table}`).get() as { c: number };
    return row.c;
  };
  const counts: ExportCounts = {
    topics: count('topics'),
    scripts: count('scripts'),
    schedules: count('schedules'),
    tasks: count('tasks'),
    publish_records: count('publish_records'),
    metric_snapshots: count('metric_snapshots'),
    app_meta: count('app_meta'),
  };

  return {
    imported: true,
    schema_version: SCHEMA_VERSION,
    counts,
    backup_file: {
      file_name: backup.file_name,
      relative_path: backup.relative_path,
      size_bytes: backup.size_bytes,
      created_at: backup.created_at,
    },
  };
}
