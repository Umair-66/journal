import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { RoleName } from '@jbi/shared';
import type { ApiRequest } from '../common/request';
import type { AuthContext, PlatformAuthContext } from './auth-context';

export const IS_PUBLIC = 'jbi:public';
export const ALLOW_WITHOUT_MFA = 'jbi:allow-without-mfa';
export const REQUIRED_ROLES = 'jbi:roles';
export const REQUIRE_VERIFIED_EMAIL = 'jbi:verified-email';

// No session required.
export const Public = () => SetMetadata(IS_PUBLIC, true);

// Reachable by a user who holds an MFA-required role but has not yet verified
// a TOTP code in this session — the MFA setup and verify routes themselves.
export const AllowWithoutMfa = () => SetMetadata(ALLOW_WITHOUT_MFA, true);

// The user must hold at least one of these roles.
export const Roles = (...roles: RoleName[]) => SetMetadata(REQUIRED_ROLES, roles);

export const RequireVerifiedEmail = () => SetMetadata(REQUIRE_VERIFIED_EMAIL, true);

export const Auth = createParamDecorator((_: unknown, ctx: ExecutionContext): AuthContext => {
  const auth = ctx.switchToHttp().getRequest<ApiRequest>().auth;
  if (!auth) throw new Error('@Auth() used on a route with no authenticated user');
  if (auth.journalId === null) throw new Error('@Auth() used on a route with no journal; use @PlatformAuth()');
  return auth as AuthContext;
});

// On @PlatformRoute routes: the signed-in user, with or without a journal.
export const PlatformAuth = createParamDecorator((_: unknown, ctx: ExecutionContext): PlatformAuthContext => {
  const auth = ctx.switchToHttp().getRequest<ApiRequest>().auth;
  if (!auth) throw new Error('@PlatformAuth() used on a route with no authenticated user');
  return auth;
});
