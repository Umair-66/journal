-- Phase 2a — public portal.
-- Site pages (policies and static pages, editable as markdown from the admin
-- portal), journal settings (placeholders until real values arrive), the
-- published-article model extended for notices and search, and the board.

-- ------------------------------------------------------------ settings

-- Key/value settings edited from the admin portal. Values that the
-- requirements leave open stay as placeholders (CLAUDE.md: never invent an
-- ISSN, publisher name or address).
CREATE TABLE journal_settings (
  key         text PRIMARY KEY,
  value       jsonb NOT NULL,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  uuid REFERENCES users(id)
);

INSERT INTO journal_settings (key, value) VALUES
  ('issn_online',       '"0000-0000"'),
  ('issn_print',        '"0000-0000"'),
  ('publisher_name',    '"[Publisher name]"'),
  ('publisher_street',  '"[Street address]"'),
  ('publisher_city',    '"[City]"'),
  ('publisher_country', '"Pakistan"'),
  ('contact_email',     '"[Contact email]"'),
  ('funding_source',    '"[Funding source — to be stated by the Editor-in-Chief]"');

-- ------------------------------------------------------------ pages

CREATE TABLE site_pages (
  slug          text PRIMARY KEY CHECK (slug ~ '^[a-z0-9-]+$'),
  kind          text NOT NULL CHECK (kind IN ('policy', 'page')),
  title         text NOT NULL,
  body_markdown text NOT NULL,
  sort_order    int NOT NULL DEFAULT 0,
  updated_at    timestamptz NOT NULL DEFAULT now(),
  updated_by    uuid REFERENCES users(id)
);

INSERT INTO site_pages (slug, kind, title, sort_order, body_markdown) VALUES
('aims-and-scope', 'page', 'Aims and scope', 1, $md$
*Agriome — Journal of Agricultural Biosciences* is a peer-reviewed, fully open-access journal for agriculture and plant science, published from Pakistan. It publishes original research on crops and the plants that feed them — their genetics, breeding, physiology, nutrition, protection and post-harvest biology — where the work asks a clear biological question and answers it with adequate replication.

Any crop species is considered. Model species are considered where the findings transfer to a cultivated crop.

## Sections

The journal has seven sections, each handled by a section editor with a doctorate in the field. The scope of each is listed below.

## Out of scope

Animal science, veterinary medicine, fisheries, forestry economics, agricultural marketing, food processing engineering, and purely socioeconomic studies of farming systems. Also: descriptive surveys and single-location trials with no biological question.

## Publishing model

- Quarterly: March, June, September and December, with accepted articles published online first.
- Fully open access with no embargo, under the Creative Commons Attribution 4.0 licence (CC BY 4.0). Authors keep their copyright.
- No submission fee, no article processing charge, no page or colour charge, and no charge to readers.
- Double-anonymous peer review by at least two independent reviewers.
$md$),

('author-guidelines', 'page', 'Author guidelines', 2, $md$
> [DRAFT — needs EiC approval]

## Before you submit

Agriome reviews manuscripts double-anonymously: reviewers do not learn who the authors are, and authors do not learn who the reviewers are. Your submission must support that.

- **Anonymised main manuscript.** No author names, affiliations, acknowledgements or funding details in the main file.
- **Separate title page** with every author's name, affiliation, ORCID iD and email, the acknowledgements and the funding statement. Reviewers never see it.
- **Line numbers** throughout the main manuscript.
- **Remove identifying document properties** (File → Info → Inspect Document in Word). Agriome also strips document properties automatically on upload, but comments and tracked changes must be removed by you.
- **Cite your own earlier work in the third person** — "previous work [12] showed…", not "our previous work [12]".
- **ORCID iD for every author.** Submissions without one cannot be completed.

## Article types

See [article types and word limits](/for-authors/article-types). Abstracts are always in English, whatever the language of the full text.

## Declarations

Every submission includes a cover letter and statements on conflicts of interest, funding, data availability, ethics approval, biosafety approval and the use of generative AI. Write "None" or "Not applicable" where so — every statement is published with the article.

## Data

Sequence data must be deposited in NCBI, ENA or DDBJ, with accession numbers in the manuscript, before acceptance.

## After acceptance

Accepted manuscripts are copyedited and typeset. You will be asked to approve the copyedited text and to sign off the proof. Articles are published online first, with a DOI, and then placed in an issue.

## Checklist

The [submission checklist](/for-authors/submission-checklist) lists what you confirm when you submit.
$md$),

('peer-review', 'policy', 'Peer review policy', 1, $md$
> [DRAFT — needs EiC approval]

Agriome uses **double-anonymous peer review**: reviewers are not told who the authors are, and authors are not told who the reviewers are. Only the handling editor sees both.

1. **Screening.** An editor checks scope, completeness and similarity (see the [plagiarism policy](/policies/plagiarism)). Manuscripts that fail screening are declined without review.
2. **Review.** At least **two** independent reviewers assess each manuscript. Reviewers are asked to respond to an invitation within 7 days and to submit their report within 21 days of accepting.
3. **Decision.** The editor decides — accept, minor revision, major revision or reject — on the basis of the reports. A decision after review always rests on at least two reports.
4. **Revision.** Revised manuscripts normally return to the same reviewers.

Reviewers declare conflicts of interest and decline where one exists. Reviewers from the same institution as an author, or who have co-authored with an author in the last three years, are not invited.

Reviewer reports are kept for at least five years.
$md$),

