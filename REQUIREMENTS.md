# Agriome — Journal Requirements

**Project:** Agriome, *Journal of Agricultural Biosciences*
**Editor-in-Chief:** Dr Zaid Chachar
**Platform:** OJS 3.3 LTS
**Status:** Pre-launch. Nothing registered, nothing published.
**Date:** October 2026

---

## 0. Provenance

This document contains three kinds of content, and the difference matters.

**[STATED]** — asked for directly. Build to these.

**[DRAFTED]** — written as a proposal, not yet confirmed by Dr Chachar. Reasonable and conventional, but his to approve or change. Confirm before configuring.

**[REQUIRED]** — set by HEC, DOAJ, Crossref or the ISSN Centre, from their published rules. Not negotiable by anyone.

**[OPEN]** — not yet decided or not yet done.

---

## 1. What is being built

**[STATED]** A peer-reviewed academic journal for agriculture and plant science, published from Pakistan. Covering plant, crop, breeding, genetics and related fields.

Not a writing tool and not a SaaS product. Scientists write their papers elsewhere. By the time a manuscript reaches Agriome it is finished. The journal judges whether it should be published, and then publishes it. Agriome is the destination — accepted papers appear on `agriome.org` and go nowhere else afterwards.

Three parties, three jobs:

| Party | Job |
|---|---|
| **Author** | Writes the paper. Submits it. Does any revisions themselves. |
| **Reviewer** | Two outside scientists per paper. Unpaid volunteers. Judge whether the science is sound. Write reports. |
| **Editor (Dr Chachar)** | Picks the reviewers, reads their reports, decides accept / revise / reject. Does not edit the paper and does not review it himself. |

### 1.1 Purpose

Editor-in-Chief of a recognised journal is a career asset in academia: standing in the field, a network, a seat on the gatekeeping side. HEC also provides seed funding — **[REQUIRED]** up to Rs 250,000 for Category Y, up to Rs 450,000 for Category X, up to Rs 700,000 for Category W, for a maximum of two years.

### 1.2 What determines success

Authors do not choose journals by user interface. They choose by whether publishing there counts for their promotion, whether the paper will be found, and whether review will be competent. That is indexing, metadata correctness, and board credibility.

**Target milestones:** HEC Category Y by year 2 · DOAJ after 12 months of publishing · Scopus around year 4.

---

## 2. Editorial model

### 2.1 Name

**[STATED]** Requirements given for the title: short, smart, original, not copied from an existing journal, covering agriculture and plant/crop/breeding/genetics across multiple fields, in a "Journal of X and Y" shape.

**[STATED]** `Journal of Agriculture and Biotechnology` was rejected after a search showed a crowded title family already using it — NL Journal of Agriculture and Biotechnology (ISSN 3048-9679), East African Journal of Agriculture and Biotechnology (2707-4293 / 2707-4307), Point Journal of Agriculture and Biotechnology Research (2467-8805), plus Agricultural Biotechnology Journal (Iran) and Chinese Journal of Agricultural Biotechnology (1479-2362 / 1479-2370).

**[DRAFTED]** `Agriome — Journal of Agricultural Biosciences`. A search found no existing journal using Agriome. Masthead lockup always `AGRIOME — Journal of Agricultural Biosciences`, never the bare word.

> **[OPEN]** Name requires verification against portal.issn.org, IPNI (that it is not a living plant genus), DOAJ, the Scopus source list and the WoS Master Journal List before the domain is bought.

### 2.2 Model

| Attribute | Value | Source |
|---|---|---|
| Frequency | Quarterly — March, June, September, December | [DRAFTED] |
| Access | Fully open access, no embargo | [DRAFTED] |
| Licence | CC BY 4.0, authors retain copyright | [DRAFTED] |
| Author fees | None — no submission fee, no APC, no page or colour charge | [DRAFTED] |
| Reader fees | None | [DRAFTED] |
| Review type | Double-blind (double-anonymous) | [DRAFTED] |
| Reviewers per manuscript | Minimum 2 | [REQUIRED] |
| Review period | 21 days | [DRAFTED] |
| Target first decision | 30 days | [DRAFTED] |
| Language | English; titles and abstracts in English regardless of full-text language | [REQUIRED] |

### 2.3 Sections

**[DRAFTED]** Seven subject sections, each with a section editor holding a doctorate in that field.

