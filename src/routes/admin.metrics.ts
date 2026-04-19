import type { FastifyInstance } from 'fastify';
import { adminAuthHook } from '../middleware/admin-auth.js';
import { type MetricsService } from '../services/metrics.service.js';

export interface AdminMetricsDeps {
  metricsService: MetricsService;
}

export function adminMetricsRoutes(deps: AdminMetricsDeps) {
  return async function plugin(app: FastifyInstance): Promise<void> {
    // Apply admin auth to every route in this plugin
    app.addHook('preHandler', adminAuthHook);

    // GET /api/v1/admin/metrics — aggregate metrics derived from event log
    app.get('/api/v1/admin/metrics', async (_request, reply) => {
      const metrics = deps.metricsService.getMetrics();
      return reply.ok(metrics);
    });
  };
}
