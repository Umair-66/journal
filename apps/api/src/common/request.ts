import type { Request } from 'express';
import type { AuthContext } from '../auth/auth-context';

export interface RequestMeta {
  ip: string | null;
  userAgent: string | null;
}

export type ApiRequest = Request & { auth?: AuthContext };

export function requestMeta(req: Request): RequestMeta {
  return {
    ip: req.ip ?? null,
    userAgent: req.get('user-agent')?.slice(0, 500) ?? null,
  };
}