('publication-ethics', 'policy', 'Publication ethics', 2, $md$
> [DRAFT — needs EiC approval]

Agriome follows the **COPE Core Practices**. Allegations of misconduct — fabrication, falsification, plagiarism, duplicate publication, authorship disputes, undisclosed conflicts, citation manipulation — are handled using the COPE flowcharts.

## Manuscripts by editors

A manuscript submitted by an editor or editorial board member is handled entirely by an unrelated editor with full independent authority. The author has no access to the review record. Such papers are limited to 10% of the articles published in a calendar year.

## Reviewer conduct

Reviewers keep manuscripts confidential, decline when they have a conflict of interest, do not request citations to their own work as a condition of acceptance, and report suspected misconduct to the editor — never to the author. Reviewers must not upload manuscripts to generative AI tools.
$md$),

('authorship', 'policy', 'Authorship', 3, $md$
> [DRAFT — needs EiC approval]

Every listed author must meet all four **ICMJE criteria**: substantial contribution to the work; drafting or critically revising it; approving the final version; and agreeing to be accountable for it.

- An **ORCID iD** is mandatory for every author.
- **Gift, guest and ghost authorship** are treated as misconduct.
- Every listed author is notified by the journal when a manuscript is submitted.
- Changes to the author list after submission require a signed statement from every author, old and new.
$md$),

('conflicts-of-interest', 'policy', 'Conflicts of interest', 4, $md$
> [DRAFT — needs EiC approval]

Every published article carries a conflict of interest declaration, including where there is nothing to declare.

Authors declare financial and non-financial interests that could be seen to influence the work. **Relationships with seed and agrochemical companies are named explicitly** — funding, employment, consultancy, shares, patents and material transfer agreements.

Reviewers and editors declare conflicts and step aside where one exists.
$md$),

('plagiarism', 'policy', 'Plagiarism and similarity', 5, $md$
> [DRAFT — needs EiC approval]

Every manuscript is screened for similarity **on receipt and again before acceptance**.

- The total similarity index must be **below 19%**, and **no single source above 5%**, excluding references and standard methods phrasing.
- Manuscripts over either threshold are not sent for review.
- Text recycled from the authors' own published work counts toward the index.

Plagiarism found after publication is handled under the [corrections and retractions policy](/policies/corrections-and-retractions).
$md$),

('corrections-and-retractions', 'policy', 'Corrections, retractions and expressions of concern', 6, $md$
> [DRAFT — needs EiC approval]

The scholarly record is permanent. Agriome does not delete or silently change a published article.

- A **correction** fixes an error that does not undermine the findings.
- A **retraction** withdraws an article whose findings are unreliable, or that involved misconduct.
- An **expression of concern** alerts readers while an investigation is under way.

In every case **the original article stays online**, clearly marked, and a **separate notice with its own DOI** is published and linked to it in both directions.
$md$),

('data-availability', 'policy', 'Data availability', 7, $md$
> [DRAFT — needs EiC approval]

Every article includes a **data availability statement**.

**Sequence data** must be deposited in NCBI, ENA or DDBJ, with accession numbers in the manuscript, **before acceptance**. Other data supporting the findings should be deposited in a public repository or made available on reasonable request, as the statement explains.
$md$),

('generative-ai', 'policy', 'Generative AI', 8, $md$
> [DRAFT — needs EiC approval]

- Generative AI tools **cannot be authors**.
- Authors **declare** any use of generative AI in writing, analysis or figures, and remain responsible for the content.
- Reviewers and editors **must not upload manuscripts** to generative AI tools; doing so breaches confidentiality.
$md$),

('fees', 'policy', 'Fees and funding', 9, $md$
> [DRAFT — needs EiC approval]

Agriome charges **no submission fee, no article processing charge, no page charge and no colour charge**. Reading is free.

**Funding for the journal's operating costs:** [Funding source — to be stated by the Editor-in-Chief].
$md$),

('complaints-and-appeals', 'policy', 'Complaints and appeals', 10, $md$
> [DRAFT — needs EiC approval]

An author may **appeal** a decision to the Editor-in-Chief **within 30 days**, in writing, on specific grounds — for example a factual error in a review, or a conflict of interest not declared. Appeals are considered by an editor not involved in the original decision.

Complaints about the journal's processes are addressed to the Editor-in-Chief through the [contact page](/about/contact). If a complaint cannot be resolved, it may be referred to COPE.
$md$),

