import { Global, Module } from '@nestjs/common';
import type { ApiEnv } from '@jbi/shared';
import { API_ENV } from '../config';
import { BillingService } from './billing.service';
import { DNS_RESOLVER, PlatformService, systemResolver } from './platform.service';
import { JournalOwnerController, PlatformController, PlatformPublicController } from './platform.controller';
import { ProvisionService } from './provision.service';
import { HttpStripeClient, STRIPE_CLIENT } from './stripe';

// Phase 9: the platform above the journals — provisioning, billing,
// domains, the platform portal and the journal owner's self-service. The
// Stripe client and the DNS resolver are providers so tests replace them.
@Global()
@Module({
  controllers: [PlatformController, PlatformPublicController, JournalOwnerController],
  providers: [
    BillingService,
    PlatformService,
    ProvisionService,
    { provide: STRIPE_CLIENT, inject: [API_ENV], useFactory: (env: ApiEnv) => new HttpStripeClient(env) },
    { provide: DNS_RESOLVER, useValue: systemResolver },
  ],
  exports: [BillingService, PlatformService, ProvisionService],
})
export class BillingModule {}
