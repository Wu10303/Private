import fs from 'node:fs';
import path from 'node:path';
import Fastify, { FastifyInstance } from 'fastify';
import fastifyStatic from '@fastify/static';
import {
  DEFAULT_DATA_DIR,
  DEFAULT_FRONTEND_DIST_DIR,
} from './config.js';
import { AppContext } from './context.js';
import { closeDatabase, openDatabase } from './db/database.js';
import { AppError } from './lib/errors.js';
import { registerDashboardRoutes } from './routes/dashboard.js';
import { registerDataOpRoutes } from './routes/dataOps.js';
import { registerMetaRoutes } from './routes/meta.js';
import { registerPublishRoutes } from './routes/publishes.js';
import { registerScheduleRoutes } from './routes/schedules.js';
import { registerScriptRoutes } from './routes/scripts.js';
import { registerTaskRoutes } from './routes/tasks.js';
import { registerTopicRoutes } from './routes/topics.js';
import { runDailyAutoBackup } from './services/backup.js';

export interface BuildAppOptions {
  dataDir?: string;
  dbPath?: string;
  frontendDistDir?: string;
  autoBackupOnStart?: boolean;
  logger?: boolean;
}

const FRONTEND_MISSING_HTML = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>抖音创作工作台 - 后端服务说明</title>
  <style>
    body { margin: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif; background: #f6f7f9; color: #1f2328; }
    main { max-width: 640px; margin: 72px auto; padding: 32px 36px; background: #fff; border-radius: 12px; box-shadow: 0 4px 24px rgba(0,0,0,.06); line-height: 1.75; }
    h1 { font-size: 22px; margin: 0 0 16px; }
    code { background: #f0f2f5; padding: 2px 6px; border-radius: 4px; }
    a { color: #0b6bcb; }
    footer { margin-top: 24px; color: #6b7280; font-size: 13px; }
  </style>
</head>
<body>
  <main>
    <h1>抖音创作工作台后端已启动</h1>
    <p>后端 API 与数据库已就绪，但尚未找到前端构建产物（<code>frontend/dist/index.html</code>）。</p>
    <p>请在前端目录完成依赖安装并构建，使产物输出到 <code>frontend/dist</code>，然后重启后端服务，即可通过本地址访问页面。</p>
    <p>当前可以直接访问接口，例如 <a href="/api/health">/api/health</a>。</p>
    <footer>数据目录：<code>backend/data/</code>；服务监听：<code>127.0.0.1:8787</code></footer>
  </main>
</body>
</html>
`;

function acceptsLocalhostOrigin(origin: string): boolean {
  return /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin);
}

export async function buildApp(opts: BuildAppOptions = {}): Promise<FastifyInstance> {
  const dataDir = opts.dataDir ?? DEFAULT_DATA_DIR;
  const dbPath = opts.dbPath ?? path.join(dataDir, 'workbench.db');
  const frontendDistDir = opts.frontendDistDir ?? DEFAULT_FRONTEND_DIST_DIR;
  const indexHtmlPath = path.join(frontendDistDir, 'index.html');
  let frontendAvailable = false;
  try {
    frontendAvailable = fs.statSync(indexHtmlPath).isFile();
  } catch {
    frontendAvailable = false;
  }

  const app = Fastify({
    bodyLimit: 16 * 1024 * 1024,
    logger: opts.logger ?? false,
  });

  let db: AppContext['db'];
  try {
    db = openDatabase(dbPath);
  } catch (error) {
    await app.close();
    throw error;
  }

  const ctx: AppContext = {
    db,
    dataDir,
    dbPath,
    frontendDistDir,
    frontendAvailable,
  };

  app.addHook('onRequest', async (request, reply) => {
    const origin = request.headers.origin;
    if (origin && acceptsLocalhostOrigin(origin)) {
      reply.header('Access-Control-Allow-Origin', origin);
      reply.header('Vary', 'Origin');
      reply.header('Access-Control-Allow-Methods', 'GET,POST,PATCH,PUT,DELETE,OPTIONS');
      reply.header('Access-Control-Allow-Headers', 'Content-Type');
      if (request.method === 'OPTIONS') {
        return reply.code(204).send();
      }
    }
  });

  app.addHook('onClose', async () => {
    closeDatabase(db);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof AppError) {
      const payload: { code: string; message: string; details?: unknown } = {
        code: error.code,
        message: error.message,
      };
      if (error.details !== undefined) payload.details = error.details;
      return reply.code(error.statusCode).send({ error: payload });
    }

    const statusCode =
      typeof (error as { statusCode?: unknown }).statusCode === 'number'
        ? ((error as { statusCode: number }).statusCode)
        : 500;
    const code = String((error as { code?: unknown }).code ?? '');

    if (statusCode === 413 || code === 'FST_ERR_CTP_BODY_TOO_LARGE') {
      return reply.code(413).send({
        error: {
          code: 'PAYLOAD_TOO_LARGE',
          message: '请求体过大，最大支持 16MB',
        },
      });
    }
    if (statusCode === 415 || code === 'FST_ERR_CTP_INVALID_MEDIA_TYPE') {
      return reply.code(415).send({
        error: {
          code: 'UNSUPPORTED_MEDIA_TYPE',
          message: '不支持的内容类型，请使用 application/json',
        },
      });
    }
    if (statusCode === 400) {
      return reply.code(400).send({
        error: {
          code: 'INVALID_JSON',
          message: '请求体不是合法的 JSON',
        },
      });
    }
    if (statusCode === 404) {
      return reply.code(404).send({
        error: {
          code: 'NOT_FOUND',
          message: '接口不存在',
        },
      });
    }

    request.log.error(error);
    return reply.code(500).send({
      error: {
        code: 'INTERNAL_ERROR',
        message: '服务器内部错误，请稍后重试',
      },
    });
  });

  if (frontendAvailable) {
    await app.register(fastifyStatic, {
      root: frontendDistDir,
      prefix: '/',
      wildcard: false,
    });
  }

  registerMetaRoutes(app, ctx);
  registerTopicRoutes(app, ctx);
  registerScriptRoutes(app, ctx);
  registerScheduleRoutes(app, ctx);
  registerTaskRoutes(app, ctx);
  registerPublishRoutes(app, ctx);
  registerDashboardRoutes(app, ctx);
  registerDataOpRoutes(app, ctx);

  app.setNotFoundHandler((request, reply) => {
    const urlPath = (request.url.split('?')[0] ?? '/') || '/';
    if (urlPath === '/api' || urlPath.startsWith('/api/')) {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: '接口不存在' },
      });
    }
    if (request.method !== 'GET' && request.method !== 'HEAD') {
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: '资源不存在' },
      });
    }
    if (frontendAvailable) {
      const accept = String(request.headers.accept ?? '');
      const lastSegment = urlPath.split('/').pop() ?? '';
      const hasExtension = path.posix.extname(lastSegment) !== '';
      if (!hasExtension || accept.includes('text/html')) {
        const html = fs.readFileSync(indexHtmlPath);
        return reply
          .code(200)
          .header('Content-Type', 'text/html; charset=utf-8')
          .header('Content-Length', String(html.length))
          .send(html);
      }
      return reply.code(404).send({
        error: { code: 'NOT_FOUND', message: '资源不存在' },
      });
    }
    const html = Buffer.from(FRONTEND_MISSING_HTML, 'utf8');
    return reply
      .code(200)
      .header('Content-Type', 'text/html; charset=utf-8')
      .header('Content-Length', String(html.length))
      .send(html);
  });

  if (opts.autoBackupOnStart) {
    try {
      const result = runDailyAutoBackup(db, dataDir);
      if (result) {
        app.log.info(`已创建每日自动备份：${result.file_name}`);
      }
    } catch (error) {
      app.log.error(error, '每日自动备份失败，服务继续启动');
    }
  }

  return app;
}
