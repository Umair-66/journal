# Test report: end-to-end walk-through

Date: 2026-11-15. Branch `main`. The walk ran through the browser against the local stack at http://localhost:3000.

## Summary

| | |
|---|---|
| Flows walked | 9 |
| Steps recorded | 103 |
| PASS | 100 |
| FIXED (a real bug was found, fixed, regression-tested and re-walked) | 3 |
| FAIL (still open) | 0 |
| Full test suite | **667 tests in 57 files, all passing** (api 520, web 79, shared 51, db 17) |

## How it was run

- **The stack was not running when the walk started.** Docker Desktop was stopped and nothing was listening on :3000, :4000 or :8025. I started:
  - Docker and `docker compose up -d` (Postgres, Redis, MinIO, Mailpit);
  - `pnpm db:migrate`, with 18 migrations;
  - the api: `RATE_LIMIT_ENABLED=false pnpm --filter @jbi/api dev`;
  - the web app: `pnpm --filter @jbi/web dev`.

  All four still answer 200: web, api `/health` and Mailpit.
- **Rate limiting was off for the api** (`RATE_LIMIT_ENABLED=false`). The walk signs in about 40 times from one IP in a few minutes. With the limiter on, the walk tests the limiter rather than the flows. The limiter has its own api tests in the suite.
- **The publish gate ran with `PUBLISH_GATE_SKIP_DEPOSITS=true`** from `.env`. This setting is refused when `NODE_ENV=production`. It skips the "Crossref deposit confirmed" and "preservation receipt" checks, which cannot pass locally (see below). Every other gate check ran, including the HEC five-research-article minimum, which refused the issue as intended.
- **Browser:** Playwright with Chrome, headless. Each role signs in through `/login` in a fresh browser context. Staff accounts pass TOTP MFA:
  - accounts enrolled during the walk use the secret shown on the enrolment page;
  - other accounts get their code from `pnpm --filter @jbi/api totp --email …`.

  Every email the flows depend on was read from Mailpit, and its link followed: verification, confirmation, invitation, decision, welcome and password set.
- **Accounts:** the seeded beta accounts from `scripts/seed-beta.ts` (password `beta demo passphrase 2026`), plus accounts the walk registered itself.
- **Harness:** [apps/web/walk/](apps/web/walk/), committed as 140de19. Run one flow with `cd apps/web && npx playwright test -c walk/playwright.walk.config.ts walk/NN-*.walk.ts`. The flows share state through `test-screenshots/state.json` and run in order.
- **Results:**
  - Each step appends a line to `test-screenshots/results.jsonl` and saves a full-page screenshot as `test-screenshots/<flow>-NN-<step>.png`.
  - The tables below show the **last** result for each step. Earlier FAILs that came from the harness itself were fixed in the harness and the step re-run; they are not app bugs and are not listed. They were wrong selectors, a typo in an api route name, and Node `fetch` dropping the `Host` header.
  - The screenshots (110 files, 25 MB) are not committed. `state.json` holds the TOTP secrets of local accounts.
- **Data cleanup before the walk:** the database held articles, notices and issues left on the public site by earlier e2e, load-test and demo runs. Cleaning them up exposed bug 1 below.
  - I flagged those runs' users (`@e2e.example`, `@load.example`, `@demo.example`) and their submissions as `is_test`.
  - I ran the fixed `scripts/wipe-beta.ts --confirm`, with the beta seed kept out of the wipe.
  - The public site then showed no test content. The only articles are those the walk itself published.

## Results by flow

### 1. Public site

