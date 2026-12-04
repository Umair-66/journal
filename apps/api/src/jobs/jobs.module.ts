import {
  Inject,
  Injectable,
  Logger,
  Module,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import { Queue, Worker } from 'bullmq';
import IORedis from 'ioredis';
import type { ApiEnv } from '@jbi/shared';
import { ComplianceModule } from '../compliance/compliance.module';
import { ComplianceService } from '../compliance/compliance.service';
import { API_ENV } from '../config';
import { DepositsService } from '../deposits/deposits.service';
import { BillingModule } from '../platform/billing.module';
import { BillingService } from '../platform/billing.service';
import { PlatformService } from '../platform/platform.service';
import { IssueCountdownService } from './issue-countdown.service';
import { RemindersService } from './reminders.service';
import { redisOptions, WORKER_TUNING } from './redis';

const HOUR = 60 * 60 * 1000;

// The scheduled jobs, run through BullMQ job schedulers (not setInterval) so
// that several api instances still run each once per period:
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
// They run only in a process started with RUN_WORKER_IN_PROCESS=true: the
// worker container in the self-hosted layout, or the api itself on a host
// that allows one service (Render's free tier). JOBS_ENABLED=false turns
// them off everywhere (tests, and machines without Redis).
export function runsJobs(env: Pick<ApiEnv, 'JOBS_ENABLED' | 'RUN_WORKER_IN_PROCESS'>): boolean {
  return env.JOBS_ENABLED && env.RUN_WORKER_IN_PROCESS;
}

@Injectable()
export class ReminderScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReminderScheduler.name);
  private connection?: IORedis;
  private readonly queues: Queue[] = [];
  private readonly workers: Worker[] = [];

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly reminders: RemindersService,
    private readonly countdown: IssueCountdownService,
    private readonly deposits: DepositsService,
    private readonly compliance: ComplianceService,
    private readonly billing: BillingService,
    private readonly platform: PlatformService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!runsJobs(this.env)) {
      if (this.env.JOBS_ENABLED) this.logger.log('jobs are not run in this process (RUN_WORKER_IN_PROCESS=false)');
      return;
    }
    this.connection = new IORedis(this.env.REDIS_URL, redisOptions(this.env.REDIS_URL));
    await this.schedule('reminders', 'hourly-sweep', HOUR, () => this.reminders.runAll(new Date()));
    await this.schedule('issue-countdown', 'daily-check', 24 * HOUR, () => this.countdown.runAll(new Date()));
    await this.schedule('deposits', 'deposit-sweep', 10 * 60 * 1000, () => this.deposits.runAllDue(new Date()));
    await this.schedule('compliance', 'nightly-recheck', 24 * HOUR, () => this.compliance.nightlyAll(new Date()));
    await this.schedule('billing', 'hourly-billing', HOUR, () => this.billing.sweep(new Date()));
    await this.schedule('domains', 'domain-sweep', 10 * 60 * 1000, () => this.platform.sweepDomains(new Date()));
    this.logger.log('jobs started: reminders (hourly), issue countdown (daily), deposits (10 min), compliance (nightly), billing (hourly), domains (10 min)');
  }

  private async schedule(name: string, id: string, every: number, run: () => Promise<unknown>) {
    const queue = new Queue(name, { connection: this.connection! });
    await queue.upsertJobScheduler(id, { every }, { name: id });
    const worker = new Worker(name, run, { connection: this.connection!, ...WORKER_TUNING });
    worker.on('failed', (_job, error) => this.logger.error(`${name} failed: ${error.message}`));
    this.queues.push(queue);
    this.workers.push(worker);
  }

  async onApplicationShutdown(): Promise<void> {
    for (const w of this.workers) await w.close();
    for (const q of this.queues) await q.close();
    this.connection?.disconnect();
  }
}

@Module({
  imports: [ComplianceModule, BillingModule],
  providers: [RemindersService, IssueCountdownService, ReminderScheduler],
  exports: [RemindersService, IssueCountdownService],
})
export class JobsModule {}
