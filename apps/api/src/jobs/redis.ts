import type { RedisOptions } from 'ioredis';
import type { WorkerOptions } from 'bullmq';

// The Redis connection BullMQ uses, from REDIS_URL:
//   redis://redis:6379                         the compose service (self-hosted)
//   rediss://default:<password>@<host>:6379    Upstash and other hosted Redis:
//                                              TLS, verified against the host name
// maxRetriesPerRequest must be null for BullMQ's blocking connections, and
// the ready check is left on (it is one INFO per connect).
export function redisOptions(url: string): RedisOptions {
  const parsed = new URL(url);
  const options: RedisOptions = { maxRetriesPerRequest: null };
  if (parsed.protocol === 'rediss:') options.tls = { servername: parsed.hostname };
  return options;
}

// Idle workers poll Redis. Hosted Redis bills per command (Upstash's free
// tier: 500K a month), so the workers wait longer between empty polls and
// check for stalled jobs every five minutes instead of every 30 seconds.
// A scheduled job still starts on time: a worker wakes when one is due.
// Six queues idle at this rate send roughly 300K commands a month.
export const WORKER_TUNING: Pick<WorkerOptions, 'drainDelay' | 'stalledInterval'> = {
  drainDelay: 60, // seconds
  stalledInterval: 5 * 60_000, // ms
};
