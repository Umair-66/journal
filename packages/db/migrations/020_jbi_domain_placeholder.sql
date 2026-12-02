-- JBI's seeded primary domain becomes a placeholder until the real one is
-- set. 018 seeded the journal on agriome.org; the deployment guide
-- (deploy/DEPLOY_VERCEL.md, step 6) has the operator add JBI's real domain
-- in Platform → Journals → jbi → Domains, verify it and make it primary.
-- scripts/preflight.ts fails while an open journal's primary domain is still
-- under a reserved name such as .example.
--
-- Only the seeded value is replaced: a database where JBI's domain has
-- already been changed is left alone. The check for the old domain goes
-- with it (domain_checks is keyed by journal and domain).

DELETE FROM domain_checks
 WHERE domain = 'agriome.org'
   AND journal_id = (SELECT id FROM journals WHERE slug = 'jbi' AND primary_domain = 'agriome.org');

UPDATE journals SET primary_domain = 'jbi.example'
 WHERE slug = 'jbi' AND primary_domain = 'agriome.org';
