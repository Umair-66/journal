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
import { RemindersService } from './reminders.service';

const QUEUE = 'reminders';
const EVERY_MS = 60 * 60 * 1000;

// Runs the reminder sweep hourly through BullMQ. A job scheduler (not a
// setInterval) so that several api instances still run it once per hour.
// Disabled with JOBS_ENABLED=false (tests, and machines without Redis).
@Injectable()
export class ReminderScheduler implements OnApplicationBootstrap, OnApplicationShutdown {
  private readonly logger = new Logger(ReminderScheduler.name);
  private connection?: IORedis;
  private queue?: Queue;
  private worker?: Worker;

  constructor(
    @Inject(API_ENV) private readonly env: ApiEnv,
    private readonly reminders: RemindersService,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    if (!this.env.JOBS_ENABLED) return;
    this.connection = new IORedis(this.env.REDIS_URL, { maxRetriesPerRequest: null });
    this.queue = new Queue(QUEUE, { connection: this.connection });
    await this.queue.upsertJobScheduler('hourly-sweep', { every: EVERY_MS }, { name: 'sweep' });
    this.worker = new Worker(QUEUE, () => this.reminders.run(new Date()), { connection: this.connection });
    this.worker.on('failed', (_job, error) => this.logger.error(`reminder sweep failed: ${error.message}`));
    this.logger.log('reminder scheduler started (hourly)');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.worker?.close();
    await this.queue?.close();
    this.connection?.disconnect();
  }
}

@Module({
  providers: [RemindersService, ReminderScheduler],
  exports: [RemindersService],
})
export class JobsModule {}
