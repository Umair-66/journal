import { Global, Module } from '@nestjs/common';
import { IssuesService } from './issues.service';
import { ManualArticlesService } from './manual.service';
import { NoticesService } from './notices.service';
import { PublicationService } from './publication.service';
import { ProductionAuthorController, ProductionController } from './production.controller';
import { ProductionService } from './production.service';

// Production and publication: copyedit, proof, galley, DOI, the publish gate,
// issues and the issue gate, notices — shared by the admin portal and the
// editorial decision (in-house cap).
@Global()
@Module({
  controllers: [ProductionController, ProductionAuthorController],
  providers: [PublicationService, IssuesService, NoticesService, ProductionService, ManualArticlesService],
  exports: [PublicationService, IssuesService, NoticesService, ProductionService, ManualArticlesService],
})
export class PublishingModule {}
