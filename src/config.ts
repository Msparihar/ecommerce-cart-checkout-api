import { z } from 'zod';

const envSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'silent']).default('info'),
  ADMIN_TOKEN: z.string().min(16, 'ADMIN_TOKEN must be at least 16 characters'),
  NTH_ORDER: z.coerce.number().int().min(1).default(3),
  COUPON_PERCENT: z.coerce.number().int().min(1).max(100).default(10),
  COUPON_TTL_DAYS: z.coerce.number().int().min(1).default(7),
  RATE_LIMIT_GLOBAL_MAX: z.coerce.number().int().min(1).default(100),
  RATE_LIMIT_CHECKOUT_MAX: z.coerce.number().int().min(1).default(20),
  RATE_LIMIT_WINDOW: z.string().default('1 minute'),
  IDEMPOTENCY_TTL_HOURS: z.coerce.number().int().min(1).default(24),
});

export type Config = z.infer<typeof envSchema>;

function loadConfig(): Config {
  const result = envSchema.safeParse(process.env);
  if (!result.success) {
    const formatted = result.error.flatten();
     
    console.error('Invalid environment configuration:', JSON.stringify(formatted, null, 2));
    process.exit(1);
  }
  return result.data;
}

export const config = loadConfig();
