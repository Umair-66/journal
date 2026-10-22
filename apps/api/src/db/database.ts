import { Global, Inject, Injectable, Module, type OnModuleDestroy } from '@nestjs/common';
import pg, { type QueryResultRow } from 'pg';
import type { ApiEnv } from '@agriome/shared';
import { API_ENV } from '../config';

// Anything that can run a query: the pool, or a client inside a transaction.
export interface Queryable {
  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<pg.QueryResult<R>>;
}

@Injectable()
export class Database implements Queryable, OnModuleDestroy {
  private readonly pool: pg.Pool;

  constructor(@Inject(API_ENV) env: ApiEnv) {
    this.pool = new pg.Pool({ connectionString: env.DATABASE_URL, max: 10 });
  }

  query<R extends QueryResultRow = QueryResultRow>(
    text: string,
    params?: unknown[],
  ): Promise<pg.QueryResult<R>> {
    return this.pool.query<R>(text, params);
  }

  async one<R extends QueryResultRow>(
    text: string,
    params?: unknown[],
    q: Queryable = this,
  ): Promise<R | undefined> {
    const { rows } = await q.query<R>(text, params);
    return rows[0];
  }

  async tx<T>(fn: (q: Queryable) => Promise<T>): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const result = await fn(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  }

  async onModuleDestroy(): Promise<void> {
    await this.pool.end();
  }
}

@Global()
@Module({ providers: [Database], exports: [Database] })
export class DatabaseModule {}
