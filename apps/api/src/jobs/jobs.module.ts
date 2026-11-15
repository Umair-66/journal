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
// Disabled with JOBS_ENABLED=false (tests, and machines without Redis).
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
    if (!this.env.JOBS_ENABLED) return;
    this.connection = new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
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
    const worker = new Worker(name, run, { connection: this.connection! });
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
