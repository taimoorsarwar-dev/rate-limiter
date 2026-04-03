import express from "express";
import Redis from "ioredis";
import { RateLimiter } from "./RateLimiter";

const app = express();
app.use(express.json());

const redis = new Redis({
  host: process.env.REDIS_HOST ?? "localhost",
  port: 6379,
});

// 10 requests per minute per user
const limiter = new RateLimiter(redis, 10, 60_000);

app.use(async (req, res, next) => {
  const userId = (req.headers["x-user-id"] as string) ?? req.ip ?? "anon";
  const allowed = await limiter.isAllowed(userId);

  if (!allowed) {
    res.status(429).json({ error: "Too Many Requests" });
    return;
  }

  next();
});

app.get("/api/hello", (_req, res) => {
  res.json({ message: "Hello!" });
});

app.post("/api/orders", (req, res) => {
  res.status(201).json({ message: "Order created", body: req.body });
});

app.listen(3000, () => {
  console.log("Server running on http://localhost:3000");
});
