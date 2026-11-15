-- Deployment on Vercel: a journal's own domain is attached to the Vercel
-- project through Vercel's API (DOMAIN_PROVIDER=vercel), or served by Caddy
-- on this server (DOMAIN_PROVIDER=caddy, as before). Each check keeps which
-- provider made it, the DNS records the journal's owner must create (Vercel's
-- TXT verification challenge and its A/CNAME routing record), and the reason
-- the domain is not ready yet. Additive: existing checks were Caddy's.

ALTER TABLE domain_checks
  ADD COLUMN provider text NOT NULL DEFAULT 'caddy' CHECK (provider IN ('caddy', 'vercel')),
  ADD COLUMN records  jsonb NOT NULL DEFAULT '[]'::jsonb CHECK (jsonb_typeof(records) = 'array'),
  ADD COLUMN message  text;
