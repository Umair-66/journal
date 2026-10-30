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
} from '@agriome/shared';
import type { z } from 'zod';
import { ZodPipe } from '../common/zod.pipe';
import { requestMeta, type ApiRequest } from '../common/request';
import type { AuthContext } from './auth-context';
import { AuthService } from './auth.service';
import { AllowWithoutMfa, Auth, Public } from './decorators';
import { SessionsService } from './sessions.service';
import { RateLimit } from '../common/rate-limit';

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly sessions: SessionsService,
  ) {}

  @Public()
  @Post('register')
  @RateLimit('auth')
  async register(
    @Body(new ZodPipe(registerSchema)) body: z.output<typeof registerSchema>,
    @Req() req: ApiRequest,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { userId, token } = await this.auth.register(body, requestMeta(req));
    this.sessions.setCookie(res, token);
    return this.auth.me(userId, false);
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
    const { token, userId } = await this.auth.login(body.email, body.password, requestMeta(req));
    this.sessions.setCookie(res, token);
    return this.auth.me(userId, false);
  }

  @AllowWithoutMfa()
  @Post('logout')
  @HttpCode(204)
  async logout(@Auth() auth: AuthContext, @Res({ passthrough: true }) res: Response) {
    await this.auth.logout(auth);
    this.sessions.clearCookie(res);
  }

  @AllowWithoutMfa()
  @Get('me')
  me(@Auth() auth: AuthContext) {
    return this.auth.me(auth.user.id, auth.session.mfa_verified_at !== null);
  }

  @Patch('me/profile')
  @HttpCode(204)
  updateProfile(
    @Auth() auth: AuthContext,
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
    await this.auth.verifyEmail(body.token, requestMeta(req));
  }

  @AllowWithoutMfa()
  @Post('verify-email/resend')
  @RateLimit('auth')
  @HttpCode(204)
  async resendVerification(@Auth() auth: AuthContext) {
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
    await this.auth.requestPasswordReset(body.email, requestMeta(req));
  }

  @Public()
  @Post('password-reset')
  @RateLimit('auth')
  @HttpCode(204)
  async resetPassword(
    @Body(new ZodPipe(passwordResetSchema)) body: z.output<typeof passwordResetSchema>,
    @Req() req: ApiRequest,
  ) {
    await this.auth.resetPassword(body.token, body.password, requestMeta(req));
  }

  @AllowWithoutMfa()
  @Post('mfa/setup')
  @RateLimit('auth')
  @HttpCode(200)
  startMfa(@Auth() auth: AuthContext) {
    return this.auth.startMfaEnrolment(auth);
  }

  @AllowWithoutMfa()
  @Post('mfa/enable')
  @RateLimit('auth')
  @HttpCode(204)
  async enableMfa(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(totpCodeSchema)) body: z.output<typeof totpCodeSchema>,
  ) {
    await this.auth.enableMfa(auth, body.code);
  }

  @AllowWithoutMfa()
  @Post('mfa/verify')
  @RateLimit('auth')
  @HttpCode(204)
  async verifyMfa(
    @Auth() auth: AuthContext,
    @Body(new ZodPipe(totpCodeSchema)) body: z.output<typeof totpCodeSchema>,
  ) {
    await this.auth.verifyMfa(auth, body.code);
  }

  @AllowWithoutMfa()
  @Get('sessions')
  async listSessions(@Auth() auth: AuthContext) {
    const sessions = await this.sessions.listActive(auth.user.id);
    return sessions.map((s) => ({ ...s, current: s.id === auth.session.id }));
  }

  @AllowWithoutMfa()
  @Delete('sessions/:id')
  @HttpCode(204)
  async revokeSession(@Auth() auth: AuthContext, @Param('id', ParseUUIDPipe) id: string) {
    await this.auth.revokeSession(auth, id);
  }
}