| Section | Scope |
|---|---|
| Crop genetics and genomics | GWAS, QTL mapping, gene cloning, transcriptomics, epigenetic regulation, population and comparative genomics |
| Plant breeding and germplasm | Selection methodology, hybrid and inbred development, genomic and marker-assisted selection, genetic resources, variety evaluation |
| Crop physiology and stress biology | Drought, salinity, heat, cold, waterlogging; photosynthesis, source–sink relations, growth analysis, yield formation |
| Plant nutrition and soil science | Nutrient acquisition and use efficiency, micronutrient biofortification, biostimulants, soil fertility, rhizosphere biology |
| Agricultural biotechnology | Genome editing, transformation, tissue culture, molecular markers, biosafety |
| Plant protection | Host resistance, pathology, entomology, nematology, integrated management with a genetic, molecular or physiological basis |
| Horticulture and post-harvest biology | Fruit and vegetable quality traits, ripening, senescence, storage physiology, post-harvest loss |

Any crop species considered. Model species considered where findings transfer to a cultivated crop.

**Out of scope:** animal science, veterinary medicine, fisheries, forestry economics, agricultural marketing, food processing engineering, purely socioeconomic studies of farming systems. Also: descriptive surveys and single-location trials with no biological question.

**[REQUIRED]** Scopus CSAB rejects journals whose scope reads as a catch-all. Named sections with named section editors is what makes a broad scope defensible.

### 2.4 Article types

**[DRAFTED]**

| Type | Length | Abstract | Notes |
|---|---|---|---|
| Research article | 4,000–7,000 words | 250 words, structured | Clear hypothesis, adequate replication |
| Short communication | ≤2,500 words | 150 words | Max 3 display items |
| Review | 6,000–10,000 words | 250 words | Critical synthesis; contact editor first |
| Methods paper | 3,000–5,000 words | 200 words | New technique with validation data |
| Data note | ≤2,000 words | 150 words | Describes a deposited dataset |

---

## 3. Functional requirements

| # | Requirement |
|---|---|
| F1 | Author account registration; submission with manuscript file, separate title page, figures, metadata, ORCID for every author, section and article type selection |
| F2 | Submission checklist; cover letter; conflict of interest, funding, data availability and ethics/biosafety statements |
| F3 | Editorial screening queue — scope, quality, completeness, similarity check — with desk-reject or send-for-review |
| F4 | Reviewer search by field of expertise, invitation, acceptance/decline tracking, reassignment when a reviewer drops out |
| F5 | Assignment of ≥2 independent reviewers per manuscript |
| F6 | Identity isolation in both directions (§4) |
| F7 | Structured review form with author-visible and editor-only fields kept separate |
| F8 | Decision workflow — accept / minor revision / major revision / reject — with revision rounds looping back to review |
| F9 | Full audit trail of every round, report, decision and date; reviewer reports retained ≥5 years and producible for HEC audit |
| F10 | Role-based access: section editors see only their own section; authors see only their own submissions; reviewers see only assigned manuscripts |
| F11 | Self-registration for Author and Reader roles only; Reviewer and all editorial roles granted by a Journal Manager |
| F12 | Transactional email: invitations, reminders before and after due date, decisions, password reset |
| F13 | Copyediting, proofing and production stages |
| F14 | Issue assembly, scheduling and publication; online-first publication so acceptance is not delayed by the issue calendar |
| F15 | DOI assignment and registration |
| F16 | Public site: masthead, aims and scope, editorial board, policies, issue archive, article pages with PDFs, search |
| F17 | In-house publication tracking against the 10% annual cap (§5.3) |
| F18 | Editorial metrics: turnaround times, acceptance rate, reviewer response rate |
| F19 | JATS XML production from accepted manuscripts |

### 3.1 Reviewer recruitment

Reviewers do not arrive on their own. The editor searches for scientists in the relevant field and invites each one. Many decline or never reply — roughly five invitations to secure two reviewers.

**This chasing is the majority of an editor's daily work, not the deciding.** F4 and F12 carry more operational weight than their position suggests.

**[DRAFTED]** Target reviewer pool before opening submissions: 60–100 people. Two per manuscript across roughly 24 manuscripts a year, with about half of invitations declined.

---

## 4. Identity isolation

Double-blind means the author never learns who reviewed the paper, and the reviewer never learns who wrote it. The editor sits between them and is the only party who sees both sides.

