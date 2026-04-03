import Redis from "ioredis";

// Atomically check the sliding window and increment if allowed.
// Using Lua so the check + increment is a single Redis operation — no race conditions
// when multiple instances run behind a load balancer.
//
// Sliding window formula (integer arithmetic to avoid float issues):
//   estimate = prev * (window - elapsed) + curr * window
//   if estimate < limit * window → allow
const SCRIPT = `
local curr_key  = KEYS[1]
local prev_key  = KEYS[2]
local ttl       = tonumber(ARGV[1])
local limit     = tonumber(ARGV[2])
local elapsed   = tonumber(ARGV[3])
local window    = tonumber(ARGV[4])

local curr = tonumber(redis.call('GET', curr_key) or 0)
local prev = tonumber(redis.call('GET', prev_key) or 0)

if prev * (window - elapsed) + curr * window < limit * window then
  redis.call('INCR', curr_key)
  redis.call('PEXPIRE', curr_key, ttl)
  return 1
end

return 0
`;

export class RateLimiter {
  private redis: Redis;
  private limit: number;
  private windowMs: number;
  private sha: string | null = null;

  constructor(redis: Redis, limit: number, windowMs: number) {
    this.redis = redis;
    this.limit = limit;
    this.windowMs = windowMs;
  }

  async isAllowed(userId: string): Promise<boolean> {
    const now = Date.now();
    const window = Math.floor(now / this.windowMs);
    const elapsed = now % this.windowMs;

    const currKey = `rl:${userId}:${window}`;
    const prevKey = `rl:${userId}:${window - 1}`;
    const ttl = this.windowMs * 2;

    const sha = await this.loadScript();

    try {
      const result = await (this.redis as any).evalsha(
        sha, 2,
        currKey, prevKey,
        String(ttl), String(this.limit), String(elapsed), String(this.windowMs)
      );
      return result === 1;
    } catch (err: any) {
      if (err?.message?.includes("NOSCRIPT")) {
        this.sha = null;
        return this.isAllowed(userId);
      }
      throw err;
    }
  }

  private async loadScript(): Promise<string> {
    if (!this.sha) {
      this.sha = await (this.redis as any).script("LOAD", SCRIPT) as string;
    }
    return this.sha;
  }
}
