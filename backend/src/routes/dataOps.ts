import { FastifyInstance } from 'fastify';
import { BACKUP_RETENTION } from '../config.js';
import { AppContext } from '../context.js';
import { AppError } from '../lib/errors.js';
import { requireBody, sendData } from '../lib/http.js';
import {
  createBackup,
  listBackupFiles,
  readBackupFile,
} from '../services/backup.js';
import { importData, writeExportFile } from '../services/exportImport.js';

export function registerDataOpRoutes(app: FastifyInstance, ctx: AppContext): void {
  const { db } = ctx;

  app.get('/api/backup', () => {
    const items = listBackupFiles(ctx.dataDir);
    return {
      data: {
        items,
        total: items.length,
        retention: BACKUP_RETENTION,
      },
    };
  });

  app.post('/api/backup', (_request, reply) => {
    try {
      const result = createBackup(db, ctx.dataDir);
      return sendData(reply, 201, result);
    } catch (error) {
      if (error instanceof AppError) throw error;
      const message = error instanceof Error ? error.message : String(error);
      throw new AppError(500, 'BACKUP_FAILED', `创建备份失败：${message}`);
    }
  });

  app.get<{ Params: { file_name: string } }>(
    '/api/backup/:file_name/download',
    (request, reply) => {
      const { info, content } = readBackupFile(ctx.dataDir, request.params.file_name);
      return reply
        .code(200)
        .header('Content-Type', 'application/octet-stream')
        .header('Content-Length', String(content.length))
        .header('Content-Disposition', `attachment; filename="${info.file_name}"`)
        .send(content);
    },
  );

  app.get('/api/export', (_request, reply) => {
    const { json, meta } = writeExportFile(db, ctx.dataDir);
    const buffer = Buffer.from(json, 'utf8');
    return reply
      .code(200)
      .header('Content-Type', 'application/json; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="${meta.file_name}"`)
      .header('Content-Length', String(buffer.length))
      .send(buffer);
  });

  app.post('/api/export', (_request, reply) => {
    const { meta } = writeExportFile(db, ctx.dataDir);
    return sendData(reply, 201, meta);
  });

  app.post('/api/import', (request, reply) => {
    const raw = requireBody(request);
    const result = importData(db, ctx.dataDir, raw);
    return sendData(reply, 200, result);
  });
}
