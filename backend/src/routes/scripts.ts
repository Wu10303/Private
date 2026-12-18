import { FastifyInstance } from 'fastify';
import { DEFAULTS } from '../constants.js';
import { AppContext } from '../context.js';
import { ScriptJoinedRow, ScriptRow, mapScript } from '../db/mappers.js';
import {
  SCRIPT_SELECT,
  escapeLike,
  findScriptRow,
  findTopicRow,
  getScriptOrThrow,
} from '../db/queries.js';
import { AppError, notFoundError, validationError } from '../lib/errors.js';
import { requireBody, sendData } from '../lib/http.js';
import { newId } from '../lib/ids.js';
import { nowIso } from '../lib/time.js';
import {
  normalizeOptionalText,
  parseScriptsImportEnvelope,
  parseWithSchema,
  scriptCreateSchema,
  scriptPatchSchema,
  scriptsQuerySchema,
} from '../lib/validation.js';
import { importScriptsBatch } from '../services/scriptsImport.js';

export function registerScriptRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/api/scripts', (request) => {
    const q = parseWithSchema(scriptsQuerySchema, request.query ?? {});
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.search) {
      const like = `%${escapeLike(q.search)}%`;
      where.push(
        "(s.title LIKE ? ESCAPE '\\' OR COALESCE(s.caption, '') LIKE ? ESCAPE '\\' OR COALESCE(s.cover_text, '') LIKE ? ESCAPE '\\' OR COALESCE(s.bgm, '') LIKE ? ESCAPE '\\' OR COALESCE(s.notes, '') LIKE ? ESCAPE '\\' OR s.hashtags_json LIKE ? ESCAPE '\\' OR t.title LIKE ? ESCAPE '\\')",
      );
      params.push(like, like, like, like, like, like, like);
    }
    if (q.topic_id) {
      where.push('s.topic_id = ?');
      params.push(q.topic_id);
    }
    if (q.status) {
      where.push('s.status = ?');
      params.push(q.status);
    }
    if (q.content_type) {
      where.push('t.content_type = ?');
      params.push(q.content_type);
    }
    const sql = `${SCRIPT_SELECT} ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY s.updated_at DESC, s.id DESC`;
    const rows = db.prepare(sql).all(...params) as ScriptJoinedRow[];
    const items = rows.map(mapScript);
    return { data: { items, total: items.length } };
  });

  app.post('/api/scripts', (request, reply) => {
    const body = parseWithSchema(scriptCreateSchema, requireBody(request));
    const topic = findTopicRow(db, body.topic_id);
    if (!topic) {
      throw validationError([{ path: 'topic_id', message: '关联的选题不存在' }]);
    }
    const id = newId('scr');
    const now = nowIso();
    const run = db.transaction(() => {
      db.prepare(
        `INSERT INTO scripts (id, topic_id, title, status, duration_sec, cover_text, caption, hashtags_json, bgm, shot_list_json, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        body.topic_id,
        body.title,
        body.status ?? DEFAULTS.scriptStatus,
        body.duration_sec ?? 0,
        normalizeOptionalText(body.cover_text),
        normalizeOptionalText(body.caption),
        JSON.stringify(body.hashtags ?? []),
        normalizeOptionalText(body.bgm),
        JSON.stringify(body.shot_list ?? []),
        normalizeOptionalText(body.notes),
        now,
        now,
      );
      if (topic.status === '灵感') {
        db.prepare("UPDATE topics SET status = '已立项', updated_at = ? WHERE id = ?").run(
          now,
          topic.id,
        );
      }
    });
    run();
    return sendData(reply, 201, getScriptOrThrow(db, id));
  });

  app.post('/api/scripts/import', (request, reply) => {
    const raw = requireBody(request);
    const { items } = parseScriptsImportEnvelope(raw);
    try {
      const result = importScriptsBatch(db, items);
      return sendData(reply, 201, result);
    } catch (error) {
      if (error instanceof AppError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new AppError(400, 'IMPORT_ROLLBACK', `批量导入失败已回滚：${message}`);
    }
  });

  app.get<{ Params: { id: string } }>('/api/scripts/:id', (request) => {
    return { data: getScriptOrThrow(db, request.params.id) };
  });

  app.patch<{ Params: { id: string } }>('/api/scripts/:id', (request) => {
    const { id } = request.params;
    const row = findScriptRow(db, id);
    if (!row) throw notFoundError('SCRIPT_NOT_FOUND', '脚本不存在', { id });
    const body = parseWithSchema(scriptPatchSchema, requireBody(request));

    if (body.topic_id !== undefined && !findTopicRow(db, body.topic_id)) {
      throw validationError([{ path: 'topic_id', message: '关联的选题不存在' }]);
    }

    const now = nowIso();
    db.prepare(
      `UPDATE scripts
       SET topic_id = ?, title = ?, status = ?, duration_sec = ?, cover_text = ?, caption = ?,
           hashtags_json = ?, bgm = ?, shot_list_json = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      body.topic_id ?? row.topic_id,
      body.title ?? row.title,
      body.status ?? row.status,
      body.duration_sec ?? row.duration_sec,
      body.cover_text !== undefined ? normalizeOptionalText(body.cover_text) : row.cover_text,
      body.caption !== undefined ? normalizeOptionalText(body.caption) : row.caption,
      body.hashtags !== undefined ? JSON.stringify(body.hashtags) : row.hashtags_json,
      body.bgm !== undefined ? normalizeOptionalText(body.bgm) : row.bgm,
      body.shot_list !== undefined ? JSON.stringify(body.shot_list) : row.shot_list_json,
      body.notes !== undefined ? normalizeOptionalText(body.notes) : row.notes,
      now,
      id,
    );
    return { data: getScriptOrThrow(db, id) };
  });

  app.delete<{ Params: { id: string } }>('/api/scripts/:id', (request) => {
    const { id } = request.params;
    const row = findScriptRow(db, id);
    if (!row) throw notFoundError('SCRIPT_NOT_FOUND', '脚本不存在', { id });
    const publishCount = (
      db.prepare('SELECT COUNT(*) AS c FROM publish_records WHERE script_id = ?').get(id) as {
        c: number;
      }
    ).c;
    if (publishCount > 0) {
      throw new AppError(409, 'SCRIPT_HAS_PUBLISHES', '该脚本仍有关联发布记录，无法删除', {
        script_id: id,
        publish_count: publishCount,
      });
    }
    const detachedSchedules = (
      db.prepare('SELECT COUNT(*) AS c FROM schedules WHERE script_id = ?').get(id) as {
        c: number;
      }
    ).c;
    db.prepare('DELETE FROM scripts WHERE id = ?').run(id);
    return { data: { id, deleted: true, detached_schedules: detachedSchedules } };
  });
}
