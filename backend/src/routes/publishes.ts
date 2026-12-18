import { FastifyInstance } from 'fastify';
import { DEFAULTS } from '../constants.js';
import { AppContext } from '../context.js';
import {
  PublishJoinedRow,
  SnapshotRow,
  getLatestSnapshotForPublish,
  listSnapshotsForPublish,
  mapPublish,
  mapSnapshot,
} from '../db/mappers.js';
import {
  PUBLISH_SELECT,
  escapeLike,
  findPublishRow,
  findScriptRow,
  getPublishOrThrow,
} from '../db/queries.js';
import { AppError, notFoundError, validationError } from '../lib/errors.js';
import { requireBody, sendData } from '../lib/http.js';
import { newId } from '../lib/ids.js';
import { localDateOfTimestamp, nowIso } from '../lib/time.js';
import {
  assertDateRange,
  normalizeOptionalText,
  parseWithSchema,
  publishCreateSchema,
  publishPatchSchema,
  publishesQuerySchema,
  snapshotCreateSchema,
  snapshotPatchSchema,
} from '../lib/validation.js';

function assertPublishAt(status: string, publishAt: string | null): void {
  if (status === '已发布' && !publishAt) {
    throw new AppError(
      400,
      'PUBLISH_AT_REQUIRED',
      '发布状态为「已发布」时必须填写 publish_at',
    );
  }
}

