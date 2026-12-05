import { z } from 'zod';

// Environment contracts. Every variable in .env.example must appear in one of
// these schemas, and each app refuses to boot if its schema does not parse.

const booleanString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

export const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(4000),
  // The web app's origins, comma-separated (the platform's URL, its www
  // name, the Vercel production URL). Journals' own domains and
  // <slug>.<PLATFORM_DOMAIN> are allowed besides, looked up per request.
  API_CORS_ORIGIN: z
    .string()
    .min(1)
    .refine((v) => v.split(',').every((o) => URL.canParse(o.trim())), { message: 'must be one or more URLs, comma-separated' }),
  // Public base URL of the web app; used to build links in emails.
  WEB_URL: z.url(),
  // 32 random bytes, base64. Encrypts TOTP secrets at rest (AES-256-GCM).
  MFA_ENCRYPTION_KEY: z
    .string()
    .refine((value) => Buffer.from(value, 'base64').length === 32, {
      message: 'must be 32 bytes, base64-encoded',
    }),
  // Runs the BullMQ reminder scheduler. Needs Redis. Off in tests.
  JOBS_ENABLED: booleanString.default(true),
  // Whether this process runs the BullMQ workers and their schedules. One
  // process should: the worker container in the self-hosted layout
  // (docker-compose.prod.yml), or the api itself where the host allows one
  // service only (Render's free tier, deploy/DEPLOY_FREE.md). Off by
  // default, so an api process never runs jobs unless told to.
  RUN_WORKER_IN_PROCESS: booleanString.default(false),
  // Per-address limits on sign-in, registration and uploads. Off only in
  // tests; refused in production.
  RATE_LIMIT_ENABLED: booleanString.default(true),

  DATABASE_URL: z.url(),
  // Connections the api keeps open to Postgres. 1 for serverless functions
  // (each instance is one request at a time), behind a transaction pooler.
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  // How scheduled work runs. bullmq: BullMQ workers and schedules on Redis
  // (REDIS_URL). none: no Redis; the same jobs run when /internal/cron is
  // called with CRON_SECRET (Vercel Cron, deploy/DEPLOY_FREE.md).
  QUEUE_DRIVER: z.enum(['bullmq', 'none']).default('bullmq'),
  REDIS_URL: z.url().optional(),
  // The bearer token /internal/cron requires (Vercel Cron sends it as
  // Authorization: Bearer <CRON_SECRET>). Unset: the endpoint answers 404.
  CRON_SECRET: z.string().min(32).optional().or(z.literal('').transform(() => undefined)),
  // Uploads straight from the browser to object storage through presigned
  // PUT URLs (POST /uploads), for hosts that cap request bodies (Vercel
  // functions: 4.5 MB). Off: files are posted to the api as multipart.
  UPLOADS_DIRECT: booleanString.default(false),

  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: booleanString.default(true),
  // Optional: a session token signed with the access key (S3 temporary
  // credentials). Supabase Storage's other S3 sign-in: the project ref as
  // S3_ACCESS_KEY_ID, the anon key as S3_SECRET_ACCESS_KEY and the
  // service_role key as the token (deploy/DEPLOY_FREE.md).
  S3_SESSION_TOKEN: z.string().optional(),
  // Manuscripts and review files. Never publicly readable.
  S3_BUCKET_PRIVATE: z.string().min(1),
  // Published galleys. Must be reachable unauthenticated (Scholar requirement).
  S3_BUCKET_PUBLIC: z.string().min(1),
  // Public base URL of the public bucket, as readers reach it. Galley links
  // are built from it.
  PUBLIC_FILES_URL: z.url(),
  // Crossref DOI prefix. Placeholder until membership is granted (CLAUDE.md).
  DOI_PREFIX: z
    .string()
    .regex(/^10\.[^/\s]+$/, 'must look like 10.XXXXX') // preflight-allow: format hint
    .default('10.XXXXX'), // preflight-allow: default until Crossref assigns a prefix; the env check covers DOI_PREFIX
  // Crossref. Outside production only the sandbox (test.crossref.org) may be
  // used (CLAUDE.md); the schema refuses anything else. With no username,
  // deposits are refused as "not configured" — nothing is ever sent.
  CROSSREF_SANDBOX: booleanString.default(true),
  CROSSREF_USERNAME: z.string().optional(),
  CROSSREF_PASSWORD: z.string().optional(),
  CROSSREF_DEPOSITOR_NAME: z.string().min(1).default('Journal of Bioscience Integration'),
  // Crossref mails deposit results here; MAIL_FROM until a monitored address exists.
  CROSSREF_DEPOSITOR_EMAIL: z.union([z.email(), z.literal('')]).optional(),
  // Development only: the publish gate skips the Crossref-confirmed and
  // preservation-receipt checks. Refused in production.
  PUBLISH_GATE_SKIP_DEPOSITS: booleanString.default(false),

  // false where no mail service is set up yet: an admin's password reset link
  // is then shown on screen instead of emailed. Refused in production.
  SMTP_ENABLED: booleanString.default(true),
  SMTP_HOST: z.string().min(1),
  SMTP_PORT: z.coerce.number().int().positive(),
  SMTP_SECURE: booleanString.default(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASSWORD: z.string().optional(),
  MAIL_FROM: z.email(),

  // Phase 9 — the multi-journal platform.
  // The platform's own domain: /platform, /start and the journal
  // subdomains (<slug>.<PLATFORM_DOMAIN>) live under it.
  PLATFORM_DOMAIN: z.string().min(1).default('localhost'),
  // Other hosts that are the platform rather than a journal (comma-separated),
  // e.g. the api's name inside the compose network.
  PLATFORM_HOSTS: z.string().default('localhost,127.0.0.1,api'),
  // On a platform host, the journal used when a request names none (by
  // ?journal= or X-Journal). Empty: none, and journal routes answer 404.
  DEFAULT_JOURNAL: z.string().default(''),
  // This server's public addresses (comma-separated): a journal's domain is
  // verified when its A record resolves to one of them.
  SERVER_IPS: z.string().default(''),
  // Stripe. Without a secret key billing runs in manual mode: the platform
  // admin sets each journal's status by hand and nothing is charged.
  STRIPE_SECRET_KEY: z.string().optional(),
  STRIPE_WEBHOOK_SECRET: z.string().optional(),
  STRIPE_API_URL: z.url().default('https://api.stripe.com'),

  // Deployment: the web app on Vercel, the api on a VPS behind Caddy.
  // Shared with the web app. A request that presents it may name the
  // visitor's host (X-JBI-Host) and address (X-JBI-Client-IP); any other
  // request is resolved from the Host it was sent to. Required in production.
  // Comma-separated while rotating: each one is accepted.
  WEB_PROXY_SECRET: z.string().optional(),
  // Who obtains a journal's own domain its certificate and routes it to the
  // web app: Vercel (the domain is added to the Vercel project through its
  // API) or Caddy on this server (on-demand TLS, the A record checked
  // against SERVER_IPS).
  DOMAIN_PROVIDER: z.enum(['caddy', 'vercel']).default('vercel'),
  VERCEL_TOKEN: z.string().optional(),
  VERCEL_PROJECT_ID: z.string().optional(),
  VERCEL_TEAM_ID: z.string().optional(),
  VERCEL_API_URL: z.url().default('https://api.vercel.com'),
  // The session cookie. Lax is right while the browser reaches the api
  // through each journal's own domain (the web app's /api proxy); None only
  // for a browser that calls the api's host directly, cross-site.
  COOKIE_SAMESITE: z.enum(['lax', 'strict', 'none']).default('lax'),
  // Optional parent domain for the cookie (e.g. .jbi-platform.example), so one
  // sign-in covers the platform's subdomains. Applied only to requests whose
  // host is under it; a journal's own domain always gets a host-only cookie.
  COOKIE_DOMAIN: z
    .string()
    .regex(/^\.?[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i, 'must be a domain, e.g. .jbi-platform.example')
    .optional()
    .or(z.literal('').transform(() => undefined)),
}).superRefine((env, ctx) => {
  const proxySecrets = (env.WEB_PROXY_SECRET ?? '').split(',').map((s) => s.trim()).filter(Boolean);
  if (env.NODE_ENV === 'production' && (proxySecrets.length === 0 || proxySecrets.some((s) => s.length < 32))) {
    ctx.addIssue({
      code: 'custom',
      path: ['WEB_PROXY_SECRET'],
      message: 'production needs a shared secret of at least 32 characters with the web app (several, comma-separated, while rotating)',
    });
  }
  if (env.QUEUE_DRIVER === 'bullmq' && !env.REDIS_URL) {
    ctx.addIssue({ code: 'custom', path: ['REDIS_URL'], message: 'QUEUE_DRIVER=bullmq needs REDIS_URL (or set QUEUE_DRIVER=none and call /internal/cron)' });
  }
  // DOMAIN_PROVIDER=vercel without VERCEL_TOKEN and VERCEL_PROJECT_ID is
  // allowed: journals' own domains are then recorded but not attached, the
  // admin page says so, and the api warns at start (billing.module.ts). The
  // free deployment runs so until it has domains of its own.
  if (env.VERCEL_TOKEN && !env.VERCEL_PROJECT_ID) {
    ctx.addIssue({ code: 'custom', path: ['VERCEL_PROJECT_ID'], message: 'VERCEL_TOKEN needs VERCEL_PROJECT_ID (the project the domains are added to)' });
  }
  if (env.NODE_ENV !== 'production' && !env.CROSSREF_SANDBOX) {
    ctx.addIssue({ code: 'custom', path: ['CROSSREF_SANDBOX'], message: 'only the Crossref sandbox may be used outside production' });
  }
  if (env.NODE_ENV === 'production' && !env.RATE_LIMIT_ENABLED) {
    ctx.addIssue({ code: 'custom', path: ['RATE_LIMIT_ENABLED'], message: 'rate limiting cannot be turned off in production' });
  }
  if (env.NODE_ENV === 'production' && !env.SMTP_ENABLED) {
    ctx.addIssue({ code: 'custom', path: ['SMTP_ENABLED'], message: 'production must send mail; reset links are never shown on screen there' });
  }
  if (env.STRIPE_SECRET_KEY && !env.STRIPE_WEBHOOK_SECRET) {
    ctx.addIssue({ code: 'custom', path: ['STRIPE_WEBHOOK_SECRET'], message: 'Stripe billing needs the webhook signing secret too' });
  }
  if (env.NODE_ENV !== 'production' && env.STRIPE_SECRET_KEY?.startsWith('sk_live_')) {
    ctx.addIssue({ code: 'custom', path: ['STRIPE_SECRET_KEY'], message: 'only a Stripe test key may be used outside production' });
  }
  if (env.NODE_ENV === 'production' && env.PUBLISH_GATE_SKIP_DEPOSITS) {
    ctx.addIssue({ code: 'custom', path: ['PUBLISH_GATE_SKIP_DEPOSITS'], message: 'the deposit checks cannot be skipped in production' });
  }
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

// Other names hosting providers and their guides use for the same settings
// (Render, Supabase Storage, Brevo: deploy/DEPLOY_FREE.md). An alias fills
// its variable only when the variable itself is unset or empty, so the
// names in .env.example always win.
export const ENV_ALIASES: Readonly<Record<string, string>> = {
  S3_ACCESS_KEY: 'S3_ACCESS_KEY_ID',
  S3_SECRET_KEY: 'S3_SECRET_ACCESS_KEY',
  S3_PRIVATE_BUCKET: 'S3_BUCKET_PRIVATE',
  S3_PUBLIC_BUCKET: 'S3_BUCKET_PUBLIC',
  SMTP_PASS: 'SMTP_PASSWORD',
  // Render (and most platforms) say which port to listen on in PORT.
  PORT: 'API_PORT',
};

export function withEnvAliases(source: Record<string, string | undefined>): Record<string, string | undefined> {
  const out = { ...source };
  for (const [alias, name] of Object.entries(ENV_ALIASES)) {
    if ((out[name] === undefined || out[name] === '') && out[alias] !== undefined && out[alias] !== '') out[name] = out[alias];
  }
  return out;
}

export const webEnvSchema = z.object({
  NEXT_PUBLIC_SITE_URL: z.url(),
  // Server-side only: the web app's SSR calls the api over this URL, and
  // the browser's /api/* and /oai are proxied to it (middleware.ts).
  API_URL: z.url(),
  // The same value as the api's: lets the api trust the visitor's host and
  // address the web app passes on. Required in production.
  WEB_PROXY_SECRET: z.string().optional(),
});

export type WebEnv = z.infer<typeof webEnvSchema>;
