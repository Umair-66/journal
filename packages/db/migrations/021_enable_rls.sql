-- Row-level security on every table in the public schema, with no policies.
--
-- Supabase exposes the public schema through its REST api (PostgREST) to
-- the anon and authenticated roles, which hold default grants on every
-- table there. With RLS enabled and no policy, those roles see no rows and
-- can change none: the Security Advisor's "RLS Disabled in Public" is
-- answered, and nothing of the journal is readable through Supabase's api.
--
-- The api is unaffected: it connects as the tables' owner, and Postgres
-- does not apply RLS to a table's owner (nor to superusers or roles with
-- BYPASSRLS, as Supabase's postgres and service_role are). FORCE ROW LEVEL
-- SECURITY is deliberately not used: it would apply RLS to the owner too.
--
-- Idempotent (tables that already have RLS are skipped) and plain Postgres,
-- so the same on the local stack and in CI. schema_migrations, made by the
-- runner, is included. A table the migrating role does not own is reported
-- and skipped rather than failing the migration. Tables added by later
-- migrations must enable RLS themselves: apps/api/test/rls.spec.ts fails
-- while any table in public lacks it.

DO $$
DECLARE
  t record;
BEGIN
  FOR t IN
    SELECT c.relname, pg_has_role(c.relowner, 'USAGE') AS owned
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public'
       AND c.relkind IN ('r', 'p')
       AND NOT c.relrowsecurity
     ORDER BY c.relname
  LOOP
    IF t.owned THEN
      EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t.relname);
    ELSE
      RAISE NOTICE 'row-level security not enabled on public.% (not owned by %)', t.relname, current_user;
    END IF;
  END LOOP;
END
$$;
