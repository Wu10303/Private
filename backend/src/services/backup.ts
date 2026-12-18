import fs from 'node:fs';
import path from 'node:path';
import { BACKEND_ROOT, BACKUP_RETENTION } from '../config.js';
import { getAppMeta, setAppMeta, Db } from '../db/database.js';
import { AppError, notFoundError, validationError } from '../lib/errors.js';
import { formatFileStamp, toLocalDateTimeStamp, todayLocalDate } from '../lib/time.js';

export const BACKUP_FILE_RE = /^workbench-\d{8}-\d{6}\.db$/;

export interface BackupFileInfo {
  file_name: string;
  relative_path: string;
  size_bytes: number;
  created_at: string;
}

export interface BackupCreateResult extends BackupFileInfo {
  retention: number;
  pruned_count: number;
}

export function backupsDir(dataDir: string): string {
  return path.join(dataDir, 'backups');
}

export function exportsDir(dataDir: string): string {
  return path.join(dataDir, 'exports');
}

export function relativeToBackend(filePath: string): string {
  return path.relative(BACKEND_ROOT, filePath).split(path.sep).join('/');
}

export function listBackupFiles(dataDir: string): BackupFileInfo[] {
  const dir = backupsDir(dataDir);
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .filter((name) => BACKUP_FILE_RE.test(name))
    .sort()
    .reverse();
  const items: BackupFileInfo[] = [];
  for (const name of files) {
    const full = path.join(dir, name);
    let stat: fs.Stats;
    try {
      stat = fs.statSync(full);
    } catch {
      continue;
    }
    if (!stat.isFile()) continue;
    items.push({
      file_name: name,
      relative_path: relativeToBackend(full),
      size_bytes: stat.size,
      created_at: stat.mtime.toISOString(),
    });
  }
  return items;
}

export function pruneBackups(dataDir: string, retention = BACKUP_RETENTION): number {
  const dir = backupsDir(dataDir);
  if (!fs.existsSync(dir)) return 0;
  const files = fs
    .readdirSync(dir)
    .filter((name) => BACKUP_FILE_RE.test(name))
    .sort();
  let pruned = 0;
  while (files.length > retention) {
    const oldest = files.shift() as string;
    try {
      fs.unlinkSync(path.join(dir, oldest));
      pruned += 1;
    } catch {
      // best effort cleanup
    }
  }
  return pruned;
}

export function createBackup(db: Db, dataDir: string, now: Date = new Date()): BackupCreateResult {
  const dir = backupsDir(dataDir);
  fs.mkdirSync(dir, { recursive: true });

  let offset = 0;
  let fileName = `workbench-${formatFileStamp(now)}.db`;
  while (fs.existsSync(path.join(dir, fileName))) {
    offset += 1;
    if (offset > 86400) {
      throw new AppError(500, 'BACKUP_FAILED', '无法生成唯一的备份文件名');
    }
    fileName = `workbench-${toLocalDateTimeStamp(now, offset)}.db`;
  }
  const target = path.join(dir, fileName);
  const escaped = target.replace(/'/g, "''");
  db.exec(`VACUUM INTO '${escaped}'`);

  const pruned = pruneBackups(dataDir, BACKUP_RETENTION);
  const stat = fs.statSync(target);
  return {
    file_name: fileName,
    relative_path: relativeToBackend(target),
    size_bytes: stat.size,
    created_at: now.toISOString(),
    retention: BACKUP_RETENTION,
    pruned_count: pruned,
  };
}

export function runDailyAutoBackup(
  db: Db,
  dataDir: string,
  now: Date = new Date(),
): BackupCreateResult | null {
  const today = todayLocalDate(now);
  const last = getAppMeta(db, 'last_auto_backup_date');
  if (last === today) return null;
  const result = createBackup(db, dataDir, now);
  setAppMeta(db, 'last_auto_backup_date', today);
  return result;
}

export function readBackupFile(
  dataDir: string,
  fileName: string,
): { info: BackupFileInfo; content: Buffer } {
  if (typeof fileName !== 'string' || !BACKUP_FILE_RE.test(fileName)) {
    throw validationError([{ path: 'file_name', message: '备份文件名不合法' }]);
  }
  const dir = backupsDir(dataDir);
  const resolvedDir = path.resolve(dir);
  const full = path.resolve(resolvedDir, fileName);
  if (path.dirname(full) !== resolvedDir || path.basename(full) !== fileName) {
    throw validationError([{ path: 'file_name', message: '备份文件名不合法' }]);
  }
  if (!fs.existsSync(full)) {
    throw notFoundError('BACKUP_NOT_FOUND', '备份文件不存在', { file_name: fileName });
  }
  let stat: fs.Stats;
  try {
    stat = fs.lstatSync(full);
  } catch {
    throw notFoundError('BACKUP_NOT_FOUND', '备份文件不存在', { file_name: fileName });
  }
  if (!stat.isFile()) {
    throw notFoundError('BACKUP_NOT_FOUND', '备份文件不存在', { file_name: fileName });
  }
  const content = fs.readFileSync(full);
  return {
    info: {
      file_name: fileName,
      relative_path: relativeToBackend(full),
      size_bytes: stat.size,
      created_at: stat.mtime.toISOString(),
    },
    content,
  };
}
