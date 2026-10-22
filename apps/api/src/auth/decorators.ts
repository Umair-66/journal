import { createParamDecorator, type ExecutionContext, SetMetadata } from '@nestjs/common';
import type { RoleName } from '@agriome/shared';
import type { ApiRequest } from '../common/request';
import type { AuthContext } from './auth-context';

export const IS_PUBLIC = 'agriome:public';
export const ALLOW_WITHOUT_MFA = 'agriome:allow-without-mfa';
export const REQUIRED_ROLES = 'agriome:roles';
export const REQUIRE_VERIFIED_EMAIL = 'agriome:verified-email';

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
  return auth;
});