| # | Step | Result | Screenshot | Note |
|---|---|---|---|---|
| 1 | page / | PASS | [1-public-01-page-.png](test-screenshots/1-public-01-page-.png) |  |
| 2 | page /about | PASS | [1-public-02-page-about.png](test-screenshots/1-public-02-page-about.png) |  |
| 3 | page /about/aims-and-scope | PASS | [1-public-03-page-about-aims-and-scope.png](test-screenshots/1-public-03-page-about-aims-and-scope.png) |  |
| 4 | page /about/editorial-board | PASS | [1-public-04-page-about-editorial-board.png](test-screenshots/1-public-04-page-about-editorial-board.png) |  |
| 5 | page /policies | PASS | [1-public-05-page-policies.png](test-screenshots/1-public-05-page-policies.png) |  |
| 6 | page /announcements | PASS | [1-public-06-page-announcements.png](test-screenshots/1-public-06-page-announcements.png) |  |
| 7 | page /issues | FIXED | [1-public-07-page-issues.png](test-screenshots/1-public-07-page-issues.png) | Test articles from earlier e2e/load/demo runs were public. `wipe-beta` left their notices and the issues they emptied. Fixed in 286d4ed, data cleaned, rerun clean. |
| 8 | page /search?q=wheat | PASS | [1-public-08-page-search-q-wheat.png](test-screenshots/1-public-08-page-search-q-wheat.png) |  |
| 9 | policy list from the api | PASS | [1-public-09-policy-list-from-the-api.png](test-screenshots/1-public-09-policy-list-from-the-api.png) | 13 policies |
| 10 | policy /policies/peer-review | PASS | [1-public-10-policy-policies-peer-review.png](test-screenshots/1-public-10-policy-policies-peer-review.png) |  |
| 11 | policy /policies/publication-ethics | PASS | [1-public-11-policy-policies-publication-ethics.png](test-screenshots/1-public-11-policy-policies-publication-ethics.png) |  |
| 12 | policy /policies/authorship | PASS | [1-public-12-policy-policies-authorship.png](test-screenshots/1-public-12-policy-policies-authorship.png) |  |
| 13 | policy /policies/conflicts-of-interest | PASS | [1-public-13-policy-policies-conflicts-of-interest.png](test-screenshots/1-public-13-policy-policies-conflicts-of-interest.png) |  |
| 14 | policy /policies/plagiarism | PASS | [1-public-14-policy-policies-plagiarism.png](test-screenshots/1-public-14-policy-policies-plagiarism.png) |  |
| 15 | policy /policies/corrections-and-retractions | PASS | [1-public-15-policy-policies-corrections-and-retractions.png](test-screenshots/1-public-15-policy-policies-corrections-and-retractions.png) |  |
| 16 | policy /policies/data-availability | PASS | [1-public-16-policy-policies-data-availability.png](test-screenshots/1-public-16-policy-policies-data-availability.png) |  |
| 17 | policy /policies/generative-ai | PASS | [1-public-17-policy-policies-generative-ai.png](test-screenshots/1-public-17-policy-policies-generative-ai.png) |  |
| 18 | policy /policies/fees | PASS | [1-public-18-policy-policies-fees.png](test-screenshots/1-public-18-policy-policies-fees.png) |  |
| 19 | policy /policies/open-access | PASS | [1-public-19-policy-policies-open-access.png](test-screenshots/1-public-19-policy-policies-open-access.png) |  |
| 20 | policy /policies/complaints-and-appeals | PASS | [1-public-20-policy-policies-complaints-and-appeals.png](test-screenshots/1-public-20-policy-policies-complaints-and-appeals.png) |  |
| 21 | policy /policies/licensing | PASS | [1-public-21-policy-policies-licensing.png](test-screenshots/1-public-21-policy-policies-licensing.png) |  |
| 22 | policy /policies/archiving | PASS | [1-public-22-policy-policies-archiving.png](test-screenshots/1-public-22-policy-policies-archiving.png) |  |
| 23 | contact form submit | PASS | [1-public-23-contact-form-submit.png](test-screenshots/1-public-23-contact-form-submit.png) |  |
| 24 | article page | PASS | [1-public-24-article-page.png](test-screenshots/1-public-24-article-page.png) | jbi.v2949i1.1 |
| 25 | citation_* tags in the raw HTML | PASS | [1-public-25-citation-tags-in-the-raw-html.png](test-screenshots/1-public-25-citation-tags-in-the-raw-html.png) | 12 distinct citation_* tags in <head> |
| 26 | cite: APA, BibTeX, RIS | PASS | [1-public-26-cite-apa-bibtex-ris.png](test-screenshots/1-public-26-cite-apa-bibtex-ris.png) | APA, BibTeX and RIS present |

### 2. Author

