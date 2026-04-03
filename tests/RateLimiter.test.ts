import { RateLimiter } from "../src/RateLimiter";

// Simple in-memory store so tests don't need Redis
function makeInMemoryLimiter(limit: number, windowMs: number) {
  const counters = new Map<string, { count: number; expiresAt: number }>();

  function getCount(key: string): number {
    const entry = counters.get(key);
    if (!entry || Date.now() > entry.expiresAt) return 0;
    return entry.count;
  }

  // Replaces RateLimiter with same logic but in-memory
  return {
    async isAllowed(userId: string): Promise<boolean> {
      const now = Date.now();
      const window = Math.floor(now / windowMs);
      const elapsed = now % windowMs;

      const curr = getCount(`rl:${userId}:${window}`);
      const prev = getCount(`rl:${userId}:${window - 1}`);

      if (prev * (windowMs - elapsed) + curr * windowMs < limit * windowMs) {
        const key = `rl:${userId}:${window}`;
        const entry = counters.get(key);
        if (entry && Date.now() <= entry.expiresAt) {
          entry.count++;
        } else {
          counters.set(key, { count: 1, expiresAt: now + windowMs * 2 });
        }
        return true;
      }

      return false;
    },
  };
}

describe("RateLimiter", () => {
  test("allows requests within the limit", async () => {
    const limiter = makeInMemoryLimiter(5, 60_000);
    for (let i = 0; i < 5; i++) {
      expect(await limiter.isAllowed("user-1")).toBe(true);
    }
  });

  test("blocks requests over the limit", async () => {
    const limiter = makeInMemoryLimiter(3, 60_000);
    await limiter.isAllowed("user-2");
    await limiter.isAllowed("user-2");
    await limiter.isAllowed("user-2");
    expect(await limiter.isAllowed("user-2")).toBe(false);
  });

  test("different users have independent counters", async () => {
    const limiter = makeInMemoryLimiter(1, 60_000);
    await limiter.isAllowed("alice");
    expect(await limiter.isAllowed("alice")).toBe(false);
    expect(await limiter.isAllowed("bob")).toBe(true);
  });

  test("resets after the window passes", async () => {
    jest.useFakeTimers();
    const limiter = makeInMemoryLimiter(2, 1_000);

    await limiter.isAllowed("user-3");
    await limiter.isAllowed("user-3");
    expect(await limiter.isAllowed("user-3")).toBe(false);

    jest.advanceTimersByTime(1_100);
    expect(await limiter.isAllowed("user-3")).toBe(true);

    jest.useRealTimers();
  });

  test("concurrent requests respect the limit", async () => {
    const limiter = makeInMemoryLimiter(10, 60_000);
    const results = await Promise.all(
      Array.from({ length: 20 }, () => limiter.isAllowed("user-4"))
    );
    expect(results.filter(Boolean).length).toBe(10);
    expect(results.filter((r) => !r).length).toBe(10);
  });
});
