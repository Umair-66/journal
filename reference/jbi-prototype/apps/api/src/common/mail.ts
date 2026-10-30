import * as nodemailer from 'nodemailer';
import { config } from '../config';

let transport: nodemailer.Transporter | null = null;
function t() {
  if (!config.mailEnabled) return null;
  if (!transport) {
    transport = nodemailer.createTransport({
      host: config.smtp.host, port: config.smtp.port, secure: config.smtp.secure,
      auth: config.smtp.user ? { user: config.smtp.user, pass: config.smtp.pass } : undefined,
    });
  }
  return transport;
}

const wrap = (body: string) => `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.55;color:#10262E;max-width:600px">
<p style="font-size:12px;letter-spacing:.14em;text-transform:uppercase;color:#0F7479;margin:0 0 4px">Journal of</p>
<p style="font-size:20px;font-weight:bold;margin:0 0 18px">Bioscience Integration</p>${body}
<hr style="border:0;border-top:1px solid #D5DFDD;margin:24px 0 10px"><p style="font-size:12px;color:#4D6268">${config.journalName} · ${config.siteUrl}</p></div>`;

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

/** Sends an email; never throws (failures are logged) so workflow actions are not blocked by mail problems. */
export async function sendMail(to: string | string[], subject: string, paragraphs: string[], link?: { href: string; label: string }) {
  const html = wrap(
    paragraphs.map((p) => `<p>${esc(p).replace(/\n/g, '<br>')}</p>`).join('') +
      (link ? `<p><a href="${link.href}" style="display:inline-block;background:#0F7479;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">${esc(link.label)}</a></p><p style="font-size:12px;color:#4D6268">${link.href}</p>` : ''),
  );
  const text = paragraphs.join('\n\n') + (link ? `\n\n${link.label}: ${link.href}` : '');
  const tr = t();
  if (!tr) {
    console.log(`[mail:disabled] to=${to} subject="${subject}"${link ? ' link=' + link.href : ''}`);
    return;
  }
  try {
    await tr.sendMail({ from: config.smtp.from, to, subject: `[${config.journalCode}] ${subject}`, html, text });
  } catch (e: any) {
    console.error('[mail] failed:', e?.message);
  }
}
