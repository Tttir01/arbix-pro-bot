interface AttemptRecord {
  count: number;
  windowStartedAt: number;
  blockedUntil: number;
}

export class LoginAttemptLimiter {
  private readonly attempts = new Map<string, AttemptRecord>();
  private nextCleanupAt = 0;

  constructor(
    private readonly windowMs: number,
    private readonly maxAttempts: number,
    private readonly maxEntries: number,
    private readonly cleanupIntervalMs = 30_000,
  ) {
    if (![windowMs, maxAttempts, maxEntries, cleanupIntervalMs].every(Number.isSafeInteger) ||
        windowMs < 1 || maxAttempts < 1 || maxEntries < 1 || cleanupIntervalMs < 1) {
      throw new RangeError("Login limiter settings must be positive safe integers");
    }
  }

  isBlocked(key: string, now: number): boolean {
    this.pruneExpired(now);
    const record = this.attempts.get(key);
    if (record) return record.blockedUntil > now;
    return this.attempts.size >= this.maxEntries;
  }

  recordFailure(key: string, now: number): void {
    this.pruneExpired(now);
    let record = this.attempts.get(key);
    if (!record) {
      if (this.attempts.size >= this.maxEntries) return;
      record = { count: 0, windowStartedAt: now, blockedUntil: 0 };
    } else if (now - record.windowStartedAt >= this.windowMs) {
      record = { count: 0, windowStartedAt: now, blockedUntil: 0 };
    }
    record.count++;
    if (record.count >= this.maxAttempts) record.blockedUntil = now + this.windowMs;
    this.attempts.set(key, record);
  }

  clear(key: string): void {
    this.attempts.delete(key);
  }

  get size(): number {
    return this.attempts.size;
  }

  private pruneExpired(now: number): void {
    if (now < this.nextCleanupAt) return;
    for (const [key, record] of this.attempts) {
      const expiresAt = Math.max(record.windowStartedAt + this.windowMs, record.blockedUntil);
      if (expiresAt <= now) this.attempts.delete(key);
    }
    this.nextCleanupAt = now + this.cleanupIntervalMs;
  }
}
