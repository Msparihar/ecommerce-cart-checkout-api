import { Mutex } from 'async-mutex';

/**
 * Singleton mutex protecting the order counter critical section.
 * All checkout requests acquire this before incrementing the counter.
 */
export const orderMutex = new Mutex();

/**
 * Factory for tests that need a fresh, uncontested mutex instance.
 */
export function createMutex(): Mutex {
  return new Mutex();
}
