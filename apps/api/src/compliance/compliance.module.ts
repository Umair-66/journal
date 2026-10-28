import { Controller, Get, Module } from '@nestjs/common';
import { ROLE_ADMIN_ROLES } from '@agriome/shared';
import { Roles } from '../auth/decorators';
import { ComplianceService } from './compliance.service';

// The self-audit page's data: site admin and Journal Manager (the admin portal).
@Controller('admin/compliance')
@Roles(...ROLE_ADMIN_ROLES)
export class ComplianceController {
  constructor(private readonly compliance: ComplianceService) {}

  @Get()
  report() {
    return this.compliance.report();
  }
}

@Module({
  controllers: [ComplianceController],
  providers: [ComplianceService],
  exports: [ComplianceService],
})
export class ComplianceModule {}
