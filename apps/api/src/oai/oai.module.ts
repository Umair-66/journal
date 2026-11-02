import { All, Body, Controller, Module, Query, Req, Res } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Public } from '../auth/decorators';
import { CurrentJournal, type Journal } from '../tenancy/tenancy';
import { OaiService } from './oai.service';

// /oai — OAI-PMH 2.0. GET with a query string, or POST with a form body
// (application/x-www-form-urlencoded), as the protocol allows both.
@Controller('oai')
@Public()
export class OaiController {
  constructor(private readonly oai: OaiService) {}

  @All()
  async handle(
    @CurrentJournal() journal: Journal,
    @Req() req: Request,
    @Query() query: Record<string, string | string[]>,
    @Body() body: unknown,
    @Res() res: Response,
  ) {
    if (req.method !== 'GET' && req.method !== 'POST') {
      res.status(405).set('allow', 'GET, POST').send();
      return;
    }
    const raw = req.method === 'POST' && body && typeof body === 'object' ? (body as Record<string, string | string[]>) : query;
    // ?journal= names the repository on the platform's own host (Phase 9);
    // it is not an OAI-PMH argument.
    const { journal: _selector, ...params } = raw;
    res.set('content-type', 'text/xml; charset=utf-8').send(await this.oai.handle(journal, params));
  }
}

@Module({ controllers: [OaiController], providers: [OaiService] })
export class OaiModule {}
