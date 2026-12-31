interface CounterEntry {
  count: number;
  resetAt: number;
}

// 进程内失败计数器：窗口内达到上限后暂时拒绝，成功后可清除。
export class FailureLimiter {
  private readonly entries = new Map<string, CounterEntry>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  private sweep(now: number) {
    if (this.entries.size < 1000) return;
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) this.entries.delete(key);
    }
  }

  retryAfterSeconds(key: string): number {
    const entry = this.entries.get(key);
    if (!entry) return 0;
    const now = Date.now();
    if (entry.resetAt <= now) {
      this.entries.delete(key);
      return 0;
    }
    return entry.count >= this.limit ? Math.ceil((entry.resetAt - now) / 1000) : 0;
  }

  // 同步预占一次尝试名额；返回大于 0 表示已满需要等待。
  reserve(key: string): number {
    const now = Date.now();
    this.sweep(now);
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
      return 0;
    }
    if (entry.count >= this.limit) {
      return Math.ceil((entry.resetAt - now) / 1000);
    }
    entry.count += 1;
    return 0;
  }

  refund(key: string): void {
    const now = Date.now();
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) return;
    entry.count -= 1;
    if (entry.count <= 0) this.entries.delete(key);
  }

  reset(key: string): void {
    this.entries.delete(key);
  }
}

// 进程内固定窗口计数器：每个窗口内最多放行 limit 次请求。
export class WindowLimiter {
  private readonly entries = new Map<string, CounterEntry>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
  ) {}

  private sweep(now: number) {
    if (this.entries.size < 1000) return;
    for (const [key, entry] of this.entries) {
      if (entry.resetAt <= now) this.entries.delete(key);
    }
  }

  retryAfterSeconds(key: string): number {
    const entry = this.entries.get(key);
    if (!entry) return 0;
    const now = Date.now();
    if (entry.resetAt <= now) {
      this.entries.delete(key);
      return 0;
    }
    return entry.count >= this.limit ? Math.ceil((entry.resetAt - now) / 1000) : 0;
  }

  consume(key: string): { allowed: boolean; retryAfterSeconds: number } {
    const now = Date.now();
    this.sweep(now);
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) {
      this.entries.set(key, { count: 1, resetAt: now + this.windowMs });
      return { allowed: true, retryAfterSeconds: 0 };
    }
    if (entry.count >= this.limit) {
      return { allowed: false, retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000) };
    }
    entry.count += 1;
    return { allowed: true, retryAfterSeconds: 0 };
  }

  refund(key: string): void {
    const now = Date.now();
    const entry = this.entries.get(key);
    if (!entry || entry.resetAt <= now) return;
    entry.count -= 1;
    if (entry.count <= 0) this.entries.delete(key);
  }
}