| # | Step | Result | Screenshot | Note |
|---|---|---|---|---|
| 1 | register, willing to review | PASS | [2-author-01-register-willing-to-review.png](test-screenshots/2-author-01-register-willing-to-review.png) |  |
| 2 | verify the address from Mailpit | PASS | [2-author-02-verify-the-address-from-mailpit.png](test-screenshots/2-author-02-verify-the-address-from-mailpit.png) |  |
| 3 | sign in | PASS | [2-author-03-sign-in.png](test-screenshots/2-author-03-sign-in.png) |  |
| 4 | submit through the full wizard (docx, figure, 2 ORCID authors, checklist) | PASS | [2-author-04-submit-through-the-full-wizard-docx-figure-2-orcid.png](test-screenshots/2-author-04-submit-through-the-full-wizard-docx-figure-2-orcid.png) | 0aa3dd7e-07c0-4e81-81ca-6b02714c6655 |
| 5 | confirmation email | PASS | [2-author-05-confirmation-email.png](test-screenshots/2-author-05-confirmation-email.png) |  |
| 6 | dashboard lists it, with a timeline | PASS | [2-author-06-dashboard-lists-it-with-a-timeline.png](test-screenshots/2-author-06-dashboard-lists-it-with-a-timeline.png) |  |
| 7 | submit a second manuscript | PASS | [2-author-07-submit-a-second-manuscript.png](test-screenshots/2-author-07-submit-a-second-manuscript.png) | f18a1691-35f4-4ffa-a0ad-5761f43b44be |
| 8 | withdraw the second, with a reason | PASS | [2-author-08-withdraw-the-second-with-a-reason.png](test-screenshots/2-author-08-withdraw-the-second-with-a-reason.png) |  |
| 9 | submit another in its place | PASS | [2-author-09-submit-another-in-its-place.png](test-screenshots/2-author-09-submit-another-in-its-place.png) | f9d9c02b-9a4e-4858-bbb9-044d097bfa68 |

### 3. Editor

| # | Step | Result | Screenshot | Note |
|---|---|---|---|---|
| 1 | sign in with MFA (enrol on first use) | PASS | [3-editor-01-sign-in-with-mfa-enrol-on-first-use-.png](test-screenshots/3-editor-01-sign-in-with-mfa-enrol-on-first-use-.png) |  |
| 2 | screening queue lists the new submission | PASS | [3-editor-02-screening-queue-lists-the-new-submission.png](test-screenshots/3-editor-02-screening-queue-lists-the-new-submission.png) |  |
| 3 | open it; assign the handling editor | PASS | [3-editor-03-open-it-assign-the-handling-editor.png](test-screenshots/3-editor-03-open-it-assign-the-handling-editor.png) |  |
| 4 | screening: similarity, then send to review | PASS | [3-editor-04-screening-similarity-then-send-to-review.png](test-screenshots/3-editor-04-screening-similarity-then-send-to-review.png) | already under review (rerun) |
| 5 | people search: a reviewer by name | PASS | [3-editor-05-people-search-a-reviewer-by-name.png](test-screenshots/3-editor-05-people-search-a-reviewer-by-name.png) |  |
| 6 | invite the existing reviewer | FIXED | [3-editor-06-invite-the-existing-reviewer.png](test-screenshots/3-editor-06-invite-the-existing-reviewer.png) | Two candidates named "Reviewer-01" looked identical in the search. The search now shows each candidate’s email (17c06bb). |
| 7 | invite a new reviewer by email | PASS | [3-editor-07-invite-a-new-reviewer-by-email.png](test-screenshots/3-editor-07-invite-a-new-reviewer-by-email.png) |  |
| 8 | add an internal note | PASS | [3-editor-08-add-an-internal-note.png](test-screenshots/3-editor-08-add-an-internal-note.png) |  |
| 9 | the author cannot see the note (page and api JSON) | PASS | — | note absent from the page and the JSON; screenshot 3-editor-author-view.png |

### 4. Reviewer

