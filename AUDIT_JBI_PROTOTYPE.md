# Audit: Dr Chachar's JBI prototype vs the Agriome plan

**Date:** 2026-10-29
**Audited:** `JBI-Platform.zip` (112 files: NestJS API, Next.js 14 web, Postgres schema, Caddy deploy) and `Journal_of_Bioscience_Integration.html` (demo preview shell)
**Against:** `REQUIREMENTS.md`, `DELIVERY_PLAN.md`, the Phase 1–5 build in `d:\Journal`

---

## 0. The headline

This is not a mockup. It is a complete, deployable journal platform with the same architecture as ours — NestJS, Next.js, Postgres, Caddy — built independently to the same requirements. It has **no tests, no MFA, no file-metadata scrubbing, no enforced gates and no compliance interfaces**, but it has a finished public site, a working editorial workflow, and several features ours does not.

More importantly, it carries **editorial decisions that change the requirements**:

| Decision | Our plan | The prototype |
|---|---|---|
| Journal name | Agriome — Journal of Agricultural Biosciences | **Journal of Bioscience Integration (JBI)** |
| Scope | 7 sections, agriculture and plant science only | **9 subject areas** spanning agriculture, molecular biology, microbiology, environment, AI/bioinformatics, **biomedical science and public health** |
| Article types | 5 | **10** — adds systematic review, brief report, data/protocol, perspective, **case report**, editorial |
| Review model | Double-blind | **Single-anonymised** — reviewers don't see authors; authors don't see reviewers; editors see both |
| Access model | Fully open access, no fees | **Undecided** — "may consider subscription, open access, or a combination"; fees page says "to be confirmed" |
| Licence | CC BY 4.0, author retains copyright | **Undecided** — "per publishing route" |
| Board structure | Editorial board + separate advisory board | **8 role groups**: EiC, Deputy, Associate, Section, Board Member, Statistical Advisor, Ethics Advisor, Managing Editor |

Every one of these was `[DRAFTED]` in our requirements — proposed by me, never confirmed by him. **This prototype is his confirmation, and it disagrees with four of the drafts.** The name, scope, access model and review model all changed.

---

## 1. Functionality comparison

### 1.1 Already in our plan and built — no change

| Feature | Ours | Prototype | Verdict |
|---|---|---|---|
| Register, login, verify email, reset password | ✓ (Argon2id) | ✓ (bcrypt) | Keep ours |
| Author submission wizard with files | ✓ 5-step | ✓ 6-step | Keep ours; adopt their checklist text |
| ORCID per author | ✓ mandatory | ✓ optional | Keep ours (mandatory) |
| Screening queue | ✓ | ✓ | Same |
| Reviewer invite, accept, decline, cancel | ✓ | ✓ | Same |
| Review form with author/editor comment split | ✓ 5 scored fields + 2 text | ✓ 2 text + recommendation | **Keep ours** — scored fields are what HEC auditors read |
| Decisions, revision rounds | ✓ | ✓ 5 decisions incl. desk reject | Same |
| Audit log | ✓ append-only, DB trigger | ✓ plain table | Keep ours |
| Public site, policy pages at distinct URLs | ✓ | ✓ | Same, but **content must change** (§2) |
| Scholar `citation_*` tags | ✓ with fixture test | ✓ untested | Keep ours |
| Admin: users, suspend, roles | ✓ | ✓ | Same |
| Publish gate | ✓ 8 checks, throws | ✗ only "status = accepted" | Keep ours |
| Issue gate (≥5 articles) | ✓ | ✗ | Keep ours |
| In-house cap | ✓ | ✗ | Keep ours |
| OAI-PMH, Crossref, DOAJ, preservation | ✓ against mocks | ✗ | Keep ours |
| MFA for editors | ✓ | ✗ | Keep ours |
| Docx metadata scrubber | ✓ | ✗ | Keep ours |
| Serializer isolation tests, 403 guard tests | ✓ | ✗ (0 test files) | Keep ours |
| Backup/restore scripts | ✓ | ✓ | Same |