('licensing', 'policy', 'Licensing and copyright', 11, $md$
> [DRAFT — needs EiC approval]

Articles are published under the **Creative Commons Attribution 4.0 International licence (CC BY 4.0)**. Anyone may share and adapt the work for any purpose, provided the original article is cited.

**Authors retain copyright** and grant the journal the right to publish the work first.
$md$),

('archiving', 'policy', 'Archiving and preservation', 12, $md$
> [DRAFT — needs EiC approval]

Every article receives a DOI that is intended to resolve permanently. Published content is deposited with a long-term digital preservation service ([Preservation provider — Portico or CLOCKSS, to be contracted]) so that it remains available if the journal ceases to publish.

Metadata is openly harvestable through the journal's OAI-PMH interface.
$md$);

-- ------------------------------------------------- editorial board

-- Only people who have consented in writing appear on the public board
-- (REQUIREMENTS.md §11). Degrees are shown (DOAJ checks them).
ALTER TABLE users ADD COLUMN board_listed_at timestamptz;
ALTER TABLE users ADD COLUMN degrees text;

-- -------------------------------------------- issues and articles

ALTER TABLE issues ADD COLUMN public_id uuid NOT NULL DEFAULT gen_random_uuid();
CREATE UNIQUE INDEX issues_public_id_idx ON issues(public_id);

CREATE TYPE article_kind AS ENUM ('article', 'correction', 'retraction', 'expression_of_concern');

-- Notices (corrections, retractions, expressions of concern) are articles in
-- their own right — citable, with their own DOI — but have no submission.
-- A DOI is minted when the article is placed in an issue, so it is null
-- during production; the publish gate requires it.
ALTER TABLE articles ALTER COLUMN submission_id DROP NOT NULL;
ALTER TABLE articles ALTER COLUMN doi DROP NOT NULL;
ALTER TABLE articles ADD COLUMN kind article_kind NOT NULL DEFAULT 'article';
ALTER TABLE articles ADD COLUMN related_article_id uuid REFERENCES articles(id);
ALTER TABLE articles ADD COLUMN title text;            -- notices only; articles use the submission's
ALTER TABLE articles ADD COLUMN notice_text text;      -- notices only
ALTER TABLE articles ADD COLUMN retracted_at timestamptz;
ALTER TABLE articles ADD COLUMN concern_at timestamptz;
ALTER TABLE articles ADD COLUMN issue_position int;
ALTER TABLE articles ADD COLUMN search_vector tsvector;
ALTER TABLE articles ADD CONSTRAINT article_kind_shape CHECK (
  (kind = 'article' AND submission_id IS NOT NULL)
  OR (kind <> 'article' AND related_article_id IS NOT NULL AND title IS NOT NULL AND notice_text IS NOT NULL)
);

CREATE INDEX articles_search_idx ON articles USING gin (search_vector);
CREATE INDEX articles_related_idx ON articles(related_article_id);

-- Full-text document for an article: title and author names weigh most,
-- then keywords, then the abstract (or the notice text).
CREATE OR REPLACE FUNCTION refresh_article_search(target uuid) RETURNS void AS $$
  UPDATE articles a SET search_vector =
      setweight(to_tsvector('english', coalesce(a.title, s.title, '')), 'A')
   || setweight(to_tsvector('simple', coalesce((
        SELECT string_agg(c.given_name || ' ' || c.family_name, ' ')
          FROM contributors c WHERE c.submission_id = a.submission_id), '')), 'A')
   || setweight(to_tsvector('english', coalesce(array_to_string(s.keywords, ' '), '')), 'B')
   || setweight(to_tsvector('english', coalesce(s.abstract, a.notice_text, '')), 'C')
    FROM articles a2 LEFT JOIN submissions s ON s.id = a2.submission_id
   WHERE a.id = target AND a2.id = a.id;
$$ LANGUAGE sql;

-- ------------------------------------------------- article types

-- REQUIREMENTS.md §2.4 (signed off). The article_type enum fixes which types
-- exist; this table holds what the admin portal may adjust about each.
CREATE TABLE article_type_settings (
  article_type    article_type PRIMARY KEY,
  label           text NOT NULL,
  min_words       int,
  max_words       int,
  abstract_words  int NOT NULL CHECK (abstract_words > 0),
  notes           text,
  sort_order      int NOT NULL DEFAULT 0,
  updated_at      timestamptz NOT NULL DEFAULT now(),
  updated_by      uuid REFERENCES users(id)
);

INSERT INTO article_type_settings (article_type, label, min_words, max_words, abstract_words, notes, sort_order) VALUES
  ('research_article',    'Research article',    4000, 7000,  250, 'Structured abstract. Clear hypothesis, adequate replication.', 1),
  ('short_communication', 'Short communication', NULL, 2500,  150, 'At most 3 display items.', 2),
  ('review',              'Review',              6000, 10000, 250, 'Critical synthesis. Contact the editor before submitting.', 3),
  ('methods_paper',       'Methods paper',       3000, 5000,  200, 'A new technique with validation data.', 4),
  ('data_note',           'Data note',           NULL, 2000,  150, 'Describes a deposited dataset.', 5);