Hiding the name on screen is roughly 20% of the problem. The leaks that actually occur:

- **File metadata** — a .docx carrying the author's name in its document properties
- **Email headers** — a reply-to address exposing a reviewer
- **Guessable URLs** — sequential manuscript IDs permitting enumeration
- **Self-identifying text** — "our previous work [12]" in the manuscript body
- **Acknowledgements** left in the anonymised file

Author guidelines must require: anonymised main manuscript, separate title page, line numbers, identifying metadata removed from the file before upload, and "previous work [12]" phrasing.

Consequence of failure: breach of confidentiality for authors who trusted the journal. Reputationally unrecoverable.

---

## 5. Compliance and recognition

Everything in this section is **[REQUIRED]** — from published rules, not opinion.

### 5.1 There is no licence

No body grants permission to start a journal. No certificate, no approval, no exam. Anyone may start one legally. This is why thousands of fake journals exist.

Recognition is earned *after* publishing, not granted *before* starting. Nothing blocks the launch; without recognition, no scientist will submit.

### 5.2 Legal ownership — the gating step

Under HEC's Journals and Publications Policy 2024, the journal must be owned by a university/DAI, an R&D organisation, or a **registered non-profit academic society with a research mandate**, where "registered" means registered with **SECP** or the **Registrar of Societies**. Registration with any other body is not accepted.

**Recommended route:** SECP Section 42 company (association not for profit). Name reservation → Section 42 licence → incorporation via SECP eServices. **2–4 months.** Nationally valid and stronger for later DOAJ and Scopus credibility.

Alternative: provincial Registrar of Societies (Societies Registration Act 1860) — cheaper and faster, but only considered if the journal is registered under a unique name and ISSN with no duplication of title or ISSN in any other district.

Also required: FBR NTN, bank account in the society's name, and a memorandum of association explicitly listing "publication of scholarly research journals" as an object.

> **[OPEN] Not yet registered.** Nothing downstream — HEC, DOAJ, the publisher fields on the site — is possible without it. Must run in parallel with everything else.

### 5.3 HEC requirements

- Minimum **five original research articles per issue**, in the preceding calendar year
- At least **two review reports per article**, retained on file and producible on request
- Published **on schedule, every time** — a missed issue is the most common reason a new journal fails recognition
- Article titles and abstracts in English regardless of full-text language
- ISSNs clearly displayed, separately for print and electronic
- Editorial board and advisory board must be **separate entities** — no person on both
- Editorial board members must hold PhDs in the relevant field (or FCPS/FRCS/MCPS for medical journals)
- An online submission and review system (OJS, ScholarOne or equivalent) is expected; for the higher Scopus-linked category an OJS-type system for submission, acceptance, rejection and peer review is a stated requirement
- **Self-institutional publication and publication by editors or editorial board members is not allowed for the higher categories.** In-house submissions capped at 10% of articles published per calendar year
- Journals on the DOAJ removed list or the ABDC removed list are not considered; the CABELL predatory list is also screened
- Application via the **HEC RGMS portal** (`research.hec.gov.pk`) during the annual open call, online only, with a processing fee. The 2026 call closed 4 December 2025, so calls typically open in autumn
- Recognition runs on a calendar-year basis — re-apply annually
- Categories W, X, Y. W and X require Web of Science or Scopus indexing. **Y is the realistic entry point**

### 5.4 Machine interfaces

These have no user interface, use old specifications, and **fail silently**. They are the part most likely to kill the journal.

| Interface | Purpose | Consequence of error |
|---|---|---|
| **OAI-PMH** | Spec-conformant XML endpoint for harvesting | Not harvestable; invisible to indexers |
| **Crossref deposit XML** | DOI registration | DOIs don't register; citations don't resolve |
| **Google Scholar `citation_*` tags** | Exact meta tags in the page head | Silently not indexed. No error. Discovered ~6 months later |
| **DOAJ metadata + site checkpoints** | ~50 separate checks on the site itself | Rejected. HEC screens DOAJ removal lists |
| **PKP PN / LOCKSS** | Permanent preservation deposit | DOAJ rejection |
| **JATS XML** | Required if PubMed Central is ever a target | Blocks PMC |

OJS provides all of these except JATS conversion. They need enabling and verifying, not writing.

### 5.5 DOIs and Crossref

DOIs are permanent commitments. A DOI issued today must still resolve in 2050 — the journal outlives any software.

