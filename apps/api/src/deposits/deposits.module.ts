import { Global, Module, type OnModuleInit } from '@nestjs/common';
import type { ApiEnv } from '@jbi/shared';
import { API_ENV } from '../config';
import { IssuesService } from '../publishing/issues.service';
import { CROSSREF_CLIENT, HttpCrossrefClient, NotConfiguredPreservationClient, PRESERVATION_CLIENT } from './clients';
import { AdminDepositsController, DepositsController } from './deposits.controller';
import { DepositsService } from './deposits.service';

// Crossref, DOAJ and preservation deposits. The clients are providers so
// tests replace them with the mocks (test/helpers.ts).
@Global()
@Module({
  controllers: [DepositsController, AdminDepositsController],
  providers: [
    DepositsService,
    { provide: CROSSREF_CLIENT, useFactory: (env: ApiEnv) => new HttpCrossrefClient(env), inject: [API_ENV] },
    { provide: PRESERVATION_CLIENT, useClass: NotConfiguredPreservationClient },
  ],
  exports: [DepositsService],
})
export class DepositsModule implements OnModuleInit {
  constructor(
    private readonly issues: IssuesService,
    private readonly deposits: DepositsService,
  ) {}

  // When an issue publishes, its articles gain volume, issue and pages:
  // Crossref gets a fresh deposit of each one already registered.
  onModuleInit(): void {
    this.issues.useHooks({ afterPublish: (journalId, articleId, q) => this.deposits.requeueCrossref(journalId, articleId, q) });
  }
}