### 1.2 In the prototype, NOT in our plan — adopt

| Feature | What it is | Where it goes |
|---|---|---|
| **Site settings panel** | Admin toggles: submissions open/closed, fees page visible/hidden, site-wide notice banner, journal info (ISSN, publisher, email, frequency) editable without a deploy | Phase 2 admin — new item |
| **Board member management** | Add/edit/reorder/hide board members with photo, bio, country, expertise, role group. Separate from user accounts | Phase 2 admin — new item. Replaces our "renders from users with editorial roles" |
| **Announcements / Journal updates** | Admin-posted news items shown on a public page | Phase 2 — new item |
| **Contact form with inbox** | Public contact form → `contact_messages` table → admin inbox with handled/unhandled | Phase 2 — new item |
| **Editor "people" search** | Search registered users by role and name for invitation; shows active review load | Phase 1c — enhancement to reviewer search |
| **Invite reviewer by email** | Editor types an email; account created, invitation sent | Phase 1c — new item |
| **Handling editor assignment** | Explicit assign step before review; separate from section-scoped roles | Phase 1c — new item |
| **Internal editor notes** | Notes on a submission visible to editors only, in the timeline | Phase 1d — new item |
| **Submission timeline** | Author-facing event history: submitted, editor assigned, under review, decision | Phase 1d — new item |
| **Author withdraw** | Author can withdraw a submission before decision | Phase 1b — new item |
| **Review attachments** | Reviewer uploads an annotated file with their report | Phase 1d — new item |
| **Revised tracked + clean files** | Two file kinds for revisions | Phase 1d — file kind enum change |
| **"Willing to review" flag** | Checkbox at registration and in account settings; feeds reviewer search | Phase 1a — new item |
| **Article manual entry** | Admin can add a published article directly (for back-content or editorials) | Phase 3 — new item |
| **Article suspend** | Hide a published article from public view without deletion | Phase 2 admin — maps to our hard-block |
| **Cite this article** | APA/BibTeX/RIS export on article page | Phase 2 public — new item |
| **Saved articles** | Reader bookmarks (client-side) | Phase 2 public — optional, low value |
| **Expertise field on user** | Free text; drives reviewer matching | Phase 1a — enhancement to `reviewing_interests` |
| **Role groups on board** | 8 groups instead of 2 boards | Phase 2 — replaces board model |

### 1.3 In our plan, NOT in the prototype — keep

Everything in §1.1 marked "keep ours," plus: section-scoped editor permissions, COI check on assignment, similarity threshold gate, reminder scheduler, issue countdown, self-audit page, in-house tracking, retraction/correction flow, HEC audit export, DOI minting, galley stage, copyedit/proof stages.

None of these are negotiable — they are what makes the journal recognisable by HEC and DOAJ. The prototype omits them because it was built to show the website, not to pass an audit.

---

## 2. Requirement changes — these need Dr Chachar to confirm in writing

The prototype implies these, but implies is not the same as decides. **Each needs a one-line yes/no from him before the plan is locked.**

