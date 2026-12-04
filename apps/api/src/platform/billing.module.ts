import { Global, Logger, Module } from '@nestjs/common';
import type { ApiEnv } from '@jbi/shared';
import { API_ENV } from '../config';
import { BillingService } from './billing.service';
import { DOMAIN_PROVIDER, domainProviderFor, FETCH, type DnsResolver, type Fetch } from './domain-provider';
import { DNS_RESOLVER, PlatformService, systemResolver } from './platform.service';
import { JournalOwnerController, PlatformController, PlatformPublicController } from './platform.controller';
import { ProvisionService } from './provision.service';
import { HttpStripeClient, STRIPE_CLIENT } from './stripe';

// Phase 9: the platform above the journals — provisioning, billing,
// domains, the platform portal and the journal owner's self-service. The
// Stripe client, the DNS resolver and the fetch the Vercel domain client
// uses are providers so tests replace them.
@Global()
@Module({
  controllers: [PlatformController, PlatformPublicController, JournalOwnerController],
  providers: [
    BillingService,
    PlatformService,
    ProvisionService,
    { provide: STRIPE_CLIENT, inject: [API_ENV], useFactory: (env: ApiEnv) => new HttpStripeClient(env) },
    { provide: DNS_RESOLVER, useValue: systemResolver },
    { provide: FETCH, useValue: (...args: Parameters<Fetch>) => fetch(...args) },
    {
      provide: DOMAIN_PROVIDER,
      inject: [API_ENV, DNS_RESOLVER, FETCH],
      useFactory: (env: ApiEnv, resolve: DnsResolver, fetchFn: Fetch) => {
        if (env.NODE_ENV === 'production' && env.DOMAIN_PROVIDER === 'vercel' && !env.VERCEL_TOKEN) {
          new Logger('Domains').warn('VERCEL_TOKEN is not set: journals’ own domains are recorded but not attached to the Vercel project');
        }
        return domainProviderFor(env, resolve, fetchFn);
      },
    },
  ],
  exports: [BillingService, PlatformService, ProvisionService],
})
export class BillingModule {}
