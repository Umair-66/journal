import { Global, Injectable, Module } from '@nestjs/common';
import { Database, type Queryable } from '../db/database';

// journal_settings, read on demand. Few rows, rarely changed: no cache, so an
// admin edit takes effect on the next request.
@Injectable()
export class SettingsService {
  constructor(private readonly db: Database) {}

  async all(q: Queryable = this.db): Promise<Record<string, unknown>> {
    const { rows } = await q.query<{ key: string; value: unknown }>('SELECT key, value FROM journal_settings');
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  async get<T>(key: string, fallback: T, q: Queryable = this.db): Promise<T> {
    const row = await this.db.one<{ value: T }>('SELECT value FROM journal_settings WHERE key = $1', [key], q);
    return row ? row.value : fallback;
  }

  async number(key: string, fallback: number, q: Queryable = this.db): Promise<number> {
    return Number(await this.get<number>(key, fallback, q));
  }
}

@Global()
@Module({ providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