| # | Change | Why it matters |
|---|---|---|
| R1 | **Name: Journal of Bioscience Integration, not Agriome** | Domain, ISSN application, Crossref prefix, every policy page, the brand. Must verify `jbi` / `biosciences integration` on ISSN Portal, DOAJ, Scopus list — same checks we did for Agriome |
| R2 | **Scope: 9 subject areas incl. biomedical, clinical, public health** | Biomedical scope triggers HEC's medical-journal rules (FCPS/FRCS on board), ICMJE requirements, clinical trial registration, CARE guidelines for case reports, and DOAJ's extra case-report criteria. Also makes Scopus CSAB scope review harder — "integrative" reads as catch-all unless the section editors are strong |
| R3 | **Review model: single-anonymised, not double-blind** | Simpler — no docx scrubbing needed on the author→reviewer side, but **reviewer identity still must be hidden from authors**. Our isolation tests still apply in one direction. Scrubber becomes optional |
| R4 | **Access model: undecided** | DOAJ requires fully OA. HEC Y category does not. If subscription or hybrid, the whole DOAJ track is off and the DOAJ export is dead code. **This is the biggest open decision.** |
| R5 | **Licence: undecided** | Follows from R4 |
| R6 | **Fees: undecided** | Follows from R4. Our "no fees" was a credibility position for a new journal; his page leaves APCs open |
| R7 | **10 article types incl. case reports and editorials** | Case reports need consent policy and CARE; editorials count against the in-house cap |
| R8 | **Board: 8 role groups** | HEC still requires editorial and advisory boards to be separate entities. Map: EiC/Deputy/Associate/Section/Board Member = editorial board; Statistical Advisor + Ethics Advisor = advisory board. Managing Editor is staff. Confirm this mapping |
| R9 | **Review form: scored fields or free text?** | His has recommendation + two text boxes. Ours has five 1–5 scores plus two text boxes. Recommend ours — HEC asks for reviewer reports and structured ones audit better. He needs to agree |

---

## 3. What to do with the prototype code

**Do not merge it.** The architectures match but the codebases don't — different schema, different auth, no tests, no gates. Merging would mean reconciling two schemas and losing the test suite.

**Do port from it**, selectively:

- All public-page **content** — aims and scope, ethics, submission guidelines, article types, peer-review policy. His text is better and more complete than our drafts, and it's his, which means it's approved.
- The **brand assets** in `apps/web/public/brand/` — logos, emblem, favicon, if R1 is confirmed.
- The **subject-area taxonomy** in `lib/constants.ts` — nine areas with eight sub-topics each.
- The **submission checklist** text — nine items, clearer than ours.
- The **decision letter templates** if any exist in the editor module.
- The **UI structure** of the editor manuscript page as a reference — assign → invite → decide → publish is a good flow.

Keep his zip in the repo under `reference/jbi-prototype/` so Claude Code can read it when porting.

---

## 4. Impact on completed work

Phases 0–5 are built. What this changes:

| Phase | Impact | Effort |
|---|---|---|
| 0 | Name changes → domain, ISSN application restart. The `[DRAFTED]` sign-offs are now answered, mostly differently | None in code |
| 1a | Add `wants_review`, `expertise`, `title` to users. Registration gets the "willing to review" checkbox | Small |
| 1b | Add withdraw. Add article types. Add subject areas. Checklist text | Small |
| 1c | Add handling-editor assignment, invite-by-email, people search with load | Medium |
| 1d | Add internal notes, timeline, review attachments, revised tracked/clean kinds. If R3 confirmed, scrubber becomes optional (keep it anyway — it's done) | Medium |
| 2 | **Largest change.** Replace all policy content. Add settings panel, board management, announcements, contact inbox, cite export. Board page renders from `board_members`, not users. If R4 is "hybrid", the open-access page changes substantially | Large |
| 3 | Add manual article entry. Add article suspend (we have hard-block; rename). Editorials count against in-house cap | Small |
| 4 | DOAJ export is **conditional on R4**. Scholar tags unchanged. OAI unchanged | None unless R4 = subscription |
| 5 | Tests for all new items | Medium |

**Net: roughly one more autonomous run of the same size as the Phase 4–5 run.** No rework of gates, compliance or isolation. The investment is intact.

---

## 5. Recommendation

1. **Send Dr Chachar the nine R-items as a yes/no list.** Not the whole audit — just the table in §2. He built the prototype to say what he wants; this is confirming we read it right.
2. **R4 first.** Access model decides whether DOAJ is in or out, whether fees exist, and what the licence is. Everything else can proceed in parallel.
3. **Rename only after R1 is confirmed and the ISSN/DOAJ/Scopus checks are clean.** A rename is a find-and-replace; a second rename is a mess.
4. **Keep double-blind capable.** Even if R3 says single-anonymised, leave the scrubber and the author→reviewer isolation in place behind a setting. It costs nothing and HEC's higher categories may want it later.
5. **Port his content, not his code.**
