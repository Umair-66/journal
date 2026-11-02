import { Global, Injectable, Module, SetMetadata } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule, type ThrottlerRequest } from '@nestjs/throttler';
import type { ApiEnv } from '@jbi/shared';
import { API_ENV } from '../config';

// Rate limits per client address (DELIVERY_PLAN 5, hardening). Only routes
// that opt in with @RateLimit are limited: signing in, registering, password
// and email-verification requests, MFA codes (10 a minute), and file uploads
// (20 an hour). Ordinary reads are not limited — server-side rendering calls
// the api from the web server's own address for every visitor.
//
// The count is per client IP (req.ip, `trust proxy` 1: Caddy's
// X-Forwarded-For). In-memory: one api instance per server. Off only where
// RATE_LIMIT_ENABLED=false (tests), which production refuses (env.ts).

export const RATE_LIMITS = {
  auth: { ttl: 60_000, limit: 10 },
  upload: { ttl: 60 * 60_000, limit: 20 },
  // The public contact form (Phase 1R).
  contact: { ttl: 60 * 60_000, limit: 5 },
  // A new journal from /start (Phase 9).
  signup: { ttl: 60 * 60_000, limit: 5 },
} as const;
export type RateLimitName = keyof typeof RATE_LIMITS;

const RATE_LIMIT = 'jbi:rate-limit';
export const RateLimit = (name: RateLimitName) => SetMetadata(RATE_LIMIT, name);

@Injectable()
export class RateLimitGuard extends ThrottlerGuard {
  // Each named limit applies only to the routes that ask for it.
  protected override async handleRequest(props: ThrottlerRequest): Promise<boolean> {
    const wanted = this.reflector.getAllAndOverride<RateLimitName | undefined>(RATE_LIMIT, [props.context.getHandler(), props.context.getClass()]);
    if (wanted !== props.throttler.name) return true;
    return super.handleRequest(props);
  }

  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    return String(req.ip ?? 'unknown');
  }
}

@Global()
@Module({
  imports: [
    ThrottlerModule.forRootAsync({
      inject: [API_ENV],
      useFactory: (env: ApiEnv) => ({
        throttlers: Object.entries(RATE_LIMITS).map(([name, l]) => ({ name, ...l })),
        skipIf: () => !env.RATE_LIMIT_ENABLED,
        errorMessage: 'Too many requests from this address. Wait a little and try again.',
      }),
    }),
  ],
  providers: [{ provide: APP_GUARD, useClass: RateLimitGuard }],
})
export class RateLimitModule {}
