-- Phase 4: deposits with Crossref, DOAJ and the preservation service.
-- One row per article and target, updated as the deposit progresses; every
-- change is also written to audit_events by the service.

CREATE TYPE deposit_target AS ENUM ('crossref', 'doaj', 'preservation');
CREATE TYPE deposit_status AS ENUM ('pending', 'submitted', 'succeeded', 'failed');

CREATE TABLE deposits (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  article_id      uuid NOT NULL REFERENCES articles(id),
  target          deposit_target NOT NULL,
  status          deposit_status NOT NULL DEFAULT 'pending',
  -- Crossref: the doi_batch_id of the latest submission.
  batch_id        text,
  -- Preservation: the provider's receipt.
  receipt_id      text,
  attempts        int NOT NULL DEFAULT 0,
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  message         text,
  submitted_at    timestamptz,
  confirmed_at    timestamptz,
  -- Crossref: doi.org answered 302 to the article page.
  doi_resolved_at timestamptz,
  alerted_at      timestamptz,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  UNIQUE (article_id, target)
);

CREATE INDEX deposits_due_idx ON deposits (next_attempt_at) WHERE status IN ('pending', 'submitted');