| # | Step | Result | Screenshot | Note |
|---|---|---|---|---|
| 1 | accept from the emailed link | PASS | [4-reviewer-01-accept-from-the-emailed-link.png](test-screenshots/4-reviewer-01-accept-from-the-emailed-link.png) | 685e1bd0-2441-4050-ba54-3593406415b0 |
| 2 | no author names or affiliations on the page | PASS | [4-reviewer-02-no-author-names-or-affiliations-on-the-page.png](test-screenshots/4-reviewer-02-no-author-names-or-affiliations-on-the-page.png) |  |
| 3 | no author identity in the api JSON | PASS | [4-reviewer-03-no-author-identity-in-the-api-json.png](test-screenshots/4-reviewer-03-no-author-identity-in-the-api-json.png) | 20 keys, none identifying |
| 4 | only scrubbed, releasable files are listed; the title page is refused | PASS | [4-reviewer-04-only-scrubbed-releasable-files-are-listed-the-titl.png](test-screenshots/4-reviewer-04-only-scrubbed-releasable-files-are-listed-the-titl.png) | 2 files listed (manuscript_anonymised, figure); 1 unreleased; title page 403 |
| 5 | a file withheld until it is scrubbed is refused (403), then served | PASS | [4-reviewer-05-a-file-withheld-until-it-is-scrubbed-is-refused-40.png](test-screenshots/4-reviewer-05-a-file-withheld-until-it-is-scrubbed-is-refused-40.png) | unscrubbed 403, scrubbed 200 |
| 6 | download the manuscript: no author in its document properties | PASS | [4-reviewer-06-download-the-manuscript-no-author-in-its-document-.png](test-screenshots/4-reviewer-06-download-the-manuscript-no-author-in-its-document-.png) | 1129 bytes; docProps/core.xml removed |
| 7 | submit the review: scores, recommendation, attachment | PASS | [4-reviewer-07-submit-the-review-scores-recommendation-attachment.png](test-screenshots/4-reviewer-07-submit-the-review-scores-recommendation-attachment.png) |  |

### 5. Editor decision and revision

| # | Step | Result | Screenshot | Note |
|---|---|---|---|---|
| 1 | the reviewer invited by email sets a password from the emailed link | PASS | [5-decision-01-the-reviewer-invited-by-email-sets-a-password-from.png](test-screenshots/5-decision-01-the-reviewer-invited-by-email-sets-a-password-from.png) |  |
| 2 | the second reviewer accepts and reports | PASS | [5-decision-02-the-second-reviewer-accepts-and-reports.png](test-screenshots/5-decision-02-the-second-reviewer-accepts-and-reports.png) |  |
| 3 | the editor sees both reports, with reviewer names | PASS | [5-decision-03-the-editor-sees-both-reports-with-reviewer-names.png](test-screenshots/5-decision-03-the-editor-sees-both-reports-with-reviewer-names.png) |  |
| 4 | decide: minor revision | PASS | [5-decision-04-decide-minor-revision.png](test-screenshots/5-decision-04-decide-minor-revision.png) |  |
| 5 | the author sees the comments, but no reviewer identity (page and api JSON) | PASS | [5-decision-05-the-author-sees-the-comments-but-no-reviewer-ident.png](test-screenshots/5-decision-05-the-author-sees-the-comments-but-no-reviewer-ident.png) | reviewers shown as "Reviewer 1", "Reviewer 2" |
| 6 | the author uploads tracked and clean copies and a response, and resubmits | PASS | [5-decision-06-the-author-uploads-tracked-and-clean-copies-and-a-.png](test-screenshots/5-decision-06-the-author-uploads-tracked-and-clean-copies-and-a-.png) |  |
| 7 | round two: both reviewers are re-invited and recommend acceptance | PASS | — |  |
| 8 | the editor re-checks similarity and accepts | PASS | [5-decision-08-the-editor-re-checks-similarity-and-accepts.png](test-screenshots/5-decision-08-the-editor-re-checks-similarity-and-accepts.png) |  |
| 9 | the author is told, and sees "Accepted" | PASS | [5-decision-09-the-author-is-told-and-sees-accepted-.png](test-screenshots/5-decision-09-the-author-is-told-and-sees-accepted-.png) |  |

### 6. Production and publication

