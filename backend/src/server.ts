import { buildApp } from './app.js';
import { DEFAULT_HOST, DEFAULT_PORT } from './config.js';

async function main(): Promise<void> {
  const app = await buildApp({ autoBackupOnStart: true, logger: true });
  let closing = false;
  const shutdown = async (signal: string): Promise<void> => {
    if (closing) return;
    closing = true;
    app.log.info(`收到 ${signal}，正在关闭服务...`);
    try {
      await app.close();
      process.exit(0);
    } catch (error) {
      app.log.error(error);
      process.exit(1);
    }
  };
  process.on('SIGINT', () => {
    void shutdown('SIGINT');
  });
  process.on('SIGTERM', () => {
    void shutdown('SIGTERM');
  });

  try {
    await app.listen({ host: DEFAULT_HOST, port: DEFAULT_PORT });
    app.log.info(`抖音创作工作台后端已启动：http://${DEFAULT_HOST}:${DEFAULT_PORT}`);
  } catch (error) {
    app.log.error(error);
    await app.close();
    process.exit(1);
  }
}

void main();
