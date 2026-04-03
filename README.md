# Rate Limiter

Distributed rate limiter using a sliding window counter backed by Redis.

## Running locally

```bash
docker compose up -d   # start Redis
npm install
npm run dev            # start the server on :3000
```

## Testing

```bash
npm test
```

## Try it

```bash
# 10 req/min limit — first 10 pass, rest get 429
for i in $(seq 1 12); do curl -s -o /dev/null -w "Request $i: %{http_code}\n" http://localhost:3000/api/hello; done

# Use X-User-Id header to identify users
curl http://localhost:3000/api/hello -H "X-User-Id: user-42"
```

## Approach

### Algorithm: Sliding Window Counter

I went with sliding window counter over fixed window because fixed window has a known burst problem at the boundary — a user could send 2x the limit by timing requests across the window reset. Sliding window log would be more accurate but needs O(n) memory per user. The counter approximation is O(1) and accurate enough in practice.

The formula weights the previous window by how much of it is still "visible":

```
estimate = prev_count × (1 − elapsed/window) + curr_count
```

### Why Redis

State needs to be shared across instances — can't use in-process memory when there are multiple pods behind a load balancer. Redis is the natural fit: fast, supports TTL natively, and lets us run atomic Lua scripts.

### Atomicity

A naive GET → check → INCR has a race: two pods both read 99, both allow, both increment — 101 requests go through. The Lua script makes the check and increment a single atomic operation, so this can't happen.

### Failure handling

If Redis goes down the server will throw — I'd add a try/catch in the middleware and fail open (allow the request) since rate limiting is a soft protection, not a hard security boundary. Didn't add it here to keep things simple.

## Trade-offs

- **Sliding window is approximate** — ~0.5% average error at window boundaries. Acceptable for rate limiting.
- **Redis is a single point of failure** — in production you'd use Redis Sentinel or Cluster.
- **No burst allowance** — the limiter enforces a smooth rate. If you want to allow short bursts, you'd layer a token bucket on top.

## What I'd add with more time

- Proper error handling when Redis is unavailable
- Rate limit headers in the response (`X-RateLimit-Remaining`, `Retry-After`)
- Per-endpoint limits (right now it's global per user)
- Metrics/monitoring on how often limits are hit
