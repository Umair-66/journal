-- Phase 9 — multi-journal platform.
--
-- One installation hosts many journals. Each journal owns its sections,
-- submissions, articles, issues, board, pages, settings, templates and audit
-- trail; users are global, and a user's roles are held per journal.
--
--   1. plans and journals; JBI is the first journal
--   2. journal_id on every table that holds journal data, backfilled to JBI
--   3. keys that were unique for the one journal become unique per journal
--   4. every foreign key between two journal tables also matches journal_id,
--      so a row can never point into another journal
--   5. billing, invoices and domain checks
--
-- The backfill is done with a column default, not an UPDATE: Postgres fills
-- the existing rows from the default without rewriting them, so the
-- append-only trigger on audit_events is never asked to allow an UPDATE. The
-- default is dropped straight after, so every new row must name its journal.

-- ------------------------------------------------------------------ 1. plans
CREATE TABLE plans (
  code                    text PRIMARY KEY CHECK (code ~ '^[a-z][a-z0-9-]{1,30}$'),
  name                    text NOT NULL,
  -- Whole cents, USD.
  monthly_price           integer NOT NULL CHECK (monthly_price >= 0),
  yearly_price            integer NOT NULL CHECK (yearly_price >= 0),
  -- null: no limit.
  max_articles_per_year   integer CHECK (max_articles_per_year > 0),
  max_users               integer CHECK (max_users > 0),
  -- Stripe Price ids. Null until the prices exist in Stripe; Checkout is
  -- refused for an interval with no price.
  stripe_price_monthly    text,
  stripe_price_yearly     text,
  active                  boolean NOT NULL DEFAULT true,
  sort_order              integer NOT NULL DEFAULT 0
);

-- Prices are placeholders for Uzair to set before any journal is billed
-- (DECISIONS D-320). Limits are what each plan is sized for.
INSERT INTO plans (code, name, monthly_price, yearly_price, max_articles_per_year, max_users, sort_order) VALUES
  ('starter',  'Starter',  4900, 49000,   40,  150, 1),
  ('standard', 'Standard', 14900, 149000, 150,  600, 2),
  ('society',  'Society',  39900, 399000, NULL, NULL, 3);

-- --------------------------------------------------------------- journals
CREATE TYPE journal_status AS ENUM ('trial', 'active', 'suspended', 'cancelled');

CREATE TABLE journals (
  id                      uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                    text NOT NULL UNIQUE CHECK (slug ~ '^[a-z][a-z0-9-]{1,40}$'),
  name                    text NOT NULL CHECK (length(name) BETWEEN 3 AND 200),
  -- Prefix of the human reference, e.g. JBI in JBI-2026-0001.
  short_code              text NOT NULL UNIQUE CHECK (short_code ~ '^[A-Z][A-Z0-9]{1,9}$'),
  primary_domain          text NOT NULL UNIQUE CHECK (primary_domain = lower(primary_domain)),
  extra_domains           text[] NOT NULL DEFAULT '{}',
  status                  journal_status NOT NULL DEFAULT 'trial',
  plan                    text REFERENCES plans(code),
  owner_user_id           uuid REFERENCES users(id),
  created_at              timestamptz NOT NULL DEFAULT now(),
  trial_ends_at           timestamptz,
  -- Why a suspended journal is suspended: non_payment, trial_expired, manual.
  suspended_reason        text CHECK (suspended_reason IN ('non_payment', 'trial_expired', 'manual')),
  suspended_at            timestamptz,
  cancelled_at            timestamptz,
  -- Billing (Stripe). All null in manual billing mode.
  billing_interval        text CHECK (billing_interval IN ('monthly', 'yearly')),
  stripe_customer_id      text UNIQUE,
  stripe_subscription_id  text UNIQUE,
  -- Start of the grace period after a failed payment; cleared when an
  -- invoice is paid. Seven days later the journal is suspended.
  payment_failed_at       timestamptz,
  CHECK (status <> 'suspended' OR suspended_reason IS NOT NULL),
  CHECK (status <> 'cancelled' OR cancelled_at IS NOT NULL)
);

-- A domain belongs to one journal only, whether as its primary domain or an
-- extra one: tenant resolution by Host must be unambiguous.
CREATE FUNCTION journals_domains_unique() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
  d text;
