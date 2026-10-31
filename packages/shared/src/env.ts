import { z } from 'zod';

// Environment contracts. Every variable in .env.example must appear in one of
// these schemas, and each app refuses to boot if its schema does not parse.

const booleanString = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');

export const apiEnvSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(4000),
  API_CORS_ORIGIN: z.url(),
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
  // Per-address limits on sign-in, registration and uploads. Off only in
  // tests; refused in production.
  RATE_LIMIT_ENABLED: booleanString.default(true),

  DATABASE_URL: z.url(),
  REDIS_URL: z.url(),

  S3_ENDPOINT: z.url(),
  S3_REGION: z.string().min(1),
  S3_ACCESS_KEY_ID: z.string().min(1),
  S3_SECRET_ACCESS_KEY: z.string().min(1),
  S3_FORCE_PATH_STYLE: booleanString.default(true),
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
}).superRefine((env, ctx) => {
  if (env.NODE_ENV !== 'production' && !env.CROSSREF_SANDBOX) {
    ctx.addIssue({ code: 'custom', path: ['CROSSREF_SANDBOX'], message: 'only the Crossref sandbox may be used outside production' });
  }
  if (env.NODE_ENV === 'production' && !env.RATE_LIMIT_ENABLED) {
    ctx.addIssue({ code: 'custom', path: ['RATE_LIMIT_ENABLED'], message: 'rate limiting cannot be turned off in production' });
  }
  if (env.NODE_ENV === 'production' && !env.SMTP_ENABLED) {
    ctx.addIssue({ code: 'custom', path: ['SMTP_ENABLED'], message: 'production must send mail; reset links are never shown on screen there' });
  }
  if (env.NODE_ENV === 'production' && env.PUBLISH_GATE_SKIP_DEPOSITS) {
    ctx.addIssue({ code: 'custom', path: ['PUBLISH_GATE_SKIP_DEPOSITS'], message: 'the deposit checks cannot be skipped in production' });
  }
});

export type ApiEnv = z.infer<typeof apiEnvSchema>;

export const webEnvSchema = z.object({
  NEXT_PUBLIC_SITE_URL: z.url(),
  // Server-side only: the web app's SSR calls the api over this URL.
  API_URL: z.url(),
});

export type WebEnv = z.infer<typeof webEnvSchema>;
