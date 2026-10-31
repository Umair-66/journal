import { Global, Injectable, Module } from '@nestjs/common';
import { FALLBACK_REVIEW_MODEL, REVIEW_MODELS, type ReviewModel } from '@jbi/shared';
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

  async flag(key: string, fallback: boolean, q: Queryable = this.db): Promise<boolean> {
    return (await this.get<unknown>(key, fallback, q)) === true;
  }

  // The setting (single_anonymised since migration 015, R3), or double_blind
  // when it is missing or not a known model: an unreadable value never
  // weakens anonymity.
  async reviewModel(q: Queryable = this.db): Promise<ReviewModel> {
    const value = await this.get<unknown>('review_model', FALLBACK_REVIEW_MODEL, q);
    return (REVIEW_MODELS as readonly unknown[]).includes(value) ? (value as ReviewModel) : FALLBACK_REVIEW_MODEL;
  }
}

@Global()
@Module({ providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