| # | Step | Result | Screenshot | Note |
|---|---|---|---|---|
| 1 | start production | PASS | [6-publish-01-start-production.png](test-screenshots/6-publish-01-start-production.png) |  |
| 2 | upload the copyedit | PASS | [6-publish-02-upload-the-copyedit.png](test-screenshots/6-publish-02-upload-the-copyedit.png) |  |
| 3 | the author approves the copyedit | PASS | [6-publish-03-the-author-approves-the-copyedit.png](test-screenshots/6-publish-03-the-author-approves-the-copyedit.png) |  |
| 4 | start proofreading; upload the proof | PASS | [6-publish-04-start-proofreading-upload-the-proof.png](test-screenshots/6-publish-04-start-proofreading-upload-the-proof.png) |  |
| 5 | the author approves the proof | PASS | [6-publish-05-the-author-approves-the-proof.png](test-screenshots/6-publish-05-the-author-approves-the-proof.png) |  |
| 6 | the editor signs off; the galley goes public | PASS | [6-publish-06-the-editor-signs-off-the-galley-goes-public.png](test-screenshots/6-publish-06-the-editor-signs-off-the-galley-goes-public.png) |  |
| 7 | the admin creates an issue | PASS | [6-publish-07-the-admin-creates-an-issue.png](test-screenshots/6-publish-07-the-admin-creates-an-issue.png) |  |
| 8 | add the accepted article; its DOI is minted | PASS | [6-publish-08-add-the-accepted-article-its-doi-is-minted.png](test-screenshots/6-publish-08-add-the-accepted-article-its-doi-is-minted.png) | 10.XXXXX/jbi.v2949i1.1 |
| 9 | publishing with one research article is refused with a clear message | PASS | [6-publish-01-publishing-with-one-research-article-is-refused-wi.png](test-screenshots/6-publish-01-publishing-with-one-research-article-is-refused-wi.png) | The issue has 1 research article(s); at least 5 are required (HEC). An administrator may override with a justification. |
| 10 | fill the issue to five research articles | PASS | [6-publish-02-fill-the-issue-to-five-research-articles.png](test-screenshots/6-publish-02-fill-the-issue-to-five-research-articles.png) |  |
| 11 | publish the issue | PASS | [6-publish-03-publish-the-issue.png](test-screenshots/6-publish-03-publish-the-issue.png) |  |
| 12 | the article page is live, with its DOI (placeholder prefix) | PASS | [6-publish-04-the-article-page-is-live-with-its-doi-placeholder-.png](test-screenshots/6-publish-04-the-article-page-is-live-with-its-doi-placeholder-.png) | 10.XXXXX/jbi.v2949i1.1 |
| 13 | OAI-PMH returns it | PASS | [6-publish-05-oai-pmh-returns-it.png](test-screenshots/6-publish-05-oai-pmh-returns-it.png) |  |
| 14 | the DOAJ export includes it | PASS | [6-publish-06-the-doaj-export-includes-it.png](test-screenshots/6-publish-06-the-doaj-export-includes-it.png) | 5 articles in the export |
| 15 | the in-house cap is checked and reported | PASS | [6-publish-07-the-in-house-cap-is-checked-and-reported.png](test-screenshots/6-publish-07-the-in-house-cap-is-checked-and-reported.png) | In-house articles at most 10% of the calendar year HEC Pass 2026: 0 of 6 accepted (0.0%). |

### 7. Journal administration

