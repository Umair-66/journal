import { z } from 'zod';
import { RoleName, roleNameSchema, SELF_REGISTRABLE_ROLES } from './domain';
import { orcidSchema } from './orcid';

export const PASSWORD_MIN_LENGTH = 12;
export const SESSION_TTL_DAYS = 30;
export const SESSION_COOKIE = 'jbi_session';
// Set by the web app's own script on every state-changing api call; the api
// refuses a browser request with a session cookie but without it (CSRF).
export const CSRF_HEADER = 'x-jbi-csrf';

const password = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Password must be at least ${PASSWORD_MIN_LENGTH} characters`)
  .max(256);

const email = z.email().trim().toLowerCase().max(320);

export const countryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Use a two-letter ISO 3166 country code');

// Self-service profile fields (Phase 1R, from the prototype). Willing
// reviewers and their expertise feed the editors' reviewer search; the
// reviewer role itself is still only ever granted by an editor or admin.
const profileFields = {
  title: z.string().trim().max(50).nullable().default(null),
  expertise: z.string().trim().max(2000).nullable().default(null),
  wants_review: z.boolean().default(false),
  wants_alerts: z.boolean().default(false),
};

// No defaults here: a field left out is left alone.
export const profileUpdateSchema = z.object({
  title: z.string().trim().max(50).nullable().optional(),
  expertise: z.string().trim().max(2000).nullable().optional(),
  wants_review: z.boolean().optional(),
  wants_alerts: z.boolean().optional(),
  reviewing_interests: z.array(z.string().trim().min(1).max(100)).max(30).optional(),
});

export const registerSchema = z.object({
  email,
  password,
  given_name: z.string().trim().min(1).max(200),
  family_name: z.string().trim().min(1).max(200),
  affiliation: z.string().trim().min(1).max(500),
  country: countryCodeSchema,
  orcid: orcidSchema,
  // Any other role is refused with 403, not silently dropped.
  roles: z.array(roleNameSchema).min(1).default(['author']),
  ...profileFields,
});
export type RegisterInput = z.input<typeof registerSchema>;

export function isSelfRegistrable(role: RoleName): boolean {
  return (SELF_REGISTRABLE_ROLES as readonly RoleName[]).includes(role);
}

export const loginSchema = z.object({
  email,
  password: z.string().min(1).max(256),
});
export type LoginInput = z.input<typeof loginSchema>;

export const totpCodeSchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'Enter the 6-digit code'),
});

export const tokenSchema = z.object({
  token: z.string().trim().min(20).max(200),
});

export const passwordResetRequestSchema = z.object({ email });

export const passwordResetSchema = z.object({
  token: z.string().trim().min(20).max(200),
  password,
});

export const grantRoleSchema = z.object({
  role: roleNameSchema,
  section_id: z.number().int().positive().nullable().default(null),
});

// What the api returns for GET /auth/me.
export interface MeResponse {
  id: string;
  email: string;
  given_name: string;
  family_name: string;
  orcid: string | null;
  email_verified: boolean;
  mfa_enabled: boolean;
  mfa_verified: boolean;
  mfa_required: boolean;
  roles: { role: RoleName; section_id: number | null }[];
  title: string | null;
  expertise: string | null;
  reviewing_interests: string[];
  wants_review: boolean;
  wants_alerts: boolean;
  // The journal the request was made on (Phase 9), and whether this account
  // is a platform admin. roles are the account's roles on that journal.
  journal: { slug: string; name: string } | null;
  platform_admin: boolean;
}
