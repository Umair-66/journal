import { Body, Controller, Get, HttpCode, Post, Put, Req, Res, BadRequestException, UnauthorizedException, ForbiddenException } from '@nestjs/common';
import { Request, Response } from 'express';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { z } from 'zod';
import { q, one } from '../db/db';
import { config } from '../config';
import { COOKIE, CurrentUser, Public, SessionUser, Zod, cookieOpts, signSession, userFromRequest } from '../common/auth';
import { sendMail } from '../common/mail';

const orcid = z.string().trim().regex(/^(\d{4}-){3}\d{3}[\dX]$/, 'ORCID must look like 0000-0000-0000-0000').or(z.literal('')).optional();
const RegisterDto = z.object({
  title: z.string().trim().max(20).optional(),
  first_name: z.string().trim().min(1).max(80),
  last_name: z.string().trim().min(1).max(80),
  email: z.string().trim().toLowerCase().email().max(200),
  password: z.string().min(10, 'must be at least 10 characters').max(200),
  affiliation: z.string().trim().max(300).optional(),
  country: z.string().trim().max(80).optional(),
  orcid,
  wants_review: z.boolean().optional(),
  wants_alerts: z.boolean().optional(),
  accept_terms: z.literal(true, { errorMap: () => ({ message: 'You must accept the terms and privacy policy' }) }),
});
const LoginDto = z.object({ email: z.string().trim().toLowerCase().email(), password: z.string().min(1) });
const ProfileDto = z.object({
  title: z.string().trim().max(20).optional(),
  first_name: z.string().trim().min(1).max(80),
  last_name: z.string().trim().min(1).max(80),
  affiliation: z.string().trim().max(300).optional(),
  country: z.string().trim().max(80).optional(),
  orcid,
  expertise: z.string().trim().max(500).optional(),
  wants_review: z.boolean().optional(),
  wants_alerts: z.boolean().optional(),
});

const attempts = new Map<string, { n: number; until: number }>();
function throttle(key: string) {
  const now = Date.now();
  const a = attempts.get(key);
  if (a && a.until > now && a.n >= 8) throw new ForbiddenException('Too many attempts. Try again in 15 minutes.');
  if (!a || a.until < now) attempts.set(key, { n: 1, until: now + 15 * 60 * 1000 });
  else a.n++;
}

const sha = (s: string) => crypto.createHash('sha256').update(s).digest('hex');
async function issueToken(userId: string, kind: 'verify' | 'reset', hours: number) {
  const raw = crypto.randomBytes(32).toString('base64url');
  await q('INSERT INTO tokens(user_id,kind,token_hash,expires_at) VALUES ($1,$2,$3, now() + ($4 || \' hours\')::interval)', [userId, kind, sha(raw), String(hours)]);
  return raw;
}
async function useToken(raw: string, kind: 'verify' | 'reset') {
  const t = await one<{ id: string; user_id: string }>(
    'SELECT id,user_id FROM tokens WHERE token_hash=$1 AND kind=$2 AND used_at IS NULL AND expires_at > now()', [sha(raw), kind]);
  if (!t) throw new BadRequestException('This link is invalid or has expired. Request a new one.');
  await q('UPDATE tokens SET used_at=now() WHERE id=$1', [t.id]);
  return t.user_id;
}
const publicUser = (u: any) => u && ({
  id: u.id, email: u.email, title: u.title, first_name: u.first_name, last_name: u.last_name, affiliation: u.affiliation,
  country: u.country, orcid: u.orcid, expertise: u.expertise, roles: u.roles, email_verified: u.email_verified,
  wants_review: u.wants_review, wants_alerts: u.wants_alerts,
});

@Controller('auth')
export class AuthController {
  @Public() @Post('register')
  async register(@Body(new Zod(RegisterDto)) b: z.infer<typeof RegisterDto>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    throttle('reg:' + req.ip);
    if (await one('SELECT 1 FROM users WHERE email=$1', [b.email])) throw new BadRequestException('An account with this email already exists. Sign in or reset your password.');
    const hash = await bcrypt.hash(b.password, 12);
    const roles = b.wants_review ? ['author', 'reviewer'] : ['author'];
    const verified = !config.requireVerification;
    const u = await one(
      `INSERT INTO users(email,password_hash,title,first_name,last_name,affiliation,country,orcid,roles,wants_review,wants_alerts,email_verified)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING *`,
      [b.email, hash, b.title || null, b.first_name, b.last_name, b.affiliation || null, b.country || null, b.orcid || null, roles, !!b.wants_review, !!b.wants_alerts, verified]);
    if (!verified) {
      const tok = await issueToken(u.id, 'verify', 48);
      await sendMail(b.email, 'Confirm your email address', [`Dear ${b.first_name},`, `Thank you for registering with the ${config.journalName}. Please confirm your email address to activate submission features.`], { href: `${config.siteUrl}/verify-email?token=${tok}`, label: 'Confirm email' });
    }
    res.cookie(COOKIE, signSession(u.id), cookieOpts());
    return { user: publicUser(u), verificationRequired: !verified };
  }

