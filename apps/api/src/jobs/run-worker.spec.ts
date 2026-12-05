import { describe, expect, it, vi } from 'vitest';
import { ReminderScheduler, runsJobs, ScheduledJobs } from './jobs.module';

// RUN_WORKER_IN_PROCESS: one process per deployment runs the BullMQ workers.
// (vi.mock is hoisted above the import.)
const queues: string[] = [];
vi.mock('ioredis', () => ({ default: class { disconnect() {} } }));
vi.mock('bullmq', () => ({
  Queue: class {
    constructor(name: string) {
      queues.push(name);
    }
    upsertJobScheduler = async () => undefined;
    close = async () => undefined;
  },
  Worker: class {
    on() {}
    close = async () => undefined;
  },
}));


const service = { runAll: async () => 0, runAllDue: async () => 0, nightlyAll: async () => 0, sweep: async () => 0, sweepDomains: async () => 0 };
const scheduler = (env: object) =>
  new ReminderScheduler(
    { REDIS_URL: 'redis://localhost:6379', QUEUE_DRIVER: 'bullmq', ...env } as never,
    new ScheduledJobs(service as never, service as never, service as never, service as never, service as never, service as never),
  );

describe('RUN_WORKER_IN_PROCESS', () => {
  it('runs the jobs only in a process told to, and never when jobs are off', () => {
    expect(runsJobs({ QUEUE_DRIVER: 'bullmq', JOBS_ENABLED: true, RUN_WORKER_IN_PROCESS: true })).toBe(true);
    expect(runsJobs({ QUEUE_DRIVER: 'bullmq', JOBS_ENABLED: true, RUN_WORKER_IN_PROCESS: false })).toBe(false);
    expect(runsJobs({ QUEUE_DRIVER: 'bullmq', JOBS_ENABLED: false, RUN_WORKER_IN_PROCESS: true })).toBe(false);
    // Serverless: no Redis, no workers; /internal/cron runs the jobs.
    expect(runsJobs({ QUEUE_DRIVER: 'none', JOBS_ENABLED: true, RUN_WORKER_IN_PROCESS: true })).toBe(false);
  });

  it('starts no queue in an api process without the flag', async () => {
    queues.length = 0;
    await scheduler({ JOBS_ENABLED: true, RUN_WORKER_IN_PROCESS: false }).onApplicationBootstrap();
    expect(queues).toEqual([]);
  });

  it('starts every scheduled queue in the process that has it (Render free: the api itself)', async () => {
    queues.length = 0;
    const s = scheduler({ JOBS_ENABLED: true, RUN_WORKER_IN_PROCESS: true });
    await s.onApplicationBootstrap();
    expect(queues).toEqual(['reminders', 'issue-countdown', 'deposits', 'compliance', 'billing', 'domains']);
    await s.onApplicationShutdown();
  });
});
