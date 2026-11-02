import { Injectable } from '@nestjs/common';
import PDFDocument from 'pdfkit';
import { ARTICLE_TYPE_LABELS, REVIEW_SCORES } from '@jbi/shared';
import { AuditService } from '../audit/audit.service';
import { type AuthContext, editorialRole } from '../auth/auth-context';
import { AccessService } from '../submissions/access.service';
import { JournalsService } from '../tenancy/tenancy';
import { EditorialService } from './editorial.service';

type View = Awaited<ReturnType<EditorialService['view']>>;

const fmt = (value: unknown): string =>
  value ? new Date(value as string).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : '—';
const label = (value: string | null | undefined): string => (value ?? '—').replace(/_/g, ' ');

// The HEC audit export: every round's reviewers, reports (both comment
// fields, scores, recommendation, COI) and decisions for one submission, with
// the full audit trail, as a single PDF. HEC may ask for this years later.
@Injectable()
export class AuditExportService {
  constructor(
    private readonly editorial: EditorialService,
    private readonly access: AccessService,
    private readonly audit: AuditService,
    private readonly journals: JournalsService,
  ) {}

  async export(auth: AuthContext, id: string): Promise<{ filename: string; pdf: Buffer }> {
    await this.access.asEditor(auth, id);
    const v = await this.editorial.view(auth, id);
    const journal = await this.journals.byId(auth.journalId);
    const pdf = await render(v, `${auth.user.given_name} ${auth.user.family_name}`, journal.name);
    await this.audit.record({
      journalId: auth.journalId,
      actorId: auth.user.id,
      actorRole: editorialRole(auth),
      action: 'audit.exported',
      subjectType: 'submission',
      subjectId: id,
      payload: { bytes: pdf.length },
      meta: auth.meta,
    });
    return { filename: `${v.reference}-audit.pdf`, pdf };
  }
}

function render(v: View, exportedBy: string, journalName: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    // Uncompressed so the text stays inspectable with ordinary tools.
    const doc = new PDFDocument({
      size: 'A4',
      margin: 50,
      compress: false,
      info: {
        Title: `${v.reference} — review and decision record`,
        Subject: v.title,
        Author: journalName,
        Creator: 'Journal platform',
      },
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const h1 = (text: string) => doc.moveDown(0.5).font('Helvetica-Bold').fontSize(16).text(text).moveDown(0.3);
    const h2 = (text: string) => doc.moveDown(0.6).font('Helvetica-Bold').fontSize(13).text(text).moveDown(0.2);
    const h3 = (text: string) => doc.moveDown(0.4).font('Helvetica-Bold').fontSize(11).text(text);
    const p = (text: string) => doc.font('Helvetica').fontSize(10).text(text);
    const kv = (k: string, value: string) =>
      doc.font('Helvetica-Bold').fontSize(10).text(`${k}: `, { continued: true }).font('Helvetica').text(value);

    doc.font('Helvetica').fontSize(9).fillColor('#5c6a5f')
      .text(`${journalName} · Review and decision record`)
      .fillColor('#17251d');
    h1(`${v.reference}: ${v.title}`);
    kv('Section', (v.section as { title: string } | undefined)?.title ?? '—');
    kv('Article type', ARTICLE_TYPE_LABELS[v.article_type]);
    kv('Stage', label(v.stage));
    kv('Submitted', fmt(v.submitted_at));
    kv('First decision', fmt(v.first_decision_at));
    kv('In-house', v.is_in_house ? 'yes' : 'no');
    kv('Similarity', v.similarity.total === null ? 'not recorded' : `${v.similarity.total}% total, ${v.similarity.max_source}% largest source (${fmt(v.similarity.checked_at)})`);
    kv('Exported', `${fmt(new Date().toISOString())} by ${exportedBy}`);

    h2('Authors');
    for (const c of v.contributors as { given_name: string; family_name: string; affiliation: string; orcid: string; is_corresponding: boolean }[]) {
      p(`${c.given_name} ${c.family_name}, ${c.affiliation} — ORCID ${c.orcid}${c.is_corresponding ? ' (corresponding)' : ''}`);
    }

    for (const round of v.rounds as { round_number: number; opened_at: string; closed_at: string | null }[]) {
      h2(`Round ${round.round_number} (opened ${fmt(round.opened_at)}, closed ${fmt(round.closed_at)})`);
      const assignments = (v.assignments as Record<string, unknown>[]).filter((a) => a.round_number === round.round_number);
      if (assignments.length === 0) p('No reviewers were invited in this round.');
      assignments.forEach((a, i) => {
        h3(`Reviewer ${i + 1}: ${a.given_name} ${a.family_name}, ${a.affiliation ?? 'no affiliation'}`);
        p(
          `Status ${label(a.status as string)} · invited ${fmt(a.invited_at)} · responded ${fmt(a.responded_at)} · ` +
            `completed ${fmt(a.completed_at)} · reminders ${a.reminders_sent}`,
        );
        if (a.decline_reason) p(`Declined: ${a.decline_reason}`);
        if (a.closed_reason) p(`Closed: ${a.closed_reason}`);
        if (a.report_submitted_at) {
          p(`Report submitted ${fmt(a.report_submitted_at)} · recommendation: ${label(a.recommendation as string)}`);
          p(
            Object.entries(REVIEW_SCORES)
              .map(([key, name]) => `${name} ${a[key] ?? '—'}/5`)
              .join(' · '),
          );
          p(`Conflict declared: ${a.conflict_declared ? `yes — ${a.conflict_detail}` : 'no'}`);
          doc.moveDown(0.2).font('Helvetica-Bold').fontSize(10).text('Comments to the author');
          p(String(a.author_comments ?? ''));
          doc.moveDown(0.2).font('Helvetica-Bold').fontSize(10).text('Confidential comments to the editor');
          p(String(a.editor_comments ?? '—'));
        }
      });
      const decisions = (v.decisions as Record<string, unknown>[]).filter((d) => d.round_number === round.round_number);
      for (const d of decisions) {
        h3(`Decision: ${label(d.decision as string)} — ${d.decided_by}, ${fmt(d.decided_at)}`);
        if (d.letter_to_author) p(String(d.letter_to_author));
        if (d.internal_note) p(`Internal note: ${d.internal_note}`);
      }
    }

    const notes = v.notes as { body: string; author: string; created_at: string }[];
    if (notes.length > 0) {
      h2('Editors’ notes');
      for (const n of notes) p(`${fmt(n.created_at)}  ${n.author}: ${n.body}`);
    }

    h2('Audit trail');
    for (const e of v.audit as { occurred_at: string; action: string; actor: string; actor_role: string | null }[]) {
      p(`${fmt(e.occurred_at)}  ${e.action}  —  ${e.actor}${e.actor_role ? ` (${label(e.actor_role)})` : ''}`);
    }

    doc.end();
  });
}