Crossref annual membership starts at **USD 200** for organisations with publishing revenue or expenses under USD 1,000/year (new lowest tier, effective January 2026), plus content registration fees of roughly **$1 per article**, billed quarterly in arrears.

Cheaper routes: join through a **Sponsoring Member**, or apply to the **GEM programme** — eligible members pay no annual membership fee, and Pakistan may qualify.

### 5.6 Website compliance checkpoints

Every item is checked by DOAJ or HEC:

- HTTPS, with HTTP redirecting to it — plain HTTP is rejected on sight
- Working on mobile
- Aims and scope published
- ISSN, both print and online, displayed separately
- Publisher name and **full physical street address** — a city alone or a free webmail address is treated as evidence the publisher cannot be located
- Full editorial board with names, affiliations, degrees and ORCID or institutional email
- Peer review policy stating the type explicitly
- **Each policy at its own distinct URL** — one combined page scores worse than ten separate pages
- Policies required: publication ethics (COPE-aligned), authorship, conflict of interest, plagiarism/similarity, corrections and retractions, data availability, generative AI, fees, complaints and appeals, licensing, archiving
- Submission process, publication fees and funding sources publicly disclosed
- Complete archive of previous issues
- Digital preservation enabled
- Contact details with a real institutional address

### 5.7 Editorial policies

**[DRAFTED]** — the substance below is proposed, not yet approved. The *requirement to have* each policy is **[REQUIRED]**.

- **COPE Core Practices** followed; allegations handled via COPE flowcharts
- **Similarity threshold:** total index below 19%, no single source above 5%, excluding references and standard methods phrasing. Screened on receipt and again before acceptance
- **Authorship:** all four ICMJE criteria; ORCID mandatory for every author; gift, guest and ghost authorship treated as misconduct; author-list changes require signed statements from every author
- **COI:** declaration in every published article including where there is nothing to declare; seed and agrochemical company relationships explicitly named
- **Editor submissions:** handled entirely by an unrelated editor with full independent authority; author given no access to the review record; 10% annual cap
- **Corrections, retractions, expressions of concern:** original article stays online, watermarked, with a separate citable notice carrying its own DOI
- **Data availability:** sequence data deposited in NCBI, ENA or DDBJ with accession numbers before acceptance; data availability statement in every article
- **Generative AI:** cannot be an author; use must be declared; reviewers must not upload manuscripts to AI tools
- **Appeals:** to the Editor-in-Chief within 30 days, in writing, on specific grounds; referral to COPE if unresolved
- **Reviewer conduct:** confidentiality, decline on conflict, no coercive self-citation, report suspected misconduct to the editor not the author

### 5.8 Indexing ladder

| Stage | Index | Requirement |
|---|---|---|
| Immediate | Crossref, Google Scholar, ROAD | Metadata only |
| Year 1–2 | **DOAJ** | More than 1 year of publishing history, or ≥10 articles, and ≥5 scholarly articles/year ongoing. Decisions usually within 3 months; rejection means a 6-month wait to reapply |
| Year 2–3 | PubMed Central / MEDLINE | Biomedical only; needs XML |
| Year 2–4 | **Scopus** (CSAB) | ≥2 years consistent publication, international authorship and citations |
| Year 4+ | Web of Science ESCI → SCIE | Highest bar |

**Avoid entirely:** Index Copernicus, "Global Impact Factor" and similar. Worthless and actively raise predatory-journal suspicion.

---

## 6. Non-functional requirements

| # | Requirement |
|---|---|
| N1 | **Confidentiality of unpublished manuscripts.** The files directory holds manuscripts under review and confidential reviewer comments. Must sit outside the web root. One leak ends the journal |
| N2 | **Permanence.** DOIs must resolve for decades. Content must survive a platform migration |
| N3 | **Load is a non-issue.** Peak around 30 concurrent users. No scaling requirements |
| N4 | HTTPS enforced throughout |
| N5 | Nightly backups of database and files, stored off-server, restore-tested. The files directory is the only copy of the review record |
| N6 | Transactional email deliverability: SMTP provider plus SPF, DKIM and DMARC. Reviewers never receiving invitations is how a first issue slips six months |
| N7 | Security patches applied within a week of release |
| N8 | Quarterly check for hijacked clone sites using the journal title |

---

## 7. Platform

