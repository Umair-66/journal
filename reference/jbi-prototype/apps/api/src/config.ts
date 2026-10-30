function req(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (v === undefined || v === '') throw new Error(`Missing required environment variable ${name}`);
  return v;
}
const bool = (v: string | undefined, d: boolean) => (v === undefined || v === '' ? d : ['1', 'true', 'yes'].includes(v.toLowerCase()));

export const config = {
  port: Number(process.env.API_PORT || 4000),
  databaseUrl: req('DATABASE_URL'),
  jwtSecret: req('JWT_SECRET'),
  siteUrl: (process.env.SITE_URL || 'http://localhost:3000').replace(/\/$/, ''),
  uploadDir: process.env.UPLOAD_DIR || '/data/uploads',
  maxUploadMb: Number(process.env.MAX_UPLOAD_MB || 50),
  cookieSecure: bool(process.env.COOKIE_SECURE, process.env.NODE_ENV === 'production'),
  journalName: process.env.JOURNAL_NAME || 'Journal of Bioscience Integration',
  journalCode: process.env.JOURNAL_CODE || 'JBI',
  admin: {
    email: process.env.ADMIN_EMAIL || '',
    password: process.env.ADMIN_PASSWORD || '',
  },
  smtp: {
    host: process.env.SMTP_HOST || '',
    port: Number(process.env.SMTP_PORT || 587),
    secure: bool(process.env.SMTP_SECURE, false),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || 'Journal of Bioscience Integration <no-reply@localhost>',
    editorialInbox: process.env.EDITORIAL_EMAIL || '',
  },
  get mailEnabled() { return !!this.smtp.host; },
  get requireVerification() { return bool(process.env.REQUIRE_EMAIL_VERIFICATION, !!process.env.SMTP_HOST); },
};