BEGIN
  IF EXISTS (SELECT 1 FROM unnest(NEW.extra_domains) AS x WHERE x <> lower(x)) THEN
    RAISE EXCEPTION 'domains are stored in lower case' USING ERRCODE = '23514';
  END IF;
  IF NEW.primary_domain = ANY (NEW.extra_domains) THEN
    RAISE EXCEPTION 'domain % is listed twice for journal %', NEW.primary_domain, NEW.slug USING ERRCODE = '23505';
  END IF;
  IF (SELECT count(*) FROM unnest(NEW.extra_domains)) <> (SELECT count(DISTINCT x) FROM unnest(NEW.extra_domains) AS x) THEN
    RAISE EXCEPTION 'journal % lists an extra domain twice', NEW.slug USING ERRCODE = '23505';
  END IF;
  FOREACH d IN ARRAY array_prepend(NEW.primary_domain, NEW.extra_domains) LOOP
    IF EXISTS (SELECT 1 FROM journals j
                WHERE j.id <> NEW.id AND (j.primary_domain = d OR d = ANY (j.extra_domains))) THEN
      RAISE EXCEPTION 'domain % already belongs to another journal', d USING ERRCODE = '23505';
    END IF;
  END LOOP;
  RETURN NEW;
END $$;

CREATE TRIGGER journals_domains_unique BEFORE INSERT OR UPDATE OF primary_domain, extra_domains ON journals
  FOR EACH ROW EXECUTE FUNCTION journals_domains_unique();

CREATE INDEX journals_extra_domains_idx ON journals USING gin (extra_domains);
CREATE INDEX journals_status_idx ON journals (status);

-- JBI, the founding journal. Not billed: active, no plan, no owner account
-- (its Journal Managers run it). Its domain stays agriome.org (D-280).
INSERT INTO journals (slug, name, short_code, primary_domain, status)
VALUES ('jbi', 'Journal of Bioscience Integration', 'JBI', 'agriome.org', 'active');

-- -------------------------------------------- 2. journal_id on every table
-- Global, and so not listed: users, sessions, user_tokens (an account and
-- its sign-ins span journals), schema_migrations, plans, journals.
DO $$
DECLARE
  jbi uuid := (SELECT id FROM journals WHERE slug = 'jbi');
  t text;
BEGIN
  FOREACH t IN ARRAY ARRAY[
    'announcements', 'article_type_settings', 'articles', 'audit_events', 'board_members',
    'compliance_alerts', 'contact_messages', 'contributors', 'deposits', 'editorial_decisions',
    'email_log', 'email_templates', 'issue_alerts', 'issues', 'journal_settings',
    'production_rounds', 'reference_counters', 'review_assignments', 'review_form_settings',
    'review_reports', 'sections', 'site_pages', 'submission_files', 'submission_notes',
    'submission_rounds', 'submissions', 'user_roles'
  ] LOOP
    EXECUTE format('ALTER TABLE %I ADD COLUMN journal_id uuid NOT NULL DEFAULT %L REFERENCES journals(id)', t, jbi);
    EXECUTE format('ALTER TABLE %I ALTER COLUMN journal_id DROP DEFAULT', t);
    EXECUTE format('CREATE INDEX %I ON %I (journal_id)', t || '_journal_id_idx', t);
  END LOOP;
END $$;

-- A platform admin holds that role on no journal; every other role is held
-- on exactly one.
ALTER TABLE user_roles ALTER COLUMN journal_id DROP NOT NULL;
ALTER TABLE user_roles ADD CONSTRAINT user_roles_journal_scope
  CHECK ((role = 'platform_admin') = (journal_id IS NULL));

-- Every audit event belongs to a journal, except a sign-in or a platform
-- action made on the platform's own domain, where there is none.
ALTER TABLE audit_events ALTER COLUMN journal_id DROP NOT NULL;
ALTER TABLE audit_events ADD CONSTRAINT audit_events_journal_scope
  CHECK (journal_id IS NOT NULL OR action LIKE 'auth.%' OR action LIKE 'platform.%');

-- ---------------------------------------- 3. uniqueness becomes per journal
ALTER TABLE article_type_settings DROP CONSTRAINT article_type_settings_pkey,
  ADD PRIMARY KEY (journal_id, article_type);
ALTER TABLE email_templates DROP CONSTRAINT email_templates_pkey,
  ADD PRIMARY KEY (journal_id, key);
ALTER TABLE journal_settings DROP CONSTRAINT journal_settings_pkey,
  ADD PRIMARY KEY (journal_id, key);
ALTER TABLE reference_counters DROP CONSTRAINT reference_counters_pkey,
  ADD PRIMARY KEY (journal_id, year);
ALTER TABLE review_form_settings DROP CONSTRAINT review_form_settings_pkey,
  ADD PRIMARY KEY (journal_id, field);
