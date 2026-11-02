-- Phase 9 — multi-journal platform.
--
-- The platform owner's role. It is held with no journal: a platform admin
-- sees every journal. Added here and used in 018, because Postgres refuses a
-- new enum value in the transaction that added it (see 014).
ALTER TYPE role_name ADD VALUE 'platform_admin';
