import type { FastifyInstance } from 'fastify';

/**
 * Health check endpoint — liveness probe.
 * No auth required, exempt from rate limiting.
 */
export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get(
    '/health',
    {
      config: { rateLimit: false },
    },
    async (_request, reply) => {
      return reply.status(200).send({
        status: 'ok',
        uptime: process.uptime(),
        timestamp: new Date().toISOString(),
      });
    },
  );
}
