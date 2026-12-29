/**
 * In-memory fixed/sliding window rate limiter middleware.
 * In production multi-instance deployments, swap the store for Redis.
 */
function createRateLimiter({
  windowMs = 60 * 1000,
  max = 60,
  keyGenerator = (req) => req.ip || 'unknown',
  message = 'Too many requests, please try again later',
} = {}) {
  const hits = new Map();

  // Periodic cleanup of expired buckets to avoid memory growth
  const cleanupTimer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of hits.entries()) {
      if (entry.resetAt <= now) {
        hits.delete(key);
      }
    }
  }, Math.max(windowMs, 30000));
  if (cleanupTimer.unref) {
    cleanupTimer.unref();
  }

  return function rateLimitMiddleware(req, res, next) {
    if (process.env.NODE_ENV === 'test' && req.headers['x-enable-rate-limit'] !== 'true') {
      return next();
    }

    const now = Date.now();
    const key = keyGenerator(req);
    let entry = hits.get(key);

    if (!entry || entry.resetAt <= now) {
      entry = { count: 1, resetAt: now + windowMs };
      hits.set(key, entry);
    } else {
      entry.count += 1;
    }

    res.setHeader('X-RateLimit-Limit', String(max));
    res.setHeader('X-RateLimit-Remaining', String(Math.max(0, max - entry.count)));

    if (entry.count > max) {
      const retryAfterSec = Math.ceil((entry.resetAt - now) / 1000);
      res.setHeader('Retry-After', String(Math.max(1, retryAfterSec)));
      return res.status(429).json({ error: message });
    }

    return next();
  };
}

const authLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: 'Too many authentication attempts. Please try again in 15 minutes.',
});

const searchLimiter = createRateLimiter({
  windowMs: 60 * 1000,
  max: 60,
  message: 'Too many search requests. Please slow down.',
});

module.exports = { createRateLimiter, authLimiter, searchLimiter };
