import { FastifyInstance } from 'fastify';
import { AppContext } from '../context.js';
import { parseWithSchema, dashboardQuerySchema } from '../lib/validation.js';
import { buildDashboard } from '../services/dashboard.js';

export function registerDashboardRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.get('/api/dashboard', (request) => {
    const q = parseWithSchema(dashboardQuerySchema, request.query ?? {});
    return { data: buildDashboard(ctx.db, q) };
  });
}
