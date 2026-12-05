import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Controller,
  Get,
  Headers,
  Inject,
  Injectable,
  Logger,
  Module,
  NotFoundException,
  UnauthorizedException,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import type { ApiEnv } from '@jbi/shared';
import { Public } from '../auth/decorators';
import { ComplianceModule } from '../compliance/compliance.module';
import { ComplianceService } from '../compliance/compliance.service';
import { API_ENV } from '../config';
import { DepositsService } from '../deposits/deposits.service';
import { BillingModule } from '../platform/billing.module';
import { BillingService } from '../platform/billing.service';
import { PlatformService } from '../platform/platform.service';
import { PlatformRoute } from '../tenancy/tenancy';
import { IssueCountdownService } from './issue-countdown.service';
import { RemindersService } from './reminders.service';
import { redisOptions, WORKER_TUNING } from './redis';

const HOUR = 60 * 60 * 1000;

// The scheduled jobs:
//   reminders        hourly  review invitation and report reminders
//   issue-countdown  daily   alerts for short issues at 6, 4 and 2 weeks
//   deposits         10 min  Crossref sends, submission-log polls, DOI
//                            resolution checks and preservation retries
//   compliance       nightly every published article re-checked against the
//                            full publish gate; alerts on drift
//   billing          hourly  trials ended and failed payments past their
//                            grace period suspend the journal (Phase 9)
//   domains          10 min  journals' own domains not yet verified are
//                            checked again with the domain provider
// Each job runs for every open journal (trial or active) in turn, and takes
// the journal's id as a parameter (Phase 9).
//
// QUEUE_DRIVER=bullmq: BullMQ job schedulers on Redis (not setInterval), so
// several api instances still run each once per period. They run only in a
// process started with RUN_WORKER_IN_PROCESS=true (the worker container, or
// the api itself where one service is allowed). JOBS_ENABLED=false turns
// them off everywhere (tests, and machines without Redis).
// QUEUE_DRIVER=none (serverless): no Redis; GET /internal/cron runs every
// job once, in turn, when called with CRON_SECRET (Vercel Cron, daily).
export function runsJobs(env: Pick<ApiEnv, 'JOBS_ENABLED' | 'RUN_WORKER_IN_PROCESS' | 'QUEUE_DRIVER'>): boolean {
  return env.QUEUE_DRIVER === 'bullmq' && env.JOBS_ENABLED && env.RUN_WORKER_IN_PROCESS;
}

interface Job {
  name: string;
  id: string;
  every: number;
  run: (now: Date) => Promise<unknown>;
}

@Injectable()
export class ScheduledJobs {
  constructor(
    private readonly reminders: RemindersService,
    private readonly countdown: IssueCountdownService,
    private readonly deposits: DepositsService,
    private readonly compliance: ComplianceService,
    private readonly billing: BillingService,
    private readonly platform: PlatformService,
  ) {}

  readonly all: Job[] = [
    { name: 'reminders', id: 'hourly-sweep', every: HOUR, run: (now) => this.reminders.runAll(now) },
    { name: 'issue-countdown', id: 'daily-check', every: 24 * HOUR, run: (now) => this.countdown.runAll(now) },
    { name: 'deposits', id: 'deposit-sweep', every: 10 * 60 * 1000, run: (now) => this.deposits.runAllDue(now) },
    { name: 'compliance', id: 'nightly-recheck', every: 24 * HOUR, run: (now) => this.compliance.nightlyAll(now) },
    { name: 'billing', id: 'hourly-billing', every: HOUR, run: (now) => this.billing.sweep(now) },
    { name: 'domains', id: 'domain-sweep', every: 10 * 60 * 1000, run: (now) => this.platform.sweepDomains(now) },
  ];
}

@Injectable()
export class ReminderScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReminderScheduler.name);
  private connection?: IORedis;
  private readonly queues: Queue[] = [];
  private readonly workers: Worker[] = [];

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly jobs: ScheduledJobs,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!runsJobs(this.env)) {
      if (this.env.JOBS_ENABLED && this.env.QUEUE_DRIVER === 'bullmq') this.logger.log('jobs are not run in this process (RUN_WORKER_IN_PROCESS=false)');
      return;
    }
    const url = this.env.REDIS_URL!;
    this.connection = new IORedis(url, redisOptions(url));
    for (const job of this.jobs.all) await this.schedule(job);
    this.logger.log('jobs started: reminders (hourly), issue countdown (daily), deposits (10 min), compliance (nightly), billing (hourly), domains (10 min)');
  }

  private async schedule(job: Job) {
    const queue = new Queue(job.name, { connection: this.connection! });
    await queue.upsertJobScheduler(job.id, { every: job.every }, { name: job.id });
    const worker = new Worker(job.name, () => job.run(new Date()), { connection: this.connection!, ...WORKER_TUNING });
    worker.on('failed', (_job, error) => this.logger.error(`${job.name} failed: ${error.message}`));
    this.queues.push(queue);
    this.workers.push(worker);
  }

  async onApplicationShutdown(): Promise<void> {
    for (const w of this.workers) await w.close();
    for (const q of this.queues) await q.close();
    this.connection?.disconnect();
  }
}

const digest = (value: string) => createHash('sha256').update(value).digest();

// Vercel Cron (or any scheduler) runs the jobs here: GET /internal/cron with
// Authorization: Bearer <CRON_SECRET>. Each job runs once, in turn; one
// failing does not stop the others. 404 while CRON_SECRET is unset. Answered
// on any host (tenancy.ts), as a scheduler calls the deployment's own name.
@Controller('internal')
@PlatformRoute()
@Public()
export class CronController {
  private readonly logger = new Logger('Cron');

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly jobs: ScheduledJobs,
  ) {}

  @Get('cron')
  async run(@Headers('authorization') authorization?: string) {
    const secret = this.env.CRON_SECRET;
    if (!secret) throw new NotFoundException();
    const given = authorization?.startsWith('Bearer ') ? authorization.slice('Bearer '.length) : '';
    if (!timingSafeEqual(digest(given), digest(secret))) throw new UnauthorizedException();
    const now = new Date();
    const results: { job: string; ok: boolean; ms: number; error?: string }[] = [];
    for (const job of this.jobs.all) {
      const started = Date.now();
      try {
        await job.run(now);
        results.push({ job: job.name, ok: true, ms: Date.now() - started });
      } catch (error) {
        this.logger.error(`${job.name} failed: ${(error as Error).message}`);
        results.push({ job: job.name, ok: false, ms: Date.now() - started, error: (error as Error).message });
      }
    }
    return { ran_at: now.toISOString(), results };
  }
}

@Module({
  imports: [ComplianceModule, BillingModule],
  controllers: [CronController],
  providers: [RemindersService, IssueCountdownService, ScheduledJobs, ReminderScheduler],
  exports: [RemindersService, IssueCountdownService],
})
export class JobsModule {}
