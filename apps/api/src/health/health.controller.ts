import { Controller, Get } from '@nestjs/common';
import type { HealthResponse } from '@agriome/shared';
import { Public } from '../auth/decorators';

@Controller('health')
export class HealthController {
  @Public()
  @Get()
  check(): HealthResponse {
    return { status: 'ok', service: 'api', time: new Date().toISOString() };
  }
}
