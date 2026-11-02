// Phase 9: which tables hold a journal's data (each has journal_id) and
// which are global. Asserted against the migrated schema in
// test/tenancy.spec.ts, and used by the query lint (tenancy-lint.spec.ts).

export const TENANT_TABLES = [
  'announcements', 'article_type_settings', 'articles', 'audit_events', 'billing_events', 'board_members',
  'compliance_alerts', 'contact_messages', 'contributors', 'deposits', 'domain_checks', 'editorial_decisions',
  'email_log', 'email_templates', 'invoices', 'issue_alerts', 'issues', 'journal_settings', 'production_rounds',
  'reference_counters', 'review_assignments', 'review_form_settings', 'review_reports', 'sections', 'site_pages',
  'submission_files', 'submission_notes', 'submission_rounds', 'submissions', 'user_roles',
] as const;

// Global by design: an account and its sign-ins span journals; plans and
// journals are the platform's own.
export const GLOBAL_TABLES = ['users', 'sessions', 'user_tokens', 'schema_migrations', 'plans', 'journals'] as const;
