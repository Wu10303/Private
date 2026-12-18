import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PublishStatus, ScriptStatus, TaskStatus, TopicStatus } from './constants.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const BACKEND_ROOT = path.resolve(__dirname, '..');
export const APP_NAME = 'douyin-workbench-backend';
export const APP_VERSION = '1.0.0';
export const SCHEMA_VERSION = 1;

export const DEFAULT_DATA_DIR = path.join(BACKEND_ROOT, 'data');
export const DEFAULT_DB_PATH = path.join(DEFAULT_DATA_DIR, 'workbench.db');
export const DEFAULT_FRONTEND_DIST_DIR = path.resolve(BACKEND_ROOT, '..', 'frontend', 'dist');

export const DEFAULT_HOST = '127.0.0.1';
export const DEFAULT_PORT = 8787;
export const BACKUP_RETENTION = 14;

export type { PublishStatus, ScriptStatus, TaskStatus, TopicStatus };
