import { Global, Inject, Injectable, Module } from '@nestjs/common';
import { FALLBACK_REVIEW_MODEL, REVIEW_MODELS, type ApiEnv, type ReviewModel } from '@jbi/shared';
import { API_ENV } from '../config';
import { Database, type Queryable } from '../db/database';

// journal_settings, per journal (Phase 9), read on demand. Few rows, rarely
// changed: no cache, so an admin edit takes effect on the next request.
@Injectable()
export class SettingsService {
  constructor(
    private readonly db: Database,
    @Inject(API_ENV) private readonly env: ApiEnv,
  ) {}

  async all(journalId: string, q: Queryable = this.db): Promise<Record<string, unknown>> {
    const { rows } = await q.query<{ key: string; value: unknown }>(
      'SELECT key, value FROM journal_settings WHERE journal_id = $1',
      [journalId],
    );
    return Object.fromEntries(rows.map((r) => [r.key, r.value]));
  }

  async get<T>(journalId: string, key: string, fallback: T, q: Queryable = this.db): Promise<T> {
    const row = await this.db.one<{ value: T }>(
      'SELECT value FROM journal_settings WHERE journal_id = $1 AND key = $2',
      [journalId, key],
      q,
    );
    return row ? row.value : fallback;
  }

  async number(journalId: string, key: string, fallback: number, q: Queryable = this.db): Promise<number> {
    return Number(await this.get<number>(journalId, key, fallback, q));
  }

  async flag(journalId: string, key: string, fallback: boolean, q: Queryable = this.db): Promise<boolean> {
    return (await this.get<unknown>(journalId, key, fallback, q)) === true;
  }

  // The setting (single_anonymised since migration 015, R3), or double_blind
  // when it is missing or not a known model: an unreadable value never
  // weakens anonymity.
  async reviewModel(journalId: string, q: Queryable = this.db): Promise<ReviewModel> {
    const value = await this.get<unknown>(journalId, 'review_model', FALLBACK_REVIEW_MODEL, q);
    return (REVIEW_MODELS as readonly unknown[]).includes(value) ? (value as ReviewModel) : FALLBACK_REVIEW_MODEL;
  }

  // The journal's Crossref prefix (setting doi_prefix), else DOI_PREFIX. One
  // platform Crossref account deposits for every journal's prefix, as a
  // sponsoring member does (D-322).
  async doiPrefix(journalId: string, q: Queryable = this.db): Promise<string> {
    const value = await this.get<unknown>(journalId, 'doi_prefix', null, q);
    return typeof value === 'string' && /^10\.[^/\s]+$/.test(value) ? value : this.env.DOI_PREFIX;
  }
}

@Global()
@Module({ providers: [SettingsService], exports: [SettingsService] })
export class SettingsModule {}
