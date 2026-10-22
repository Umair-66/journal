import {
  EDITORIAL_ROLES,
  MFA_REQUIRED_ROLES,
  type RoleName,
} from '@agriome/shared';
import type { RequestMeta } from '../common/request';

export interface RoleGrant {
  role: RoleName;
  section_id: number | null;
}

export interface AuthUser {
  id: string;
  email: string;
  given_name: string;
  family_name: string;
  orcid: string | null;
  email_verified_at: Date | null;
  mfa_enabled_at: Date | null;
}

// Attached to every authenticated request by the AuthGuard.
export interface AuthContext {
  user: AuthUser;
  roles: RoleGrant[];
  session: { id: string; mfa_verified_at: Date | null };
  meta: RequestMeta;
}

export function hasRole(auth: AuthContext, ...roles: readonly RoleName[]): boolean {
  return auth.roles.some((grant) => roles.includes(grant.role));
}

export function mfaRequired(roles: RoleGrant[]): boolean {
  return roles.some((grant) => (MFA_REQUIRED_ROLES as readonly RoleName[]).includes(grant.role));
}

// Section ids a section editor holds. Empty for everyone else.
export function editorSections(auth: AuthContext): number[] {
  return auth.roles
    .filter((grant) => grant.role === 'section_editor' && grant.section_id !== null)
    .map((grant) => grant.section_id!);
}

export function hasJournalWideEditorialRole(auth: AuthContext): boolean {
  return hasRole(auth, 'editor_in_chief', 'journal_manager');
}

// The role recorded against an audit event: the most senior role held among
// those relevant to the action, or null.
const PRECEDENCE: RoleName[] = [
  'site_admin',
  'journal_manager',
  'editor_in_chief',
  'section_editor',
  'copyeditor',
  'layout_editor',
  'proofreader',
  'reviewer',
  'author',
  'reader',
];

export function actingRole(
  auth: AuthContext,
  among: readonly RoleName[] = PRECEDENCE,
): RoleName | null {
  return PRECEDENCE.find((role) => among.includes(role) && hasRole(auth, role)) ?? null;
}

export function editorialRole(auth: AuthContext): RoleName | null {
  return actingRole(auth, EDITORIAL_ROLES);
}
