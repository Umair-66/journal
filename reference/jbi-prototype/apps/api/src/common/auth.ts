import {
  CanActivate, ExecutionContext, Injectable, SetMetadata, createParamDecorator,
  UnauthorizedException, ForbiddenException, BadRequestException, PipeTransform,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import * as jwt from 'jsonwebtoken';
import { ZodSchema } from 'zod';
import { config } from '../config';
import { one } from '../db/db';

export const COOKIE = 'jbi_session';
export type Role = 'author' | 'reviewer' | 'editor' | 'admin';
export interface SessionUser {
  id: string; email: string; first_name: string; last_name: string; roles: Role[]; status: string; email_verified: boolean;
}

export function signSession(userId: string) {
  return jwt.sign({ sub: userId }, config.jwtSecret, { expiresIn: '7d' });
}
export const cookieOpts = () => ({
  httpOnly: true, sameSite: 'lax' as const, secure: config.cookieSecure, path: '/', maxAge: 7 * 24 * 3600 * 1000,
});

export async function userFromRequest(req: any): Promise<SessionUser | null> {
  const token = req.cookies?.[COOKIE];
  if (!token) return null;
  try {
    const p = jwt.verify(token, config.jwtSecret) as { sub: string };
    const u = await one<SessionUser>(
      'SELECT id,email,first_name,last_name,roles,status,email_verified FROM users WHERE id=$1', [p.sub]);
    if (!u || u.status !== 'active') return null;
    return u;
  } catch {
    return null;
  }
}

export const Roles = (...roles: Role[]) => SetMetadata('roles', roles);
export const Public = () => SetMetadata('public', true);

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(private reflector: Reflector) {}
  async canActivate(ctx: ExecutionContext) {
    const req = ctx.switchToHttp().getRequest();
    const isPublic = this.reflector.getAllAndOverride<boolean>('public', [ctx.getHandler(), ctx.getClass()]);
    const user = await userFromRequest(req);
    req.user = user;
    if (isPublic) return true;
    if (!user) throw new UnauthorizedException('Please sign in');
    const roles = this.reflector.getAllAndOverride<Role[]>('roles', [ctx.getHandler(), ctx.getClass()]);
    if (roles?.length && !roles.some((r) => user.roles.includes(r)))
      throw new ForbiddenException('You do not have permission for this action');
    return true;
  }
}

export const CurrentUser = createParamDecorator((_d: unknown, ctx: ExecutionContext) => ctx.switchToHttp().getRequest().user);

export class Zod implements PipeTransform {
  constructor(private schema: ZodSchema) {}
  transform(value: unknown) {
    const r = this.schema.safeParse(value);
    if (!r.success) {
      const i = r.error.issues[0];
      throw new BadRequestException(`${i.path.join('.') || 'input'}: ${i.message}`);
    }
    return r.data;
  }
}

export const hasRole = (u: SessionUser | null, ...r: Role[]) => !!u && r.some((x) => u.roles.includes(x));
