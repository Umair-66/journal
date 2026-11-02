import {
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Response } from 'express';
import { SESSION_COOKIE, type RoleName } from '@jbi/shared';
import { requestMeta, type ApiRequest } from '../common/request';
import { ALLOW_SUSPENDED, journalIsOpen, PLATFORM_ROUTE } from '../tenancy/tenancy';
import { hasRole, mfaRequired } from './auth-context';
import {
  ALLOW_WITHOUT_MFA,
  IS_PUBLIC,
  REQUIRE_VERIFIED_EMAIL,
  REQUIRED_ROLES,
} from './decorators';
import { SessionsService } from './sessions.service';

// Global guard. In order:
//   0. the journal (Phase 9): a journal route on a platform host that names
//      no journal is 404; on a suspended or cancelled journal it is 403
//      (journal_suspended) unless marked @AllowSuspended. @PlatformRoute
//      routes answer with or without a journal.
//   1. resolve the session cookie (401 if absent/invalid on a non-public
//      route); the roles loaded are the user's roles on this journal
//   2. MFA: a user holding any editorial/staff role must have verified TOTP in
//      this session before reaching anything but the MFA routes (403)
//   3. @RequireVerifiedEmail (403)
//   4. @Roles (403)
// Resource-level checks (own section, own submission, assigned review) are
// made in the services, which also answer 403.
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessions: SessionsService,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const req = ctx.switchToHttp().getRequest<ApiRequest>();
    const res = ctx.switchToHttp().getResponse<Response>();
    const flag = <T>(key: string) =>
      this.reflector.getAllAndOverride<T | undefined>(key, [ctx.getHandler(), ctx.getClass()]);

    const platformRoute = flag<boolean>(PLATFORM_ROUTE) === true;
    const journal = req.journal ?? null;
    if (!platformRoute) {
      if (!journal) throw new NotFoundException({ message: 'No journal at this address', code: 'unknown_journal' });
      if (!journalIsOpen(journal) && !flag<boolean>(ALLOW_SUSPENDED)) {
        throw new ForbiddenException({
          code: 'journal_suspended',
          message: journal.status === 'cancelled' ? 'This journal is closed' : 'This journal is suspended',
        });
      }
    }

    const token: unknown = req.cookies?.[SESSION_COOKIE];
    const auth =
      typeof token === 'string' && token.length > 0
        ? await this.sessions.resolve(token, requestMeta(req), journal?.id ?? null)
        : null;

    if (auth) {
      req.auth = auth;
      // Re-issue the cookie so the browser's expiry slides with the server's.
      this.sessions.setCookie(res, token as string);
    }

    if (flag<boolean>(IS_PUBLIC)) return true;
    if (!auth) throw new UnauthorizedException('Not signed in');

    if (mfaRequired(auth.roles) && !auth.session.mfa_verified_at && !flag<boolean>(ALLOW_WITHOUT_MFA)) {
      throw new ForbiddenException({
        code: auth.user.mfa_enabled_at ? 'mfa_verification_required' : 'mfa_enrolment_required',
        message: 'Two-factor authentication is required for your role',
      });
    }

    if (flag<boolean>(REQUIRE_VERIFIED_EMAIL) && !auth.user.email_verified_at) {
      throw new ForbiddenException({
        code: 'email_unverified',
        message: 'Verify your email address first',
      });
    }

    const roles = flag<RoleName[]>(REQUIRED_ROLES);
    if (roles && roles.length > 0 && !hasRole(auth, ...roles)) {
      throw new ForbiddenException('Your role does not allow this');
    }

    return true;
  }
}
