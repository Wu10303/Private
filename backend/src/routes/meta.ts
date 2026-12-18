import path from 'node:path';
import { FastifyInstance } from 'fastify';
import {
  APP_NAME,
  APP_VERSION,
  BACKEND_ROOT,
  SCHEMA_VERSION,
} from '../config.js';
import { DEFAULTS_PUBLIC, ENUMS } from '../constants.js';
import { AppContext } from '../context.js';
import { nowIso } from '../lib/time.js';

function relativePosix(from: string, to: string): string {
  return path.relative(from, to).split(path.sep).join('/');
}

export function registerMetaRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/health', () => {
    let ready = false;
    let journalMode = 'unknown';
    let foreignKeys = false;
    try {
      ctx.db.prepare('SELECT 1').get();
      ready = true;
      journalMode = String(ctx.db.pragma('journal_mode', { simple: true })).toLowerCase();
      foreignKeys = Number(ctx.db.pragma('foreign_keys', { simple: true })) === 1;
    } catch {
      ready = false;
    }
    return {
      data: {
        status: ready ? 'ok' : 'error',
        app: APP_NAME,
        version: APP_VERSION,
        schema_version: SCHEMA_VERSION,
        server_time: nowIso(),
        db: {
          ready,
          relative_path:
            ctx.dbPath === ':memory:'
              ? ':memory:'
              : relativePosix(BACKEND_ROOT, ctx.dbPath),
          journal_mode: journalMode,
          foreign_keys: foreignKeys,
        },
        frontend: {
          dist_relative_path: relativePosix(BACKEND_ROOT, ctx.frontendDistDir),
          available: ctx.frontendAvailable,
        },
      },
    };
  });

  app.get('/api/meta', () => {
    return {
      data: {
        schema_version: SCHEMA_VERSION,
        enums: ENUMS,
        defaults: DEFAULTS_PUBLIC,
      },
    };
  });
}