| # | Step | Result | Screenshot | Note |
|---|---|---|---|---|
| 1 | suspend a user; they can no longer sign in | PASS | [7-admin-01-suspend-a-user-they-can-no-longer-sign-in.png](test-screenshots/7-admin-01-suspend-a-user-they-can-no-longer-sign-in.png) | sign-in refused (401) while suspended; reactivated afterwards |
| 2 | suspend an article: it vanishes from the public site | PASS | [7-admin-02-suspend-an-article-it-vanishes-from-the-public-sit.png](test-screenshots/7-admin-02-suspend-an-article-it-vanishes-from-the-public-sit.png) | jbi.v2949i1.2: 404 while suspended, 200 reinstated |
| 3 | close submissions: the wizard is blocked, then reopen | PASS | [7-admin-03-close-submissions-the-wizard-is-blocked-then-reope.png](test-screenshots/7-admin-03-close-submissions-the-wizard-is-blocked-then-reope.png) | wizard shows closed; POST /submissions 403; reopened (screenshot 7-admin-submissions-closed.png) |
| 4 | add a board member and reorder | PASS | [7-admin-04-add-a-board-member-and-reorder.png](test-screenshots/7-admin-04-add-a-board-member-and-reorder.png) |  |
| 5 | post an announcement; it is public | PASS | [7-admin-05-post-an-announcement-it-is-public.png](test-screenshots/7-admin-05-post-an-announcement-it-is-public.png) |  |
| 6 | contact inbox: mark the reader’s message handled | PASS | [7-admin-06-contact-inbox-mark-the-reader-s-message-handled.png](test-screenshots/7-admin-06-contact-inbox-mark-the-reader-s-message-handled.png) |  |
| 7 | manual article entry (back-content) in the browser | PASS | [7-admin-07-manual-article-entry-back-content-in-the-browser.png](test-screenshots/7-admin-07-manual-article-entry-back-content-in-the-browser.png) |  |
| 8 | a section editor is not offered the HEC export (EiC and Journal Managers only) | FIXED | [7-admin-08-a-section-editor-is-not-offered-the-hec-export-eic.png](test-screenshots/7-admin-08-a-section-editor-is-not-offered-the-hec-export-eic.png) | The HEC export link was shown to section editors, who then got a 403. It is now shown to the EiC and Journal Managers only (ea877a9). no link; api 403 |
| 9 | HEC audit export downloads as a PDF (Editor-in-Chief) | PASS | [7-admin-09-hec-audit-export-downloads-as-a-pdf-editor-in-chie.png](test-screenshots/7-admin-09-hec-audit-export-downloads-as-a-pdf-editor-in-chie.png) | attachment; filename="JBI-2026-0135-audit.pdf", 33991 bytes |

### 8. Platform (multi-journal)

| # | Step | Result | Screenshot | Note |
|---|---|---|---|---|
| 1 | sign in at /platform with passphrase and TOTP | PASS | [8-platform-01-sign-in-at-platform-with-passphrase-and-totp.png](test-screenshots/8-platform-01-sign-in-at-platform-with-passphrase-and-totp.png) |  |
| 2 | create a third journal | PASS | [8-platform-02-create-a-third-journal.png](test-screenshots/8-platform-02-create-a-third-journal.png) |  |
| 3 | give it its own domain (and see the DNS record to create) | PASS | [8-platform-03-give-it-its-own-domain-and-see-the-dns-record-to-c.png](test-screenshots/8-platform-03-give-it-its-own-domain-and-see-the-dns-record-to-c.png) |  |
| 4 | the owner sets a password from the welcome mail | PASS | [8-platform-04-the-owner-sets-a-password-from-the-welcome-mail.png](test-screenshots/8-platform-04-the-owner-sets-a-password-from-the-welcome-mail.png) |  |
| 5 | the owner signs in on the journal’s own domain; setup checklist | PASS | [8-platform-05-the-owner-signs-in-on-the-journal-s-own-domain-set.png](test-screenshots/8-platform-05-the-owner-signs-in-on-the-journal-s-own-domain-set.png) |  |
| 6 | the owner adds its subject areas | PASS | [8-platform-06-the-owner-adds-its-subject-areas.png](test-screenshots/8-platform-06-the-owner-adds-its-subject-areas.png) | sections: Soil biology, Soil chemistry |
| 7 | its public site opens by its own host, with its own name | PASS | [8-platform-07-its-public-site-opens-by-its-own-host-with-its-own.png](test-screenshots/8-platform-07-its-public-site-opens-by-its-own-host-with-its-own.png) |  |
| 8 | isolation: JBI’s article and submission are invisible on it (pages and api) | PASS | [8-platform-08-isolation-jbi-s-article-and-submission-are-invisib.png](test-screenshots/8-platform-08-isolation-jbi-s-article-and-submission-are-invisib.png) | article 404, api 404 by Host, search empty, OAI without JBI records, submission 404, list empty, JBI admin 401 on its host |
| 9 | billing page in manual mode; the owner changes plan | PASS | [8-platform-09-billing-page-in-manual-mode-the-owner-changes-plan.png](test-screenshots/8-platform-09-billing-page-in-manual-mode-the-owner-changes-plan.png) |  |
| 10 | /start: self-service sign-up | PASS | [8-platform-10--start-self-service-sign-up.png](test-screenshots/8-platform-10--start-self-service-sign-up.png) |  |
| 11 | /start: the emailed link sets a password and lands in its /admin | PASS | [8-platform-11--start-the-emailed-link-sets-a-password-and-lands-.png](test-screenshots/8-platform-11--start-the-emailed-link-sets-a-password-and-lands-.png) |  |