**OJS 3.3 LTS**, serving both the public site and the editorial workflow, themed.

OJS is free, open source, from PKP — a non-profit at Simon Fraser University. Self-hosted. The society remains the publisher and owns everything: domain, database, content, accounts. PKP has no involvement in the journal.

3.3 LTS rather than 3.5: supported to at least January 2027, better documented, fewer rough edges.

Treat OJS as a vendored application. Pin the version. Patch on PKP security releases. Never fork it.

### 7.1 Requirement coverage

| Requirement | Status |
|---|---|
| F1 Submission, metadata, ORCID | Built in |
| F2 Checklist, cover letter, statements | Built in — configuration |
| F3 Screening queue, desk reject | Built in |
| F4 Reviewer search, invite, decline, reassign | Built in — depends on Reviewing Interests being populated for every reviewer |
| F5 ≥2 reviewers | Built in — configuration |
| F6 Identity isolation | Built in **except file metadata** — see §7.3 |
| F7 Structured review form | Built in; the form itself must be created |
| F8 Decisions, revision rounds | Built in |
| F9 Audit trail, ≥5-year retention | Built in; HEC export is manual |
| F10 Role-based access | Built in |
| F11 Self-registration limits | Built in — configuration, per role |
| F12 Email, reminders | Built in — requires SMTP and cron, or nothing sends |
| F13 Copyedit, proof, production | Built in |
| F14 Issue assembly, online-first | Built in |
| F15 DOI assignment | Built in — Crossref plugin |
| F16 Public site | Built in; appearance is plain until themed |
| OAI-PMH, Crossref XML, Scholar tags, DOAJ export, PKP PN | **All built in** — plugins, enabled in settings |
| F17 In-house % vs 10% cap | Not in OJS. Track manually or build |
| F18 Editorial metrics | Weak in OJS. Partial coverage only |
| F19 JATS XML | Not in OJS. No .docx → JATS conversion |

Sixteen of nineteen functional requirements and all six compliance interfaces are covered. The remaining three do not block launch.

### 7.2 Configuration work

The content is already written (§8); this is data entry plus settings.

1. Journal creation; seven sections, each with an assigned section editor
2. Review settings: double-anonymous, 2 reviewers, 21-day review period, reminders before and after due date
3. Build the structured review form — author-visible comments, editor-only comments, originality, design soundness, statistics, conclusions, recommendation, COI declaration
4. Static Pages plugin; one policy per distinct URL (§5.6)
5. Author guidelines, submission checklist, copyright and privacy notices
6. Permissions: CC BY 4.0, author retains copyright
7. Enable PKP PN, Crossref, DOAJ Export, ORCID Profile, Usage Statistics; verify `/oai` returns XML
8. Users and roles; self-registration ON for Author and Reader, OFF for Reviewer and all editorial roles
9. Email templates — at minimum the reviewer invitation, acceptance and decline notices
10. Theme: custom stylesheet using the §8.1 palette, targeting OJS's own classes. Child theme plugin only if the stylesheet cannot reach something structural

### 7.3 Remaining work beyond OJS

1. **File metadata scrubbing — highest value.** OJS enforces double-blind in the interface but does not strip document properties from an uploaded .docx. The author's name reaches the reviewer inside the file. OJS only warns authors to remove it. Either verify manually at screening, or add a step that scrubs metadata on upload. This is the one real hole in F6.
2. **In-house publication tracking (F17)** — percentage of articles authored by editors or board members against the 10% cap. A spreadsheet suffices in year one.
3. **HEC metrics (F18)** — turnaround, acceptance rate, reviewer response rate.
4. **JATS conversion (F19)** — only needed if PubMed Central becomes a target. Defer.
5. **Similarity automation** — manual in OJS without a paid Crossref Similarity Check subscription.

---

## 8. Assets already produced

| Asset | Status |
|---|---|
| Static site — 7 pages plus stylesheet and README | Built. All placeholders bracketed |
| Full policy text — peer review, ethics, authorship, COI, similarity, corrections, licensing, data, AI, fees, archiving, complaints | Written, ready to paste into OJS |
| Author guidelines, article types, submission checklist | Written |
| Aims and scope, seven section definitions | Written |
| OJS setup guide — 12 parts, server to launch checklist | Written |

All of the above is **[DRAFTED]** and awaits Dr Chachar's approval.

### 8.1 Brand

