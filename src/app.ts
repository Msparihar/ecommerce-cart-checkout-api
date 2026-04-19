import Fastify, { type FastifyInstance, type FastifyReply } from 'fastify';
import helmet from '@fastify/helmet';
import rateLimit from '@fastify/rate-limit';
import { ulid } from 'ulid';
import { config } from './config.js';
import { loggerOptions } from './lib/logger.js';
import { requestIdHook } from './middleware/request-id.js';
import { registerErrorHandler } from './middleware/error-handler.js';

// Optional injected dependencies (stores/services) for test isolation
export interface AppDeps {
  // Populated by future agents — stores and services are injected here
  // so tests can pass fresh in-memory instances without sharing state.
  [key: string]: unknown;
}

/**
 * Creates and configures the Fastify application.
 * Does NOT call listen() — that is the responsibility of index.ts.
 *
 * @param deps - Optional dependency overrides (for testing)
 */
export async function createApp(deps?: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: loggerOptions,
    genReqId: () => ulid(),
    bodyLimit: 1024 * 1024,
  });

  // ─── Security headers ─────────────────────────────────────────────────────
  await app.register(helmet);

  // ─── Global rate limiting ─────────────────────────────────────────────────
  await app.register(rateLimit, {
    global: true,
    max: config.RATE_LIMIT_GLOBAL_MAX,
    timeWindow: config.RATE_LIMIT_WINDOW,
    errorResponseBuilder: (_request, context) => ({
      data: null,
      error: {
        code: 'RATE_LIMITED',
        message: `Rate limit exceeded. Try again in ${context.after}.`,
      },
    }),
  });

  // ─── Middleware hooks ─────────────────────────────────────────────────────
  app.addHook('onRequest', requestIdHook);

  // ─── Reply decorator: .ok(data) ───────────────────────────────────────────
  app.decorateReply('ok', function (this: FastifyReply, data: unknown) {
    return this.status(200).send({ data, error: null });
  });

  // ─── Error handler ────────────────────────────────────────────────────────
  registerErrorHandler(app);

  // ─── 404 handler ─────────────────────────────────────────────────────────
  app.setNotFoundHandler((_request, reply) => {
    reply.status(404).send({
      data: null,
      error: { code: 'INTERNAL', message: 'Route not found' },
    });
  });

  // Store deps on app instance so routes can access them if needed
  if (deps) {
    app.decorate('deps', deps);
  }

  return app;
}

// Extend Fastify type declarations for the .ok() decorator
declare module 'fastify' {
  interface FastifyReply {
    ok(data: unknown): FastifyReply;
  }
  interface FastifyInstance {
    deps?: AppDeps;
  }
}