  @Public() @Post('login') @HttpCode(200)
  async login(@Body(new Zod(LoginDto)) b: z.infer<typeof LoginDto>, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    throttle('login:' + req.ip + ':' + b.email);
    const u = await one('SELECT * FROM users WHERE email=$1', [b.email]);
    if (!u || !(await bcrypt.compare(b.password, u.password_hash))) throw new UnauthorizedException('Email or password is incorrect');
    if (u.status !== 'active') throw new ForbiddenException('This account is suspended. Contact the editorial office.');
    attempts.delete('login:' + req.ip + ':' + b.email);
    await q('UPDATE users SET last_login_at=now() WHERE id=$1', [u.id]);
    res.cookie(COOKIE, signSession(u.id), cookieOpts());
    return { user: publicUser(u) };
  }

  @Public() @Post('logout') @HttpCode(200)
  logout(@Res({ passthrough: true }) res: Response) {
    res.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  }

  @Public() @Get('me')
  async me(@Req() req: Request) {
    const s = await userFromRequest(req);
    if (!s) return { user: null };
    return { user: publicUser(await one('SELECT * FROM users WHERE id=$1', [s.id])) };
  }

  @Put('profile')
  async profile(@CurrentUser() me: SessionUser, @Body(new Zod(ProfileDto)) b: z.infer<typeof ProfileDto>) {
    const roles = new Set(me.roles);
    if (b.wants_review) roles.add('reviewer');
    const u = await one(
      `UPDATE users SET title=$2,first_name=$3,last_name=$4,affiliation=$5,country=$6,orcid=$7,expertise=$8,wants_review=$9,wants_alerts=$10,roles=$11 WHERE id=$1 RETURNING *`,
      [me.id, b.title || null, b.first_name, b.last_name, b.affiliation || null, b.country || null, b.orcid || null, b.expertise || null, !!b.wants_review, !!b.wants_alerts, [...roles]]);
    return { user: publicUser(u) };
  }

  @Put('password')
  async changePassword(@CurrentUser() me: SessionUser, @Body(new Zod(z.object({ current: z.string(), next: z.string().min(10, 'must be at least 10 characters') }))) b: any) {
    const u = await one('SELECT password_hash FROM users WHERE id=$1', [me.id]);
    if (!(await bcrypt.compare(b.current, u.password_hash))) throw new BadRequestException('Current password is incorrect');
    await q('UPDATE users SET password_hash=$2 WHERE id=$1', [me.id, await bcrypt.hash(b.next, 12)]);
    return { ok: true };
  }

  @Public() @Post('forgot') @HttpCode(200)
  async forgot(@Body(new Zod(z.object({ email: z.string().trim().toLowerCase().email() }))) b: { email: string }, @Req() req: Request) {
    throttle('forgot:' + req.ip);
    const u = await one('SELECT id,first_name FROM users WHERE email=$1 AND status=\'active\'', [b.email]);
    if (u) {
      const tok = await issueToken(u.id, 'reset', 2);
      await sendMail(b.email, 'Reset your password', [`Dear ${u.first_name},`, 'We received a request to reset your password. The link below is valid for 2 hours. If you did not ask for this, you can ignore this email.'], { href: `${config.siteUrl}/reset-password?token=${tok}`, label: 'Choose a new password' });
    }
    return { ok: true };
  }

  @Public() @Post('reset') @HttpCode(200)
  async reset(@Body(new Zod(z.object({ token: z.string().min(10), password: z.string().min(10, 'must be at least 10 characters') }))) b: any) {
    const userId = await useToken(b.token, 'reset');
    await q('UPDATE users SET password_hash=$2, email_verified=true WHERE id=$1', [userId, await bcrypt.hash(b.password, 12)]);
    return { ok: true };
  }

  @Public() @Post('verify') @HttpCode(200)
  async verify(@Body(new Zod(z.object({ token: z.string().min(10) }))) b: any) {
    const userId = await useToken(b.token, 'verify');
    await q('UPDATE users SET email_verified=true WHERE id=$1', [userId]);
    return { ok: true };
  }

  @Post('resend-verification') @HttpCode(200)
  async resend(@CurrentUser() me: SessionUser) {
    if (me.email_verified) return { ok: true };
    const tok = await issueToken(me.id, 'verify', 48);
    await sendMail(me.email, 'Confirm your email address', [`Dear ${me.first_name},`, 'Please confirm your email address.'], { href: `${config.siteUrl}/verify-email?token=${tok}`, label: 'Confirm email' });
    return { ok: true };
  }
}
