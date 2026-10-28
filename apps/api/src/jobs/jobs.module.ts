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
import type { ApiEnv } from '@agriome/shared';
import { API_ENV } from '../config';
import { DepositsService } from '../deposits/deposits.service';
import { IssueCountdownService } from './issue-countdown.service';
import { RemindersService } from './reminders.service';

const HOUR = 60 * 60 * 1000;

// The scheduled jobs, run through BullMQ job schedulers (not setInterval) so
// that several api instances still run each once per period:
//   reminders        hourly  review invitation and report reminders
//   issue-countdown  daily   alerts for short issues at 6, 4 and 2 weeks
//   deposits         10 min  Crossref sends, submission-log polls, DOI
//                            resolution checks and preservation retries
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
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.env.JOBS_ENABLED) return;
    this.connection = new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
    await this.schedule('reminders', 'hourly-sweep', HOUR, () => this.reminders.run(new Date()));
    await this.schedule('issue-countdown', 'daily-check', 24 * HOUR, () => this.countdown.run(new Date()));
    await this.schedule('deposits', 'deposit-sweep', 10 * 60 * 1000, () => this.deposits.runDue(new Date()));
    this.logger.log('jobs started: reminders (hourly), issue countdown (daily), deposits (10 min)');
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
  providers: [RemindersService, IssueCountdownService, ReminderScheduler],
  exports: [RemindersService, IssueCountdownService],
})
export class JobsModule {}
