import pino, { type LoggerOptions } from 'pino';
import { config } from '../config.js';

const redactPaths = [
  'req.headers.authorization',
  'req.headers["x-admin-token"]',
  'req.headers["idempotency-key"]',
  '*.password',
  '*.token',
];

const transport =
  config.NODE_ENV === 'development'
    ? {
        target: 'pino-pretty',
        options: {
          colorize: true,
          translateTime: 'SYS:standard',
          ignore: 'pid,hostname',
        },
      }
    : undefined;

export const loggerOptions: LoggerOptions = {
  level: config.LOG_LEVEL,
  redact: {
    paths: redactPaths,
    censor: '[REDACTED]',
  },
  ...(transport ? { transport } : {}),
};

export const logger = pino(loggerOptions);