export function registerPublishRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/api/publishes', (request) => {
    const q = parseWithSchema(publishesQuerySchema, request.query ?? {});
    assertDateRange(q.from, q.to);
    const where: string[] = [];
    const params: unknown[] = [];
    if (q.search) {
      const like = `%${escapeLike(q.search)}%`;
      where.push(
        `(p.title LIKE ? ESCAPE '\\' OR COALESCE(p.caption, '') LIKE ? ESCAPE '\\'
          OR COALESCE(p.cover_text, '') LIKE ? ESCAPE '\\' OR COALESCE(p.video_url, '') LIKE ? ESCAPE '\\'
          OR COALESCE(p.review_good, '') LIKE ? ESCAPE '\\' OR COALESCE(p.review_improve, '') LIKE ? ESCAPE '\\'
          OR COALESCE(p.review_reusable, '') LIKE ? ESCAPE '\\' OR p.hashtags_json LIKE ? ESCAPE '\\'
          OR s.title LIKE ? ESCAPE '\\' OR t.title LIKE ? ESCAPE '\\')`,
      );
      params.push(like, like, like, like, like, like, like, like, like, like);
    }
    if (q.status) {
      where.push('p.status = ?');
      params.push(q.status);
    }
    if (q.script_id) {
      where.push('p.script_id = ?');
      params.push(q.script_id);
    }
    if (q.content_type) {
      where.push('t.content_type = ?');
      params.push(q.content_type);
    }
    const sql = `${PUBLISH_SELECT} ${where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''}
      ORDER BY CASE WHEN p.publish_at IS NULL THEN 1 ELSE 0 END ASC,
               p.publish_at DESC, p.created_at DESC, p.id DESC`;
    let rows = db.prepare(sql).all(...params) as PublishJoinedRow[];
    if (q.from || q.to) {
      rows = rows.filter((row) => {
        if (!row.publish_at) return false;
        const date = localDateOfTimestamp(row.publish_at);
        if (!date) return false;
        if (q.from && date < q.from) return false;
        if (q.to && date > q.to) return false;
        return true;
      });
    }
    const items = rows.map((row) =>
      mapPublish(row, getLatestSnapshotForPublish(db, row.id)),
    );
    return { data: { items, total: items.length } };
  });

  app.post('/api/publishes', (request, reply) => {
    const body = parseWithSchema(publishCreateSchema, requireBody(request));
    if (!findScriptRow(db, body.script_id)) {
      throw validationError([{ path: 'script_id', message: '关联的脚本不存在' }]);
    }
    const status = body.status ?? DEFAULTS.publishStatus;
    const publishAt = body.publish_at ?? null;
    assertPublishAt(status, publishAt);

    const id = newId('pub');
    const now = nowIso();
    const run = db.transaction(() => {
      db.prepare(
        `INSERT INTO publish_records
         (id, script_id, title, status, publish_at, video_url, cover_text, caption, hashtags_json,
          review_good, review_improve, review_reusable, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      ).run(
        id,
        body.script_id,
        body.title,
        status,
        publishAt,
        normalizeOptionalText(body.video_url),
        normalizeOptionalText(body.cover_text),
        normalizeOptionalText(body.caption),
        JSON.stringify(body.hashtags ?? []),
        normalizeOptionalText(body.review_good),
        normalizeOptionalText(body.review_improve),
        normalizeOptionalText(body.review_reusable),
        now,
        now,
      );
      if (status === '已发布') {
        db.prepare("UPDATE scripts SET status = '已发布', updated_at = ? WHERE id = ?").run(
          now,
          body.script_id,
        );
      }
    });
    run();
    return sendData(reply, 201, getPublishOrThrow(db, id));
  });

  app.get<{ Params: { id: string } }>('/api/publishes/:id', (request) => {
    return { data: getPublishOrThrow(db, request.params.id, true) };
  });

  app.patch<{ Params: { id: string } }>('/api/publishes/:id', (request) => {
    const { id } = request.params;
    const row = findPublishRow(db, id);
    if (!row) throw notFoundError('PUBLISH_NOT_FOUND', '发布记录不存在', { id });
    const body = parseWithSchema(publishPatchSchema, requireBody(request));

    const scriptId = body.script_id ?? row.script_id;
    if (body.script_id !== undefined && !findScriptRow(db, body.script_id)) {
      throw validationError([{ path: 'script_id', message: '关联的脚本不存在' }]);
    }
    const status = body.status ?? row.status;
    const publishAt = body.publish_at !== undefined ? body.publish_at : row.publish_at;
    assertPublishAt(status, publishAt);

    const now = nowIso();
    const run = db.transaction(() => {
      db.prepare(
        `UPDATE publish_records
         SET script_id = ?, title = ?, status = ?, publish_at = ?, video_url = ?, cover_text = ?,
             caption = ?, hashtags_json = ?, review_good = ?, review_improve = ?, review_reusable = ?,
             updated_at = ?
         WHERE id = ?`,
      ).run(
        scriptId,
        body.title ?? row.title,
        status,
        publishAt,
        body.video_url !== undefined ? normalizeOptionalText(body.video_url) : row.video_url,
        body.cover_text !== undefined ? normalizeOptionalText(body.cover_text) : row.cover_text,
        body.caption !== undefined ? normalizeOptionalText(body.caption) : row.caption,
        body.hashtags !== undefined ? JSON.stringify(body.hashtags) : row.hashtags_json,
        body.review_good !== undefined
          ? normalizeOptionalText(body.review_good)
          : row.review_good,
        body.review_improve !== undefined
          ? normalizeOptionalText(body.review_improve)
          : row.review_improve,
        body.review_reusable !== undefined
          ? normalizeOptionalText(body.review_reusable)
          : row.review_reusable,
        now,
        id,
      );
      const becamePublished = row.status !== '已发布' && status === '已发布';
      const scriptChanged =
        body.script_id !== undefined && body.script_id !== row.script_id;
      if (status === '已发布' && (becamePublished || scriptChanged)) {
        db.prepare("UPDATE scripts SET status = '已发布', updated_at = ? WHERE id = ?").run(
          now,
          scriptId,
        );
      }
    });
    run();
    return { data: getPublishOrThrow(db, id) };
  });

  app.delete<{ Params: { id: string } }>('/api/publishes/:id', (request) => {
    const { id } = request.params;
    const row = findPublishRow(db, id);
    if (!row) throw notFoundError('PUBLISH_NOT_FOUND', '发布记录不存在', { id });
    const query = (request.query ?? {}) as Record<string, unknown>;
    const rawConfirm = query.confirm;
    const confirmed = rawConfirm === 'true' || rawConfirm === '1';
    const snapshotCount = (
      db.prepare('SELECT COUNT(*) AS c FROM metric_snapshots WHERE publish_id = ?').get(id) as {
        c: number;
      }
    ).c;
    if (!confirmed) {
      throw new AppError(
        409,
        'PUBLISH_DELETE_CONFIRM_REQUIRED',
        '删除发布记录将级联删除其全部指标快照，请二次确认（使用 ?confirm=true）',
        { publish_id: id, snapshot_count: snapshotCount },
      );
    }
    const run = db.transaction(() => {
      db.prepare('DELETE FROM metric_snapshots WHERE publish_id = ?').run(id);
      db.prepare('DELETE FROM publish_records WHERE id = ?').run(id);
    });
    run();
    return { data: { id, deleted: true, deleted_snapshots: snapshotCount } };
  });

  app.get<{ Params: { id: string } }>('/api/publishes/:id/snapshots', (request) => {
    const { id } = request.params;
    if (!findPublishRow(db, id)) {
      throw notFoundError('PUBLISH_NOT_FOUND', '发布记录不存在', { id });
    }
    const items = listSnapshotsForPublish(db, id);
    return { data: { items, total: items.length } };
  });

  app.post<{ Params: { id: string } }>('/api/publishes/:id/snapshots', (request, reply) => {
    const { id } = request.params;
    if (!findPublishRow(db, id)) {
      throw notFoundError('PUBLISH_NOT_FOUND', '发布记录不存在', { id });
    }
    const body = parseWithSchema(snapshotCreateSchema, requireBody(request));
    const existing = db
      .prepare('SELECT * FROM metric_snapshots WHERE publish_id = ? AND checkpoint = ?')
      .get(id, body.checkpoint) as SnapshotRow | undefined;
    const now = nowIso();
    const capturedAt = body.captured_at ?? now;
    const plays = body.plays ?? 0;
    const likes = body.likes ?? 0;
    const comments = body.comments ?? 0;
    const shares = body.shares ?? 0;
    const favorites = body.favorites ?? 0;
    const followersGained = body.followers_gained ?? 0;
    const completionRate = body.completion_rate ?? null;
    const notes = normalizeOptionalText(body.notes);

    if (existing) {
      if (body.overwrite !== true) {
        throw new AppError(
          409,
          'SNAPSHOT_CHECKPOINT_EXISTS',
          `该发布记录已存在「${body.checkpoint}」节点的快照，如需覆盖请传 overwrite: true`,
          {
            publish_id: id,
            checkpoint: body.checkpoint,
            existing_snapshot: mapSnapshot(existing),
          },
        );
      }
      db.prepare(
        `UPDATE metric_snapshots
         SET captured_at = ?, plays = ?, likes = ?, comments = ?, shares = ?, favorites = ?,
             followers_gained = ?, completion_rate = ?, notes = ?
         WHERE id = ?`,
      ).run(
        capturedAt,
        plays,
        likes,
        comments,
        shares,
        favorites,
        followersGained,
        completionRate,
        notes,
        existing.id,
      );
      const updated = db
        .prepare('SELECT * FROM metric_snapshots WHERE id = ?')
        .get(existing.id) as SnapshotRow;
      return sendData(reply, 200, mapSnapshot(updated));
    }

    const snapshotId = newId('snp');
    db.prepare(
      `INSERT INTO metric_snapshots
       (id, publish_id, checkpoint, captured_at, plays, likes, comments, shares, favorites,
        followers_gained, completion_rate, notes, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      snapshotId,
      id,
      body.checkpoint,
      capturedAt,
      plays,
      likes,
      comments,
      shares,
      favorites,
      followersGained,
      completionRate,
      notes,
      now,
    );
    const created = db
      .prepare('SELECT * FROM metric_snapshots WHERE id = ?')
      .get(snapshotId) as SnapshotRow;
    return sendData(reply, 201, mapSnapshot(created));
  });

  app.patch<{ Params: { publishId: string; snapshotId: string } }>(
    '/api/publishes/:publishId/snapshots/:snapshotId',
    (request) => {
      const { publishId, snapshotId } = request.params;
      if (!findPublishRow(db, publishId)) {
        throw notFoundError('PUBLISH_NOT_FOUND', '发布记录不存在', { id: publishId });
      }
      const row = db
        .prepare('SELECT * FROM metric_snapshots WHERE id = ? AND publish_id = ?')
        .get(snapshotId, publishId) as SnapshotRow | undefined;
      if (!row) {
        throw notFoundError('SNAPSHOT_NOT_FOUND', '指标快照不存在', {
          publish_id: publishId,
          id: snapshotId,
        });
      }
      const body = parseWithSchema(snapshotPatchSchema, requireBody(request));
      const checkpoint = body.checkpoint ?? row.checkpoint;
      const conflict = db
        .prepare(
          'SELECT * FROM metric_snapshots WHERE publish_id = ? AND checkpoint = ? AND id <> ?',
        )
        .get(publishId, checkpoint, snapshotId) as SnapshotRow | undefined;
      if (conflict) {
        throw new AppError(
          409,
          'SNAPSHOT_CHECKPOINT_EXISTS',
          `该发布记录已存在「${checkpoint}」节点的快照，无法重复创建`,
          {
            publish_id: publishId,
            checkpoint,
            existing_snapshot: mapSnapshot(conflict),
          },
        );
      }
      db.prepare(
        `UPDATE metric_snapshots
         SET checkpoint = ?, captured_at = ?, plays = ?, likes = ?, comments = ?, shares = ?,
             favorites = ?, followers_gained = ?, completion_rate = ?, notes = ?
         WHERE id = ?`,
      ).run(
        checkpoint,
        body.captured_at !== undefined ? body.captured_at : row.captured_at,
        body.plays ?? row.plays,
        body.likes ?? row.likes,
        body.comments ?? row.comments,
        body.shares ?? row.shares,
        body.favorites ?? row.favorites,
        body.followers_gained ?? row.followers_gained,
        body.completion_rate !== undefined ? body.completion_rate : row.completion_rate,
        body.notes !== undefined ? normalizeOptionalText(body.notes) : row.notes,
        snapshotId,
      );
      const updated = db
        .prepare('SELECT * FROM metric_snapshots WHERE id = ?')
        .get(snapshotId) as SnapshotRow;
      return { data: mapSnapshot(updated) };
    },
  );

  app.delete<{ Params: { publishId: string; snapshotId: string } }>(
    '/api/publishes/:publishId/snapshots/:snapshotId',
    (request) => {
      const { publishId, snapshotId } = request.params;
      if (!findPublishRow(db, publishId)) {
        throw notFoundError('PUBLISH_NOT_FOUND', '发布记录不存在', { id: publishId });
      }
      const row = db
        .prepare('SELECT id FROM metric_snapshots WHERE id = ? AND publish_id = ?')
        .get(snapshotId, publishId) as { id: string } | undefined;
      if (!row) {
        throw notFoundError('SNAPSHOT_NOT_FOUND', '指标快照不存在', {
          publish_id: publishId,
          id: snapshotId,
        });
      }
      db.prepare('DELETE FROM metric_snapshots WHERE id = ?').run(snapshotId);
      return { data: { id: snapshotId, deleted: true } };
    },
  );
}
