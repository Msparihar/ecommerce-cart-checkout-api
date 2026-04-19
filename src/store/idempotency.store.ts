interface IdempotencyEntry {
  response: unknown;
  storedBodyHash: string;
  expiresAt: number; // epoch ms
}

export class IdempotencyStore {
  private readonly store = new Map<string, IdempotencyEntry>();

  private compositeKey(userId: string, idempotencyKey: string): string {
    return `${userId}:${idempotencyKey}`;
  }

  get(
    userId: string,
    idempotencyKey: string,
  ): { response: unknown; storedBodyHash: string; expiresAt: number } | undefined {
    const key = this.compositeKey(userId, idempotencyKey);
    const entry = this.store.get(key);

    if (!entry) return undefined;

    // Lazy expiry purge
    if (Date.now() > entry.expiresAt) {
      this.store.delete(key);
      return undefined;
    }

    return entry;
  }

  set(
    userId: string,
    idempotencyKey: string,
    response: unknown,
    bodyHash: string,
    ttlMs: number,
  ): void {
    const key = this.compositeKey(userId, idempotencyKey);
    this.store.set(key, {
      response,
      storedBodyHash: bodyHash,
      expiresAt: Date.now() + ttlMs,
    });
  }

  __reset(): void {
    this.store.clear();
  }
}
