import type { PlatformAuthContext } from '../auth/auth-context';
import type { TenantRequest } from '../tenancy/tenancy';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export type ApiRequest = TenantRequest & { auth?: PlatformAuthContext };

export function requestMeta(req: TenantRequest): RequestMeta {
  return {
    ip: req.ip ?? null,
    userAgent: req.get('user-agent')?.slice(0, 500) ?? null,
  };
}
