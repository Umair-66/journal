import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Req,
  Res,
} from '@nestjs/common';
import type { Response } from 'express';
import {
  loginSchema,
  passwordResetRequestSchema,
  passwordResetSchema,
  profileUpdateSchema,
  registerSchema,
  tokenSchema,
  totpCodeSchema,
} from '@jbi/shared';
import type { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe';
import { requestMeta, type ApiRequest } from '../common/request';
import type { PlatformAuthContext } from './auth-context';
import { AuthService } from './auth.service';
import { AllowWithoutMfa, PlatformAuth, Public } from './decorators';
import { AllowSuspended, CurrentJournal, JournalRoute, PlatformRoute, type Journal } from '../tenancy/tenancy';
import { SessionsService } from './sessions.service';
import { RateLimit } from '../common/rate-limit';

// Accounts are global (Phase 9): sign-in, MFA and password reset answer on a
// journal's domain and on the platform's own, and on a suspended journal,
// so its people can still sign in to see why. Registration is on a journal,
// whose author role it grants, and only while the journal is open.
@Controller('auth')
@PlatformRoute()
@AllowSuspended()
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
  ) {}

  @Public()
  @JournalRoute()
  @Post('register')
  @RateLimit('auth')
  async register(
    @CurrentJournal() journal: Journal,
    @Body(new ZodPipe(registerSchema)) body: z.output<typeof registerSchema>,
    @Req() req: ApiRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { userId, token } = await this.auth.register(journal, body, requestMeta(req));
    this.sessions.setCookie(res, token);
    return this.auth.me(userId, false, journal.id);
  }

  @Public()
  @Post('login')
  @RateLimit('auth')
  @HttpCode(200)
  async login(
    @Body(new ZodPipe(loginSchema)) body: z.output<typeof loginSchema>,
    @Req() req: ApiRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const journalId = req.journal?.id ?? null;
    const { token, userId } = await this.auth.login(body.email, body.password, requestMeta(req), journalId);
    this.sessions.setCookie(res, token);
    return this.auth.me(userId, false, journalId);
  }

  @AllowWithoutMfa()
  @Post('logout')
  @HttpCode(204)
  async logout(@PlatformAuth() auth: PlatformAuthContext, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(auth);
    this.sessions.clearCookie(res);
  }

  @AllowWithoutMfa()
  @Get('me')
  me(@PlatformAuth() auth: PlatformAuthContext) {
    return this.auth.me(auth.user.id, auth.session.mfa_verified_at !== null, auth.journalId);
  }

  @Patch('me/profile')
  @HttpCode(204)
  updateProfile(
    @PlatformAuth() auth: PlatformAuthContext,
    @Body(new ZodPipe(profileUpdateSchema)) body: z.output<typeof profileUpdateSchema>,
  ) {
    return this.auth.updateProfile(auth, body);
  }

  @Public()
  @Post('verify-email')
  @RateLimit('auth')
  @HttpCode(204)
  async verifyEmail(
    @Body(new ZodPipe(tokenSchema)) body: z.output<typeof tokenSchema>,
    @Req() req: ApiRequest,
  ) {
    await this.auth.verifyEmail(body.token, requestMeta(req), req.journal?.id ?? null);
  }

  @AllowWithoutMfa()
  @Post('verify-email/resend')
  @RateLimit('auth')
  @HttpCode(204)
  async resendVerification(@PlatformAuth() auth: PlatformAuthContext) {
    await this.auth.resendVerification(auth);
  }

  @Public()
  @Post('password-reset/request')
  @RateLimit('auth')
  @HttpCode(202)
  async requestReset(
    @Body(new ZodPipe(passwordResetRequestSchema)) body: z.output<typeof passwordResetRequestSchema>,
    @Req() req: ApiRequest,
  ) {
    await this.auth.requestPasswordReset(body.email, requestMeta(req), req.journal?.id ?? null);
  }

  @Public()
  @Post('password-reset')
  @RateLimit('auth')
  @HttpCode(204)
  async resetPassword(
    @Body(new ZodPipe(passwordResetSchema)) body: z.output<typeof passwordResetSchema>,
    @Req() req: ApiRequest,
  ) {
    await this.auth.resetPassword(body.token, body.password, requestMeta(req), req.journal?.id ?? null);
  }

  @AllowWithoutMfa()
  @Post('mfa/setup')
  @RateLimit('auth')
  @HttpCode(200)
  startMfa(@PlatformAuth() auth: PlatformAuthContext) {
    return this.auth.startMfaEnrolment(auth);
  }

  @AllowWithoutMfa()
  @Post('mfa/enable')
  @RateLimit('auth')
  @HttpCode(204)
  async enableMfa(
    @PlatformAuth() auth: PlatformAuthContext,
    @Body(new ZodPipe(totpCodeSchema)) body: z.output<typeof totpCodeSchema>,
  ) {
    await this.auth.enableMfa(auth, body.code);
  }

  @AllowWithoutMfa()
  @Post('mfa/verify')
  @RateLimit('auth')
  @HttpCode(204)
  async verifyMfa(
    @PlatformAuth() auth: PlatformAuthContext,
    @Body(new ZodPipe(totpCodeSchema)) body: z.output<typeof totpCodeSchema>,
  ) {
    await this.auth.verifyMfa(auth, body.code);
  }

  @AllowWithoutMfa()
  @Get('sessions')
  async listSessions(@PlatformAuth() auth: PlatformAuthContext) {
    const sessions = await this.sessions.listActive(auth.user.id);
    return sessions.map((s) => ({ ...s, current: s.id === auth.session.id }));
  }

  @AllowWithoutMfa()
  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeSession(@PlatformAuth() auth: PlatformAuthContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.auth.revokeSession(auth, id);
  }
}
