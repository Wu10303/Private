import { FastifyInstance } from 'fastify';
import { DEFAULTS } from '../constants.js';
import { AppContext } from '../context.js';
import { TopicRow, mapTopic } from '../db/mappers.js';
import {
  TOPIC_SELECT,
  escapeLike,
  findTopicRow,
  getScriptOrThrow,
  getTopicOrThrow,
} from '../db/queries.js';
import { AppError, notFoundError, validationError } from '../lib/errors.js';
import { requireBody, sendData } from '../lib/http.js';
import { newId } from '../lib/ids.js';
import { nowIso } from '../lib/time.js';
import {
  normalizeOptionalText,
  parseWithSchema,
  scriptFromTopicSchema,
  topicCreateSchema,
  topicPatchSchema,
  topicsQuerySchema,
} from '../lib/validation.js';

export function registerTopicRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/api/topics', (request) => {
    const q = parseWithSchema(topicsQuerySchema, request.query ?? {});
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.search) {
      const like = `%${escapeLike(q.search)}%`;
      where.push(
        "(t.title LIKE ? ESCAPE '\\' OR COALESCE(t.hook, '') LIKE ? ESCAPE '\\' OR COALESCE(t.notes, '') LIKE ? ESCAPE '\\' OR t.tags_json LIKE ? ESCAPE '\\')",
      );
      params.push(like, like, like, like);
    }
    if (q.status) {
      where.push('t.status = ?');
      params.push(q.status);
    }
    if (q.content_type) {
      where.push('t.content_type = ?');
      params.push(q.content_type);
    }
    if (q.priority) {
      where.push('t.priority = ?');
      params.push(q.priority);
    }
    const sql = `${TOPIC_SELECT} ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY t.updated_at DESC, t.id DESC`;
    const rows = db.prepare(sql).all(...params) as Array<TopicRow & { script_count: number }>;
    const items = rows.map(mapTopic);
    return { data: { items, total: items.length } };
  });

  app.post('/api/topics', (request, reply) => {
    const body = parseWithSchema(topicCreateSchema, requireBody(request));
    const id = newId('top');
    const now = nowIso();
    db.prepare(
      `INSERT INTO topics (id, title, content_type, status, priority, tags_json, hook, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      body.title,
      body.content_type,
      body.status ?? DEFAULTS.topicStatus,
      body.priority ?? DEFAULTS.priority,
      JSON.stringify(body.tags ?? []),
      normalizeOptionalText(body.hook),
      normalizeOptionalText(body.notes),
      now,
      now,
    );
    return sendData(reply, 201, getTopicOrThrow(db, id));
  });

  app.get<{ Params: { id: string } }>('/api/topics/:id', (request) => {
    return { data: getTopicOrThrow(db, request.params.id) };
  });

  app.patch<{ Params: { id: string } }>('/api/topics/:id', (request) => {
    const { id } = request.params;
    const row = findTopicRow(db, id);
    if (!row) throw notFoundError('TOPIC_NOT_FOUND', '选题不存在', { id });
    const body = parseWithSchema(topicPatchSchema, requireBody(request));
    const now = nowIso();
    db.prepare(
      `UPDATE topics
       SET title = ?, content_type = ?, status = ?, priority = ?, tags_json = ?, hook = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      body.title ?? row.title,
      body.content_type ?? row.content_type,
      body.status ?? row.status,
      body.priority ?? row.priority,
      body.tags !== undefined ? JSON.stringify(body.tags) : row.tags_json,
      body.hook !== undefined ? normalizeOptionalText(body.hook) : row.hook,
      body.notes !== undefined ? normalizeOptionalText(body.notes) : row.notes,
      now,
      id,
    );
    return { data: getTopicOrThrow(db, id) };
  });

  app.delete<{ Params: { id: string } }>('/api/topics/:id', (request) => {
    const { id } = request.params;
    const row = findTopicRow(db, id);
    if (!row) throw notFoundError('TOPIC_NOT_FOUND', '选题不存在', { id });
    const countRow = db
      .prepare('SELECT COUNT(*) AS c FROM scripts WHERE topic_id = ?')
      .get(id) as { c: number };
    if (countRow.c > 0) {
      throw new AppError(409, 'TOPIC_HAS_SCRIPTS', '该选题下仍有关联脚本，无法删除', {
        topic_id: id,
        script_count: countRow.c,
      });
    }
    db.prepare('DELETE FROM topics WHERE id = ?').run(id);
    return { data: { id, deleted: true } };
  });

  app.post<{ Params: { id: string } }>('/api/topics/:id/scripts', (request, reply) => {
    const { id } = request.params;
    const topic = findTopicRow(db, id);
    if (!topic) throw notFoundError('TOPIC_NOT_FOUND', '选题不存在', { id });
    const body = parseWithSchema(scriptFromTopicSchema, requireBody(request, true));
    const now = nowIso();
    const scriptId = newId('scr');
    const title = body.title ?? topic.title;
    if (!title || title.trim() === '') {
      throw validationError([{ path: 'title', message: '脚本标题不能为空' }]);
    }

    const run = db.transaction(() => {
      db.prepare(
        `INSERT INTO scripts (id, topic_id, title, status, duration_sec, cover_text, caption, hashtags_json, bgm, shot_list_json, notes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        scriptId,
        id,
        title,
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
        db.prepare("UPDATE topics SET status = '已立项', updated_at = ? WHERE id = ?").run(now, id);
      }
    });
    run();

    return sendData(reply, 201, getScriptOrThrow(db, scriptId));
  });
}
