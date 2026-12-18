import { FastifyInstance } from 'fastify';
import { DEFAULTS } from '../constants.js';
import { AppContext } from '../context.js';
import { TaskRow, mapTask } from '../db/mappers.js';
import { escapeLike, getTaskOrThrow } from '../db/queries.js';
import { notFoundError, validationError } from '../lib/errors.js';
import { requireBody, sendData } from '../lib/http.js';
import { newId } from '../lib/ids.js';
import { nowIso, todayLocalDate } from '../lib/time.js';
import {
  assertDateRange,
  normalizeOptionalText,
  parseWithSchema,
  taskCreateSchema,
  taskPatchSchema,
  tasksQuerySchema,
} from '../lib/validation.js';

function assertRelatedPair(type: string | null, id: string | null): void {
  if ((type === null) !== (id === null)) {
    throw validationError([
      {
        path: id === null ? 'related_id' : 'related_type',
        message: 'related_type 与 related_id 需同时提供或同时为空',
      },
    ]);
  }
}

export function registerTaskRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/api/tasks', (request) => {
    const q = parseWithSchema(tasksQuerySchema, request.query ?? {});
    assertDateRange(q.from, q.to);
    const today = todayLocalDate();
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.search) {
      const like = `%${escapeLike(q.search)}%`;
      where.push(
        "(title LIKE ? ESCAPE '\\' OR COALESCE(notes, '') LIKE ? ESCAPE '\\')",
      );
      params.push(like, like);
    }
    if (q.status === '逾期') {
      where.push("status = '待办' AND due_date IS NOT NULL AND due_date < ?");
      params.push(today);
    } else if (q.status) {
      where.push('status = ?');
      params.push(q.status);
    }
    if (q.priority) {
      where.push('priority = ?');
      params.push(q.priority);
    }
    if (q.related_type) {
      where.push("related_type = ?");
      params.push(q.related_type);
    }
    if (q.related_id) {
      where.push('related_id = ?');
      params.push(q.related_id);
    }
    if (q.from) {
      where.push('due_date IS NOT NULL AND due_date >= ?');
      params.push(q.from);
    }
    if (q.to) {
      where.push('due_date IS NOT NULL AND due_date <= ?');
      params.push(q.to);
    }
    const sql = `
      SELECT * FROM tasks
      ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY CASE WHEN status = '待办' THEN 0 ELSE 1 END ASC,
               CASE WHEN due_date IS NULL THEN 1 ELSE 0 END ASC,
               due_date ASC,
               CASE priority WHEN '高' THEN 0 WHEN '中' THEN 1 WHEN '低' THEN 2 ELSE 3 END ASC,
               created_at ASC, id ASC
    `;
    const rows = db.prepare(sql).all(...params) as TaskRow[];
    const items = rows.map((row) => mapTask(row, today));
    return { data: { items, total: items.length } };
  });

  app.post('/api/tasks', (request, reply) => {
    const body = parseWithSchema(taskCreateSchema, requireBody(request));
    const relatedType = body.related_type ?? null;
    const relatedId = body.related_id ?? null;
    assertRelatedPair(relatedType, relatedId);
    const status = body.status ?? DEFAULTS.taskStatus;
    const now = nowIso();
    const id = newId('tsk');
    db.prepare(
      `INSERT INTO tasks (id, title, due_date, priority, status, related_type, related_id, notes, completed_at, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      body.title,
      body.due_date ?? null,
      body.priority ?? DEFAULTS.priority,
      status,
      relatedType,
      relatedId,
      normalizeOptionalText(body.notes),
      status === '已完成' ? now : null,
      now,
      now,
    );
    return sendData(reply, 201, getTaskOrThrow(db, id));
  });

  app.get<{ Params: { id: string } }>('/api/tasks/:id', (request) => {
    return { data: getTaskOrThrow(db, request.params.id) };
  });

  app.patch<{ Params: { id: string } }>('/api/tasks/:id', (request) => {
    const { id } = request.params;
    const row = db.prepare('SELECT * FROM tasks WHERE id = ?').get(id) as TaskRow | undefined;
    if (!row) throw notFoundError('TASK_NOT_FOUND', '待办不存在', { id });
    const body = parseWithSchema(taskPatchSchema, requireBody(request));

    const relatedType =
      body.related_type !== undefined ? body.related_type : row.related_type;
    const relatedId = body.related_id !== undefined ? body.related_id : row.related_id;
    assertRelatedPair(relatedType, relatedId);

    const status = body.status ?? row.status;
    const now = nowIso();
    let completedAt: string | null;
    if (status === '已完成') {
      completedAt = row.status === '已完成' ? row.completed_at : now;
    } else {
      completedAt = null;
    }

    db.prepare(
      `UPDATE tasks
       SET title = ?, due_date = ?, priority = ?, status = ?, related_type = ?, related_id = ?,
           notes = ?, completed_at = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      body.title ?? row.title,
      body.due_date !== undefined ? body.due_date : row.due_date,
      body.priority ?? row.priority,
      status,
      relatedType,
      relatedId,
      body.notes !== undefined ? normalizeOptionalText(body.notes) : row.notes,
      completedAt,
      now,
      id,
    );
    return { data: getTaskOrThrow(db, id) };
  });

  app.delete<{ Params: { id: string } }>('/api/tasks/:id', (request) => {
    const { id } = request.params;
    const row = db.prepare('SELECT id FROM tasks WHERE id = ?').get(id) as
      | { id: string }
      | undefined;
    if (!row) throw notFoundError('TASK_NOT_FOUND', '待办不存在', { id });
    db.prepare('DELETE FROM tasks WHERE id = ?').run(id);
    return { data: { id, deleted: true } };
  });
}
