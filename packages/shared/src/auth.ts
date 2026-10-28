import { z } from 'zod';
import { RoleName, roleNameSchema, SELF_REGISTRABLE_ROLES } from './domain';
import { orcidSchema } from './orcid';

export const PASSWORD_MIN_LENGTH = 12;
export const SESSION_TTL_DAYS = 30;
export const SESSION_COOKIE = 'agriome_session';
// Set by the web app's own script on every state-changing api call; the api
// refuses a browser request with a session cookie but without it (CSRF).
export const CSRF_HEADER = 'x-agriome-csrf';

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
}