### 9. Security spot checks

| # | Step | Result | Screenshot | Note |
|---|---|---|---|---|
| 1 | an author on editor and admin pages is turned away | PASS | [9-security-01-an-author-on-editor-and-admin-pages-is-turned-away.png](test-screenshots/9-security-01-an-author-on-editor-and-admin-pages-is-turned-away.png) | /editorial/submissions/0aa3dd7e-07c0-4e81-81ca-6b02714c6655 → /forbidden; /editorial → /forbidden; /admin → /forbidden; /admin/users → /forbidden; /production → /forbidden; /platform → /forbidden |
| 2 | an author on editor and admin api routes gets 403 | PASS | [9-security-02-an-author-on-editor-and-admin-api-routes-gets-403.png](test-screenshots/9-security-02-an-author-on-editor-and-admin-api-routes-gets-403.png) | GET /editorial/queue 403; GET /editorial/submissions/0aa3dd7e-07c0-4e81-81ca-6b02714c6655 403; POST /editorial/submissions/0aa3dd7e-07c0-4e81-81ca-6b02714c6655/notes 403; POST /editorial/submissions/0aa3dd7e-07c0-4e81-81ca-6b02714c6655/decisions 403; GET /editorial/submissions/0aa3dd7e-07c0-4e81-81ca-6b02714c6655/audit-export.pdf 403; GET /admin/users 403; POST /admin/issues/1df05208-6d92-4b76-8089-249a87621946/publish 403; GET /platform/journals 403 |
| 3 | an author cannot reach another author’s submission | PASS | [9-security-03-an-author-cannot-reach-another-author-s-submission.png](test-screenshots/9-security-03-an-author-cannot-reach-another-author-s-submission.png) | GET /submissions/<seed author's> 403 |
| 4 | a reviewer cannot open another reviewer’s assignment | PASS | [9-security-04-a-reviewer-cannot-open-another-reviewer-s-assignme.png](test-screenshots/9-security-04-a-reviewer-cannot-open-another-reviewer-s-assignme.png) | api 403; page → /forbidden |
| 5 | a reviewer cannot reach the editor’s view or the author’s view | PASS | [9-security-05-a-reviewer-cannot-reach-the-editor-s-view-or-the-a.png](test-screenshots/9-security-05-a-reviewer-cannot-reach-the-editor-s-view-or-the-a.png) |  |
| 6 | only UUIDs (or public slugs) in workflow URLs | PASS | [9-security-06-only-uuids-or-public-slugs-in-workflow-urls.png](test-screenshots/9-security-06-only-uuids-or-public-slugs-in-workflow-urls.png) | submission, review and issue ids are v4 UUIDs; 38 links checked; /submissions/1 → 400 |
| 7 | audit_events refuses UPDATE and DELETE in the database | PASS | — | UPDATE and DELETE both rejected: "audit_events is append-only" |
| 8 | signed out, workflow api routes answer 401 | PASS | — |  |

## What I fixed

Each fix has a regression test, and its flow was walked again after the fix.

1. **`wipe-beta` left test articles' notices and emptied issues public** (286d4ed).
   - Bug: `scripts/wipe-beta.ts` deleted test articles but not:
     - the notices attached to them, such as corrections and expressions of concern with no submission;
     - the issues the deletion left empty, which stayed published as empty issues on `/issues`.
   - Fix: the script now deletes both, along with those issues' alerts.
   - Test: "removes a test article’s notices and the issue it leaves empty" in [apps/api/test/beta-scripts.spec.ts](apps/api/test/beta-scripts.spec.ts).
