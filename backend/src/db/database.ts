import fs from 'node:fs';
import path from 'node:path';
import { SCHEMA_VERSION } from '../config.js';
import { openSqliteDatabase, SqliteDatabase } from './driver.js';

export type Db = SqliteDatabase;

const DDL = `
CREATE TABLE IF NOT EXISTS topics (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content_type TEXT NOT NULL,
  status TEXT NOT NULL,
  priority TEXT NOT NULL DEFAULT '中',
  tags_json TEXT NOT NULL DEFAULT '[]',
  hook TEXT,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS scripts (
  id TEXT PRIMARY KEY,
  topic_id TEXT NOT NULL REFERENCES topics(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  duration_sec INTEGER NOT NULL DEFAULT 0,
  cover_text TEXT,
  caption TEXT,
  hashtags_json TEXT NOT NULL DEFAULT '[]',
  bgm TEXT,
  shot_list_json TEXT NOT NULL DEFAULT '[]',
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS schedules (
  id TEXT PRIMARY KEY,
  script_id TEXT REFERENCES scripts(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  shoot_date TEXT NOT NULL,
  start_time TEXT,
  end_time TEXT,
  location TEXT,
  status TEXT NOT NULL,
  notes TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  due_date TEXT,
  priority TEXT NOT NULL DEFAULT '中',
  status TEXT NOT NULL,
  related_type TEXT,
  related_id TEXT,
  notes TEXT,
  completed_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS publish_records (
  id TEXT PRIMARY KEY,
  script_id TEXT NOT NULL REFERENCES scripts(id) ON DELETE RESTRICT,
  title TEXT NOT NULL,
  status TEXT NOT NULL,
  publish_at TEXT,
  video_url TEXT,
  cover_text TEXT,
  caption TEXT,
  hashtags_json TEXT NOT NULL DEFAULT '[]',
  review_good TEXT,
  review_improve TEXT,
  review_reusable TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS metric_snapshots (
  id TEXT PRIMARY KEY,
  publish_id TEXT NOT NULL REFERENCES publish_records(id) ON DELETE CASCADE,
  checkpoint TEXT NOT NULL,
  captured_at TEXT NOT NULL,
  plays INTEGER NOT NULL DEFAULT 0,
  likes INTEGER NOT NULL DEFAULT 0,
  comments INTEGER NOT NULL DEFAULT 0,
  shares INTEGER NOT NULL DEFAULT 0,
  favorites INTEGER NOT NULL DEFAULT 0,
  followers_gained INTEGER NOT NULL DEFAULT 0,
  completion_rate REAL,
  notes TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT
);

CREATE INDEX IF NOT EXISTS idx_scripts_topic_id ON scripts(topic_id);
CREATE INDEX IF NOT EXISTS idx_schedules_script_id ON schedules(script_id);
CREATE INDEX IF NOT EXISTS idx_schedules_shoot_date ON schedules(shoot_date);
CREATE INDEX IF NOT EXISTS idx_publish_records_script_id ON publish_records(script_id);
CREATE INDEX IF NOT EXISTS idx_publish_records_status ON publish_records(status);
CREATE INDEX IF NOT EXISTS idx_metric_snapshots_publish_id ON metric_snapshots(publish_id);
CREATE UNIQUE INDEX IF NOT EXISTS idx_metric_snapshots_publish_checkpoint
  ON metric_snapshots(publish_id, checkpoint);
CREATE INDEX IF NOT EXISTS idx_tasks_status_due_date ON tasks(status, due_date);
CREATE INDEX IF NOT EXISTS idx_topics_status ON topics(status);
`;

export function openDatabase(dbPath: string): Db {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }
  const db = openSqliteDatabase(dbPath);
  try {
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
    db.pragma('busy_timeout = 5000');
    db.pragma('synchronous = NORMAL');

    db.exec(DDL);

    const row = db.prepare("SELECT value FROM app_meta WHERE key = 'schema_version'").get() as
      | { value: string | null }
      | undefined;
    if (!row) {
      db.prepare("INSERT INTO app_meta (key, value) VALUES ('schema_version', ?)").run(
        String(SCHEMA_VERSION),
      );
    } else if (row.value !== String(SCHEMA_VERSION)) {
      throw new Error(
        `不支持的数据库 schema_version：${row.value}，当前仅支持 ${SCHEMA_VERSION}`,
      );
    }
    return db;
  } catch (error) {
    closeDatabase(db);
    throw error;
  }
}

export function closeDatabase(db: Db): void {
  try {
    db.close();
  } catch {
    // ignore close errors on shutdown
  }
}

export function getAppMeta(db: Db, key: string): string | null {
  const row = db.prepare('SELECT value FROM app_meta WHERE key = ?').get(key) as
    | { value: string | null }
    | undefined;
  return row ? row.value : null;
}

export function setAppMeta(db: Db, key: string, value: string): void {
  db.prepare(
    'INSERT INTO app_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  ).run(key, value);
}