ALTER TABLE site_pages DROP CONSTRAINT site_pages_pkey,
  ADD PRIMARY KEY (journal_id, slug);

ALTER TABLE sections DROP CONSTRAINT sections_slug_key,
  ADD CONSTRAINT sections_journal_slug_key UNIQUE (journal_id, slug);
ALTER TABLE articles DROP CONSTRAINT articles_slug_key,
  ADD CONSTRAINT articles_journal_slug_key UNIQUE (journal_id, slug);
ALTER TABLE issues DROP CONSTRAINT issues_volume_number_key,
  ADD CONSTRAINT issues_journal_volume_number_key UNIQUE (journal_id, volume, number);

ALTER TABLE user_roles DROP CONSTRAINT user_roles_user_id_role_section_id_key;
DROP INDEX user_roles_journal_wide_unique;
CREATE UNIQUE INDEX user_roles_section_unique ON user_roles (journal_id, user_id, role, section_id)
  WHERE section_id IS NOT NULL;
CREATE UNIQUE INDEX user_roles_journal_wide_unique ON user_roles (journal_id, user_id, role)
  WHERE section_id IS NULL AND journal_id IS NOT NULL;
CREATE UNIQUE INDEX user_roles_platform_unique ON user_roles (user_id)
  WHERE role = 'platform_admin';

-- --------------------------- 4. foreign keys stay inside their own journal
-- For every single-column foreign key from one journal table to another, a
-- second, composite key (journal_id, column) → (journal_id, referenced) is
-- added beside it. A submission in one journal cannot name another
-- journal's section; a review cannot hang off another journal's round.
DO $$
DECLARE
  fk record;
  parent_key text;
BEGIN
  FOR fk IN
    SELECT c.conrelid::regclass::text AS child, a.attname AS col,
           c.confrelid::regclass::text AS parent, ra.attname AS refcol
      FROM pg_constraint c
      JOIN pg_attribute a  ON a.attrelid = c.conrelid  AND a.attnum = c.conkey[1]
      JOIN pg_attribute ra ON ra.attrelid = c.confrelid AND ra.attnum = c.confkey[1]
     WHERE c.contype = 'f'
       AND array_length(c.conkey, 1) = 1
       AND c.confrelid <> 'journals'::regclass
       AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.conrelid  AND x.attname = 'journal_id' AND NOT x.attisdropped)
       AND EXISTS (SELECT 1 FROM pg_attribute x WHERE x.attrelid = c.confrelid AND x.attname = 'journal_id' AND NOT x.attisdropped)
     ORDER BY 1, 2
  LOOP
    parent_key := fk.parent || '_journal_' || fk.refcol || '_key';
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = parent_key) THEN
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I UNIQUE (journal_id, %I)', fk.parent, parent_key, fk.refcol);
    END IF;
    EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I FOREIGN KEY (journal_id, %I) REFERENCES %I (journal_id, %I)',
                   fk.child, fk.child || '_' || fk.col || '_same_journal', fk.col, fk.parent, fk.refcol);
  END LOOP;
END $$;

-- --------------------------------------------------- 5. billing and domains
CREATE TABLE invoices (
  id                  uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  journal_id          uuid NOT NULL REFERENCES journals(id),
  stripe_invoice_id   text UNIQUE,
  amount_cents        integer NOT NULL CHECK (amount_cents >= 0),
  currency            text NOT NULL DEFAULT 'usd',
  status              text NOT NULL CHECK (status IN ('paid', 'open', 'failed', 'void')),
  period_start        timestamptz,
  period_end          timestamptz,
  hosted_invoice_url  text,
  paid_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX invoices_journal_id_idx ON invoices (journal_id, created_at DESC);

-- Stripe delivers each webhook at least once: an event id seen before is
-- acknowledged and not applied again.
CREATE TABLE billing_events (
  stripe_event_id  text PRIMARY KEY,
  journal_id       uuid NOT NULL REFERENCES journals(id),
  type             text NOT NULL,
  received_at      timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX billing_events_journal_id_idx ON billing_events (journal_id);

-- The last DNS check of each domain: does its A record point at us?
CREATE TABLE domain_checks (
  journal_id   uuid NOT NULL REFERENCES journals(id),
  domain       text NOT NULL,
  checked_at   timestamptz NOT NULL DEFAULT now(),
  expected     text[] NOT NULL,
  resolved     text[] NOT NULL,
  ok           boolean NOT NULL,
  PRIMARY KEY (journal_id, domain)
);