2. **Reviewer search could not tell same-named reviewers apart** (17c06bb).
   - Bug: the editor's "Find a reviewer" search listed two "Reviewer-01" candidates that looked identical, so the editor could not tell which person they were inviting.
   - Fix: each candidate now shows their email.
   - Test: an assertion in [apps/web/e2e/lifecycle.e2e.ts](apps/web/e2e/lifecycle.e2e.ts).
3. **The HEC audit export link was shown to section editors, who then got a 403** (ea877a9).
   - Bug: the api restricts the export to the Editor-in-Chief and Journal Managers, but the submission page showed the link to every editor.
   - Fix: the link now renders only for those two roles.
   - Test: "shows the HEC export link to the Editor-in-Chief only" in [apps/web/test/workflow-1r-pages.test.tsx](apps/web/test/workflow-1r-pages.test.tsx).

Not a bug, but a gap the walk exposed: **per-journal branding is limited to the name and a short-code badge.** A journal on the platform cannot set a logo or colours. Flow 8 confirms that the third journal shows its own name and nothing of JBI's. Whether logo and colour settings are wanted is for you to decide; I did not add them.

## What cannot be tested locally

| What | Why | What was tested instead |
|---|---|---|
| Crossref production deposit | CLAUDE.md forbids production deposits outside production, and there is no DOI prefix yet (`10.XXXXX`). Sandbox credentials are empty in `.env`. | DOI minting (`10.XXXXX/jbi.v2949i1.1`) and the deposit XML are covered by the api suite. The publish gate's "deposit confirmed" check was skipped by the dev setting. |
| DOAJ upload | Forbidden outside production, and the journal is not yet listed in DOAJ. | The DOAJ export was generated and checked: it contains the 5 published articles. |
| Preservation deposit (e.g. PKP PN, Portico) | Forbidden outside production. A receipt comes only from the real service. | The "preservation receipt" gate check was skipped by the dev setting; the gate logic is unit-tested. |
| Real email delivery | All mail goes to Mailpit. Real delivery depends on the production SMTP relay, the sender domain's SPF, DKIM and DMARC, and recipients' spam filters. | Every flow's email was read from Mailpit and its link followed. The api suite covers retries and failure handling. |
| Real payments (Stripe) | No Stripe keys locally, and live charges must not be made from dev. The platform runs billing in manual mode. | Flow 8 changed a journal's plan in manual mode. The api suite tests Stripe webhook handling with signed payloads (paid, failed, rejected unsigned), in `apps/api/test/billing.spec.ts`. |
| A journal's own domain and TLS | Needs public DNS and Caddy issuing a certificate. | Chrome mapped the test domain to 127.0.0.1. Host routing, isolation and sign-in on that domain were walked over plain HTTP. |
| Google Scholar indexing | Needs a public site that Scholar's crawler visits. | The raw server HTML of the article page carries 12 distinct `citation_*` tags. |
| Similarity check service | The editor runs iThenticate or another tool outside the platform and records the result. | Recording, and re-checking at the revision stage, were walked in flows 3 and 5. |
| Rate limiting under the walk | It was turned off so the walk could sign in repeatedly. | Covered by the api suite. |

## Full test suite

`INFRA_TESTS=1 pnpm test` (shared build, then `pnpm -r test` with the real Postgres, Redis and MinIO tests on):

| Package | Files | Tests |
|---|---|---|
| apps/api | 36 | 520 passed |
| apps/web | 11 | 79 passed |
| packages/shared | 9 | 51 passed |
| packages/db | 1 | 17 passed |
| **Total** | **57** | **667 passed, 0 failed** |

The Playwright e2e suite (`pnpm --filter @jbi/web test:e2e`) was not run again. It writes its own data into the shared dev database, and this walk replaces it here.

## Data the walk left behind

Everything is in the local database only. Each item is either published walk test data or a leftover from a harness run that failed and was re-run.

- The `jbi` journal:
  - one published issue with 5 articles;
  - extra walk submissions, including an unpublished duplicate "study 1" (JBI-2026-0138);
  - board members and announcements marked "Walk".
- Extra journals: `soil-walk-*`, `signup-*` and `dbg-*`.

`scripts/wipe-beta.ts` does not cover the walk's journals or its own registered accounts. Remove them by hand, or reset the dev database, when you no longer need them.
