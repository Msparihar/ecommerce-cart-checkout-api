import type { FastifyRequest, FastifyReply, HookHandlerDoneFunction } from 'fastify';
import { newUlid } from '../lib/ids.js';

/**
 * onRequest hook: reads x-request-id header or generates a new ULID.
 * Sets it on reply header so clients can correlate requests.
 * Fastify exposes request.id natively; we sync our value into it.
 */
export function requestIdHook(
  request: FastifyRequest,
  reply: FastifyReply,
  done: HookHandlerDoneFunction,
): void {
  const incomingId = request.headers['x-request-id'];
  const requestId =
    typeof incomingId === 'string' && incomingId.trim().length > 0
      ? incomingId.trim()
      : newUlid();

  // Fastify's request.id is set via genReqId in app.ts; here we just ensure
  // an incoming x-request-id is echoed back on the response so clients can correlate.
  reply.header('x-request-id', requestId);
  done();
}
