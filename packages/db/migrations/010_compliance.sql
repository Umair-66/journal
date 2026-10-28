-- Phase 4: the self-audit page and the nightly compliance job.
-- An alert stays open until the condition clears; the job resolves it then.
-- At most one open alert per kind and article.

CREATE TABLE compliance_alerts (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  kind        text NOT NULL CHECK (kind IN ('publish_gate_drift', 'preservation_missing', 'doaj_missing')),
  article_id  uuid NOT NULL REFERENCES articles(id),
  detail      text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz
);

CREATE UNIQUE INDEX compliance_alerts_open_idx ON compliance_alerts (kind, article_id) WHERE resolved_at IS NULL;

-- DOAJ absence alerts start once the journal is accepted into DOAJ and
-- uploads are possible (DELIVERY_PLAN Phase 4, month 12+).
INSERT INTO journal_settings (key, value) VALUES ('doaj_accepted', '0');
