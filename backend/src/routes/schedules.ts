import { FastifyInstance } from 'fastify';
import { DEFAULTS } from '../constants.js';
import { AppContext } from '../context.js';
import { ScheduleJoinedRow, mapSchedule } from '../db/mappers.js';
import {
  SCHEDULE_SELECT,
  escapeLike,
  findScheduleRow,
  findScriptRow,
  getScheduleOrThrow,
} from '../db/queries.js';
import { notFoundError, validationError } from '../lib/errors.js';
import { requireBody, sendData } from '../lib/http.js';
import { newId } from '../lib/ids.js';
import { nowIso } from '../lib/time.js';
import {
  assertDateRange,
  normalizeOptionalText,
  parseWithSchema,
  scheduleCreateSchema,
  schedulePatchSchema,
  schedulesQuerySchema,
} from '../lib/validation.js';

function assertTimeOrder(start: string | null, end: string | null): void {
  if (start !== null && end !== null && end <= start) {
    throw validationError([{ path: 'end_time', message: '结束时间必须晚于开始时间' }]);
  }
}

export function registerScheduleRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/api/schedules', (request) => {
    const q = parseWithSchema(schedulesQuerySchema, request.query ?? {});
    assertDateRange(q.from, q.to);
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.search) {
      const like = `%${escapeLike(q.search)}%`;
      where.push(
        "(sc.title LIKE ? ESCAPE '\\' OR COALESCE(sc.location, '') LIKE ? ESCAPE '\\' OR COALESCE(sc.notes, '') LIKE ? ESCAPE '\\' OR COALESCE(s.title, '') LIKE ? ESCAPE '\\')",
      );
      params.push(like, like, like, like);
    }
    if (q.status) {
      where.push('sc.status = ?');
      params.push(q.status);
    }
    if (q.script_id) {
      where.push('sc.script_id = ?');
      params.push(q.script_id);
    }
    if (q.from) {
      where.push('sc.shoot_date >= ?');
      params.push(q.from);
    }
    if (q.to) {
      where.push('sc.shoot_date <= ?');
      params.push(q.to);
    }
    const sql = `${SCHEDULE_SELECT} ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY sc.shoot_date ASC,
               CASE WHEN sc.start_time IS NULL THEN 1 ELSE 0 END ASC,
               sc.start_time ASC, sc.created_at ASC, sc.id ASC`;
    const rows = db.prepare(sql).all(...params) as ScheduleJoinedRow[];
    const items = rows.map(mapSchedule);
    return { data: { items, total: items.length } };
  });

  app.post('/api/schedules', (request, reply) => {
    const body = parseWithSchema(scheduleCreateSchema, requireBody(request));
    const scriptId = body.script_id ?? null;
    if (scriptId !== null && !findScriptRow(db, scriptId)) {
      throw validationError([{ path: 'script_id', message: '关联的脚本不存在' }]);
    }
    const startTime = body.start_time ?? null;
    const endTime = body.end_time ?? null;
    assertTimeOrder(startTime, endTime);
    const id = newId('sch');
    const now = nowIso();
    db.prepare(
      `INSERT INTO schedules (id, script_id, title, shoot_date, start_time, end_time, location, status, notes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      id,
      scriptId,
      body.title,
      body.shoot_date,
      startTime,
      endTime,
      normalizeOptionalText(body.location),
      body.status ?? DEFAULTS.scheduleStatus,
      normalizeOptionalText(body.notes),
      now,
      now,
    );
    return sendData(reply, 201, getScheduleOrThrow(db, id));
  });

  app.get<{ Params: { id: string } }>('/api/schedules/:id', (request) => {
    return { data: getScheduleOrThrow(db, request.params.id) };
  });

  app.patch<{ Params: { id: string } }>('/api/schedules/:id', (request) => {
    const { id } = request.params;
    const row = findScheduleRow(db, id);
    if (!row) throw notFoundError('SCHEDULE_NOT_FOUND', '排期不存在', { id });
    const body = parseWithSchema(schedulePatchSchema, requireBody(request));

    const scriptId = body.script_id !== undefined ? body.script_id : row.script_id;
    if (scriptId !== null && !findScriptRow(db, scriptId)) {
      throw validationError([{ path: 'script_id', message: '关联的脚本不存在' }]);
    }
    const startTime = body.start_time !== undefined ? body.start_time : row.start_time;
    const endTime = body.end_time !== undefined ? body.end_time : row.end_time;
    assertTimeOrder(startTime, endTime);

    const now = nowIso();
    db.prepare(
      `UPDATE schedules
       SET script_id = ?, title = ?, shoot_date = ?, start_time = ?, end_time = ?, location = ?,
           status = ?, notes = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      scriptId,
      body.title ?? row.title,
      body.shoot_date ?? row.shoot_date,
      startTime,
      endTime,
      body.location !== undefined ? normalizeOptionalText(body.location) : row.location,
      body.status ?? row.status,
      body.notes !== undefined ? normalizeOptionalText(body.notes) : row.notes,
      now,
      id,
    );
    return { data: getScheduleOrThrow(db, id) };
  });

  app.delete<{ Params: { id: string } }>('/api/schedules/:id', (request) => {
    const { id } = request.params;
    const row = findScheduleRow(db, id);
    if (!row) throw notFoundError('SCHEDULE_NOT_FOUND', '排期不存在', { id });
    db.prepare('DELETE FROM schedules WHERE id = ?').run(id);
    return { data: { id, deleted: true } };
  });
}