```
ink     #17251D    body text, footer, page headers
field   #2C5739    links, primary buttons, rules
wheat   #9A7A1E    accents, notices, focus rings
paper   #F3F5EF    page background
sheet   #FCFDFA    raised surfaces
stone   #CBD2C4    borders and dividers
muted   #5C6A5F    secondary text
```

Headings and body: Spectral. Interface, labels and tables: Archivo.

---

## 9. Open items

| # | Item | Blocks |
|---|---|---|
| O1 | SECP Section 42 society not registered. 2–4 months | HEC recognition, DOAJ, publisher fields on the site |
| O2 | ISSN not applied for. Pakistan has no ISSN National Centre — applications go directly to the ISSN International Centre via the ISSN Portal. 4–8 weeks. Need both print and online ISSN, plus ISSN-L | Masthead, DOAJ, HEC |
| O3 | `Agriome` not verified against ISSN Portal, IPNI, DOAJ, Scopus source list, WoS Master Journal List | Domain purchase, everything downstream |
| O4 | Domain `agriome.org` not purchased. Buy 5 years, registrar lock, WHOIS privacy | Hosting, email, HTTPS |
| O5 | Editorial board not recruited. Around 18 people: EiC, Managing Editor, 7 section editors, statistics editor, 12–20 board members, plus a separate advisory board. At least 40% international, no more than 2 per institution | DOAJ, HEC, author trust |
| O6 | Reviewer pool not recruited. Target 60–100 | Opening submissions |
| O7 | Funding source for operating costs not stated. Required on the site for DOAJ | DOAJ |
| O8 | Crossref membership not applied for; GEM eligibility unchecked | DOIs |
| O9 | How far the OJS theme should go — stylesheet only, or a child theme plugin | Build scope |
| O10 | Plagiarism screening route for year 1 — institutional Turnitin access vs paid iThenticate | Workflow |
| O11 | **Decision needed.** Dr Chachar publishes at high volume. HEC restricts editorial board members publishing in their own journal for the higher categories. As EiC he effectively gives up Agriome as a venue for his own papers. Should be decided deliberately now, not discovered in year two. Alternative: he takes Founding Editor or Advisory Board Chair and a Pakistan-based senior professor takes EiC — structurally allowed since the two boards must be separate | Governance |
| O12 | All **[DRAFTED]** items above require his approval — §2.2 model, §2.3 sections, §2.4 article types, §5.7 policy positions | Configuration |

---

## 10. Timeline and budget

### Timeline

| Months | Activity |
|---|---|
| 0–4 | SECP registration, ISSN application, domain purchase |
| 4–6 | OJS setup, policies loaded, board recruitment |
| 6–18 | Publish four issues |
| 18–24 | HEC Category Y application and DOAJ |
| 36–60 | Scopus |

Infrastructure is about a week. Journal configuration is about a week, since the text is already written. **Board recruitment is the real bottleneck** — not because software is slow, but because eighteen people have to say yes.

Start board recruitment before the build finishes. A half-configured journal with a real editorial board is further along than a perfectly configured one with none.

### Year-1 budget

| Item | Cost |
|---|---|
| SECP Section 42 registration and legal | PKR 60,000–150,000 |
| Domain, 5 years | ~PKR 15,000 |
| VPS hosting | PKR 20,000–80,000/yr |
| ISSN | Per ISSN Portal current fee |
| Crossref membership plus ~30 DOIs | ~USD 230 (≈ PKR 65,000) |
| Copyediting and typesetting, 30 articles | PKR 90,000–300,000 |
| HEC application fee | Per current call |
| **Total** | **≈ PKR 300,000–700,000** |

Add a part-time managing editor's salary for the journal to survive past year two.

---

## 11. Standing cautions

**The website is around 5% of the work.** Securing 20+ good manuscripts a year from authors who could have submitted elsewhere is the actual challenge.

**Every shortcut is a trap.** Guaranteed acceptance, paid indexing, editor-authored filler, fake board members — all detected, and CABELL and DOAJ listings are effectively permanent. Never buy submissions. Never accept from paper mills.

**Never list a board member who has not consented in writing.** Reportable to COPE and a standing reason for DOAJ rejection.

**Never publish a fabricated ISSN.** Placeholders in the static site are deliberate and must be replaced with real assigned numbers.

**Publish on time, every time.** The single most common cause of failed HEC recognition.
