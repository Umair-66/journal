import { Controller, Get, Module } from '@nestjs/common';
import { ROLE_ADMIN_ROLES } from '@jbi/shared';
import type { AuthContext } from '../auth/auth-context';
import { Auth, Roles } from '../auth/decorators';
import { ComplianceService } from './compliance.service';

// The self-audit page's data: site admin and Journal Manager (the admin portal).
@Controller('admin/compliance')
@Roles(...ROLE_ADMIN_ROLES)
export class ComplianceController {
  constructor(private readonly compliance: ComplianceService) {}

  @Get()
  report(@Auth() auth: AuthContext) {
    return this.compliance.report(auth.journalId);
  }
}

@Module({
  controllers: [ComplianceController],
  providers: [ComplianceService],
  exports: [ComplianceService],
})
export class ComplianceModule {}
