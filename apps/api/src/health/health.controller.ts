import { readdirSync } from 'node:fs';
import { resolve } from 'node:path';
import { Controller, Get, ServiceUnavailableException } from '@nestjs/common';
import type { HealthResponse } from '@jbi/shared';
import { Public } from '../auth/decorators';
import { Database } from '../db/database';
import { PlatformRoute } from '../tenancy/tenancy';

// Platform routes: in deployment they are asked on the api's own host
// (api.<platform domain>), a platform host that names no journal.
@Controller('health')
@PlatformRoute()
export class HealthController {
  constructor(private readonly db: Database) {}

  // The process is up.
  @Public()
  @Get()
  check(): HealthResponse {
    return { status: 'ok', service: 'api', time: new Date().toISOString() };
  }

  // The process can serve: the database answers and the newest migration
  // this build knows has been applied. deploy/deploy.sh waits for this
  // before keeping a release, and rolls back if it never comes.
  @Public()
  @Get('ready')
  async ready(): Promise<HealthResponse & { migration: number }> {
    let applied: number;
    try {
      const row = await this.db.one<{ version: number | null }>('SELECT max(version)::int AS version FROM schema_migrations');
      applied = row?.version ?? 0;
    } catch (error) {
      throw new ServiceUnavailableException(`database not ready: ${(error as Error).message}`);
    }
    const expected = newestMigration();
    if (expected !== null && applied < expected) {
      throw new ServiceUnavailableException(`migrations behind: ${applied} applied, this build has ${expected}`);
    }
    return { status: 'ok', service: 'api', time: new Date().toISOString(), migration: applied };
  }
}

// The highest NNN_*.sql in packages/db/migrations (src/ and dist/ sit at the
// same depth), or null where the files are not shipped.
function newestMigration(): number | null {
  try {
    const dir = resolve(__dirname, '../../../../packages/db/migrations');
    const versions = readdirSync(dir)
      .map((f) => /^(\d+)_.*\.sql$/.exec(f)?.[1])
      .filter((v): v is string => v !== undefined)
      .map(Number);
    return versions.length ? Math.max(...versions) : null;
  } catch {
    return null;
  }
}
