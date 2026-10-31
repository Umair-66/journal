-- Phase 1R.4 — the public text is Dr Chachar's, from the prototype's pages
-- (reference/jbi-prototype/apps/web/app/*/page.tsx), converted from JSX to
-- markdown and otherwise unchanged. It replaces the drafts of 006, which
-- carried "[DRAFT — needs EiC approval]"; his text is approved.
--
-- Values that come from settings (journal information, ISSN, fees status,
-- publishing model) are not written into the text: the pages render them
-- from journal_settings, so the text never goes stale.
--
-- The pages stay editable in the admin portal (site_pages).

-- ----------------------------------------------------------- pages

INSERT INTO site_pages (slug, kind, title, sort_order, body_markdown) VALUES
('about', 'page', 'About the journal', 0, $md$
An international, multidisciplinary scholarly journal dedicated to integrating the biological sciences.

## Overview

The **Journal of Bioscience Integration (JBI)** is an international, multidisciplinary scholarly journal dedicated to advancing scientific knowledge through the integration of biological sciences, agricultural research, biotechnology, environmental science, and biomedical innovation.

The journal provides a platform for researchers, academics, clinicians, agricultural scientists, and biotechnology professionals to publish original discoveries, methodological advances, and evidence-based insights across interconnected areas of the life sciences.

## What we publish

JBI welcomes experimental, theoretical, computational, and applied research that improves our understanding of biological systems and addresses challenges in agriculture, human and environmental health, biotechnology, and sustainable development.

The journal encourages interdisciplinary collaboration, methodological innovation, scientific reproducibility, and the responsible translation of research findings into practical applications.

## Editorial priorities

Its editorial priorities are scientific rigour, originality, transparency, ethical research conduct, and relevance to the scientific community.

## Mission statement

The mission of the Journal of Bioscience Integration is to advance scientific understanding by fostering rigorous, interdisciplinary research across the biological sciences and their applications. The journal seeks to connect discoveries in agriculture, plant science, molecular biology, biotechnology, microbiology, environmental science, computational biology, and biomedical research to promote scientific collaboration, methodological innovation, and responsible applications that benefit society and the environment.
$md$),

('indexing', 'page', 'Indexing and abstracting', 4, $md$
JBI pursues abstracting and indexing opportunities as it becomes established and meets eligibility requirements.

The journal does not claim indexing in Scopus, Web of Science, PubMed, MEDLINE, DOAJ, or any other service unless official acceptance has been confirmed. Registration identifiers, indexing statements, and badges are displayed only when verified.
$md$),

('privacy', 'page', 'Privacy policy', 20, $md$
How this website and its submission system handle personal data.

## Data we collect

Account details (name, email, affiliation, country, ORCID iD), manuscripts, reviews and editorial correspondence, messages sent through the contact form, and technical logs needed to keep the site secure. A single session cookie keeps you signed in; no advertising or tracking cookies are used.

## How it is used

To operate submission and peer review, communicate with authors and reviewers, publish article metadata, and respond to enquiries.

## Who can access it

Editors and administrators on a need-to-know basis under the journal’s confidentiality rules. Reviewers see the manuscripts they agree to review, without author names. Published article metadata (titles, author names, affiliations, abstracts) is public.

## Retention

Account and manuscript records are kept for as long as needed to maintain the scholarly record and handle appeals or integrity questions. You can ask for your account to be closed through the [contact form](/about/contact).

## Contact

Questions about personal data go to the editorial office through the [contact page](/about/contact).
$md$),

('terms', 'page', 'Terms of use', 21, $md$
Permitted use of this website.

## Permitted use

You may use this website to read, search and cite published articles, and to submit and review manuscripts through your account. Do not upload material you do not have the right to share, and do not attempt to access other users’ accounts or manuscripts.

## Accounts

You are responsible for keeping your password secure. The journal may suspend accounts used for misconduct, spam, or abuse of the review system.

## Copyright notices

Copyright in articles is governed by the licence shown on each article page. Site design and logo © Journal of Bioscience Integration.

## External links

Links to external websites are provided for convenience; the journal is not responsible for their content.

## Limitations

Applicable limitations of liability will be stated by the publisher.
$md$),

('accessibility', 'page', 'Accessibility', 22, $md$
Our commitment to an accessible reading and submission experience.

## Standards we follow

- Readable typography and sufficient colour contrast in light and dark modes
- Meaningful link text
- Alternative text for informative images
- Keyboard-accessible navigation with visible focus
- Accessible article files where possible

## Report a barrier

If any part of the site is difficult to use, tell us through the [contact page](/about/contact) and we will respond.
$md$),

('open-access', 'policy', 'Open access and subscription', 9, $md$
JBI’s publishing model must be confirmed by the publisher before submissions open.

## Publishing options

The journal may consider subscription-based publication, open-access publication, or a combination of publishing routes, depending on the arrangements established by the publisher.

## Open-access publication

If an open-access option is offered, the journal will disclose applicable fees, copyright arrangements, licences, reuse permissions, and waiver policies before authors commit to publication. Any claim that open-access publication is free of charge must be supported by a confirmed funding arrangement.

## Subscription access

If a subscription model is adopted, subscription prices, reader-access conditions, institutional arrangements, renewal terms, and support contacts will be published when the service is operational.

## Preprints

The journal’s position on preprints and their disclosure is published with its [copyright and licensing policy](/policies/licensing).
$md$);

-- --------------------------------------------- pages that already exist

UPDATE site_pages SET updated_at = now(), updated_by = NULL, title = v.title, body_markdown = v.body
  FROM (VALUES
('aims-and-scope', 'Aims and scope', $md$
JBI aims to publish high-quality research that advances knowledge across the biological sciences and their practical applications. Its scope encompasses fundamental biological mechanisms, agricultural improvement, biotechnology, environmental processes, computational methods, and biomedical applications.

For clarity, the journal’s scope is organised around three connected areas:

- **Agricultural and Environmental Biosciences**, including crop science, plant biology, soil systems, environmental microbiology, and sustainability.
- **Molecular Biology, Genetics, and Biotechnology**, including biochemistry, genomics, gene regulation, genetic engineering, and biological technologies.
- **Computational, Microbial, and Biomedical Sciences**, including bioinformatics, AI in bioscience, microbiology, diagnostics, drug discovery, and public health surveillance.

These areas are an organising framework, not separate journals. The subject areas below describe the journal’s coverage within and across them.

<!-- subject-areas -->

Research outside these categories may be considered when it makes a clear and substantial contribution to the life sciences or their applications. All submissions must meet the journal’s standards for scientific quality, methodological rigour, research integrity, and ethical compliance.
$md$),

('author-guidelines', 'Submission guidelines', $md$
JBI welcomes manuscripts within its aims and scope that meet appropriate standards of scientific quality, transparency, and ethical conduct.

## Before submission

Authors should:

- Confirm that the manuscript fits the journal’s aims and scope.
- Ensure the work is original and not under consideration elsewhere, except where explicitly permitted.
- Obtain permission for third-party figures, tables, images, and other copyrighted materials where required.
- Prepare ethics, consent, funding, competing-interest, authorship, and data availability statements as applicable.
- Include clinical trial registration details and reporting checklists where required.
- Ensure that all authors have approved the submitted version.
- Retain original data, supporting records, and research documentation.

## Manuscript structure

The required structure depends on article type and research design. Original research articles will commonly include:

| Part | What it contains |
| --- | --- |
| Title page | Manuscript title, author names, institutional affiliations, corresponding-author details, and ORCID identifiers where available. |
| Abstract | A concise summary of the research question, methods, main findings, and conclusions. |
| Keywords | Relevant terms describing the research topic, methods, and field. |
| Introduction | Scientific background, knowledge gap, rationale, and study objectives or hypotheses. |
| Materials and Methods | Sufficient methodological detail to assess validity and reproducibility, including study design, sample selection, procedures, analytical methods, statistical methods, and ethical approvals as applicable. |
| Results | Clear and accurate presentation of findings, supported by tables, figures, and supplementary materials where appropriate. |
| Discussion | Interpretation of findings, comparison with existing evidence, significance, limitations, and implications. |
| Declarations | Ethics and consent, funding, competing interests, author contributions, data availability, trial registration, acknowledgements, and AI-use disclosures as applicable. |
| References | Complete and accurate references in the journal’s specified style. |
| Tables, figures, and supplementary materials | Clearly numbered, cited, and legible, with appropriate permissions for reused content. |

## Article-type requirements

- Original research must present a clear research question, appropriate methods, complete results, and evidence-based interpretation.
- Reviews must provide a balanced and critical synthesis of relevant literature.
- Systematic reviews and meta-analyses must describe reproducible search, selection, and analytical methods.
- Methods papers must provide appropriate validation.
- Data and protocol articles must provide sufficient documentation and accessibility information.
- Clinical case reports must satisfy relevant ethical and consent requirements.

See the [article types](/for-authors/article-types).

## Ethical and administrative declarations

Authors must provide applicable statements concerning ethics approval, informed consent, funding, competing interests, author contributions, data availability, trial registration, and AI use.

## Submission checklist

Before submission, authors should confirm that:

- The manuscript fits the journal’s aims and scope.
- All authors have approved the submitted manuscript.
- The work is original, appropriately attributed, and not under consideration elsewhere.
- Figures, tables, and references are complete.
- Relevant ethics approval and consent information is included.
- Funding sources and competing interests are disclosed.
- Author contributions and data availability are stated.
- Required permissions and reporting checklists are supplied.
- Corresponding-author details are accurate.

## Online submission

Manuscripts are submitted through this website. Create an account, then use [Submit manuscript](/submit). Accepted file types include Word, PDF, LaTeX, images (PNG, JPG, TIFF, EPS), spreadsheets and ZIP archives. Submission does not guarantee external review, acceptance, or publication.

## Manuscript revision

When revision is requested, authors should submit a point-by-point response, a revised manuscript showing changes where requested, and a clean revised version. Additional data or documentation may be requested.

## Publication and proofreading

Accepted manuscripts proceed through the publisher’s production process. Authors should carefully review proofs for errors in scientific content, author information, references, and production.

## Reference style and formatting

JBI will specify its citation style, reference format, abstract and word limits, figure requirements, supplementary-file formats, and accepted submission formats before submissions open.

## Author inquiries

Author inquiries can be sent through the [contact form](/about/contact).
$md$),

('peer-review', 'Editorial and peer-review policy', $md$
A rigorous editorial process evaluating scientific quality, originality, methodological validity, relevance, and ethical compliance.

## Editorial workflow

1. **Initial screening:** assessment of journal scope, manuscript completeness, originality, declarations, and submission requirements.
2. **Editorial assessment:** evaluation by an editor to determine scientific suitability and whether external peer review is appropriate.
3. **Peer review:** independent assessment by qualified reviewers with relevant subject expertise.
4. **Editorial decision:** a decision based on the manuscript, reviewer assessments, and the editor’s independent judgment.
5. **Revision and reassessment:** evaluation of revised manuscripts and point-by-point responses when revisions are requested.
6. **Final decision and production:** accepted manuscripts proceed through editing, proofreading, metadata, and publication.

## Review model

Reviewers see the manuscript and its files but not the author list (single-anonymised review). Reviewer identities are not disclosed to authors. The complete review model, reviewer-selection criteria, decision categories, confidentiality requirements, appeals procedures, and expected timelines are maintained on this page.

## Decision categories

- Accept
- Minor revision
- Major revision
- Reject
- Reject without external review

## Basis for decisions

Editorial decisions must be based on scholarly merit, relevance, methodological quality, and ethical compliance. They must not be influenced by publication charges, commercial interests, institutional prestige, or personal relationships.

## Competing interests

Editors and reviewers must disclose relevant competing interests and recuse themselves when impartiality may be compromised.

## Become a reviewer

Researchers can tick “I am willing to review for JBI” when they [create an account](/register) or in their account settings.
$md$),

('publication-ethics', 'Publication ethics and research integrity', $md$
JBI is committed to scientific integrity, transparency, responsible research conduct, and an accurate scholarly record.

## Originality and plagiarism

Submissions must be original or properly attributed. Plagiarism, duplicate publication, redundant publication, and misleadingly overlapping submissions are unacceptable. Similarity-checking tools may be used, with results evaluated in context.

## Human participants and human data

Research involving human participants, biological materials, identifiable information, or human-derived data must comply with applicable ethical standards and legal requirements. Authors must provide the full name of the responsible ethics committee or institutional review board, approval details where applicable, and information on informed consent and privacy protection. Exemptions or waivers must be explained.

## Animal research

Animal studies must comply with applicable animal-welfare requirements. Authors should identify the relevant ethics committee, approval number where applicable, experimental procedures, animal numbers, and measures to minimise pain and distress.

## Conflicts of interest

Authors, editors, and reviewers must disclose relevant financial and non-financial competing interests. A statement is required even when no competing interests exist.

## Funding and sponsor involvement

Authors must disclose funding sources, grant numbers where applicable, and the funder’s role in study design, data collection, analysis, interpretation, manuscript preparation, and publication decisions.

## Authorship and contributions

Authorship must reflect substantial scholarly contributions and accountability. All authors must approve the submitted manuscript. JBI may adopt the CRediT contributor-role taxonomy. Changes to authorship must be justified and approved by all affected authors.

## Data, code, materials, and reproducibility

Authors must provide a data availability statement. Relevant datasets, analytical code, experimental protocols, software details, and accession numbers should be made available where feasible and lawful. Restrictions based on privacy, security, confidentiality, or applicable law must be explained.

## Artificial intelligence tools

Authors must disclose relevant AI use, particularly when AI materially contributes to research design, data analysis, image generation, or manuscript preparation. Authors remain responsible for accuracy, originality, interpretation, and research integrity. AI systems cannot be listed as authors.

## Peer-review confidentiality

Unpublished research, reviewer reports, editorial correspondence, and confidential materials are protected in accordance with the journal’s review model.

## Corrections, expressions of concern, and retractions

JBI corrects errors, issues expressions of concern, and retracts unreliable publications when warranted. Notices explain the reason for the action and link to the affected article where possible.

## Research misconduct

Concerns involving fabrication, falsification, plagiarism, inappropriate image manipulation, unethical research, or deliberate misrepresentation are assessed through documented procedures. The journal may request original data, supporting records, ethics documentation, or institutional clarification.

## Complaints and appeals

Complaints and appeals concerning editorial decisions, peer review, authorship, publication ethics, and journal operations are assessed impartially and confidentially.

## Ethical standards and reporting guidelines

JBI’s policies are informed by recognised scholarly publishing standards, including relevant COPE guidance and study-specific reporting guidelines: CONSORT for randomised trials, STROBE for observational studies, PRISMA for systematic reviews, and ARRIVE for animal research. Any formal membership or endorsement will be claimed only after confirmation.

## Report a concern

To report a possible ethics issue with a submitted or published article, use the [contact form](/about/contact) and choose “Publication ethics”. Reports are handled confidentially.
$md$),

-- The policies below have their own URLs because DOAJ looks for each one
-- separately (REQUIREMENTS §5.6). Each takes its text from the matching section of the
-- prototype's ethics page.
('authorship', 'Authorship and contributions', $md$
Authorship must reflect substantial scholarly contributions and accountability. All authors must approve the submitted manuscript. JBI may adopt the CRediT contributor-role taxonomy. Changes to authorship must be justified and approved by all affected authors.

See also the [publication ethics policy](/policies/publication-ethics).
$md$),

('conflicts-of-interest', 'Conflicts of interest and funding', $md$
## Conflicts of interest

Authors, editors, and reviewers must disclose relevant financial and non-financial competing interests. A statement is required even when no competing interests exist.

## Funding and sponsor involvement

Authors must disclose funding sources, grant numbers where applicable, and the funder’s role in study design, data collection, analysis, interpretation, manuscript preparation, and publication decisions.

Editors and reviewers must disclose relevant competing interests and recuse themselves when impartiality may be compromised.
$md$),

-- The thresholds are the ones the screening gate enforces (similarity
-- settings, approved by the Editor-in-Chief); the policy says what the
-- system does.
('plagiarism', 'Originality and plagiarism', $md$
Submissions must be original or properly attributed. Plagiarism, duplicate publication, redundant publication, and misleadingly overlapping submissions are unacceptable. Similarity-checking tools may be used, with results evaluated in context.

## How similarity is screened

Every manuscript is screened for similarity on receipt and again before acceptance. The total similarity index must be **below 19%**, and **no single source above 5%**, excluding references and standard methods phrasing. Manuscripts over either threshold are not sent for review.

Plagiarism found after publication is handled under the [corrections and retractions policy](/policies/corrections-and-retractions).
$md$),

-- The last paragraph says how this system issues notices (Phase 3).
('corrections-and-retractions', 'Corrections, expressions of concern, and retractions', $md$
JBI corrects errors, issues expressions of concern, and retracts unreliable publications when warranted. Notices explain the reason for the action and link to the affected article where possible.

The original article stays online, clearly marked, and each notice is published with its own DOI and linked to the article.
$md$),

('data-availability', 'Data, code, materials, and reproducibility', $md$
Authors must provide a data availability statement. Relevant datasets, analytical code, experimental protocols, software details, and accession numbers should be made available where feasible and lawful. Restrictions based on privacy, security, confidentiality, or applicable law must be explained.
$md$),

('generative-ai', 'Artificial intelligence tools', $md$
Authors must disclose relevant AI use, particularly when AI materially contributes to research design, data analysis, image generation, or manuscript preparation. Authors remain responsible for accuracy, originality, interpretation, and research integrity. AI systems cannot be listed as authors.

Unpublished research, reviewer reports, editorial correspondence, and confidential materials are protected in accordance with the journal’s review model.
$md$),

('complaints-and-appeals', 'Complaints and appeals', $md$
Complaints and appeals concerning editorial decisions, peer review, authorship, publication ethics, and journal operations are assessed impartially and confidentially.

Send a complaint or an appeal through the [contact form](/about/contact).
$md$),

-- The status of each charge is rendered from the fees_status setting.
('fees', 'Publication fees', $md$
No fee policy is advertised until the applicable arrangements have been confirmed.

## Publication charges

The final policy will clearly state whether authors are charged article processing charges, submission fees, peer-review fees, page charges, colour charges, or other production-related fees.

## Waivers and financial assistance

If publication charges apply, the publisher may establish transparent waiver or discount procedures, specifying eligibility, application procedures, and decision criteria. Financial decisions remain separate from editorial decisions.
$md$),

('licensing', 'Copyright and licensing', $md$
Clear copyright, licensing, and reuse policies consistent with the confirmed publishing model.

## What the policy covers

- Copyright ownership and publication agreements.
- Open-access licences and reuse permissions, where applicable.
- Requirements for third-party content and attribution.
- Repository-deposition rules and any applicable embargoes.
- The journal’s position on preprints and their disclosure.

## Per publishing route

JBI publishes clear terms explaining copyright ownership, publication agreements, licensing, permitted reuse, and repository-deposition rights for each publication route. The licence of each article is shown on its article page.

## Permissions

Requests to reuse figures or text from JBI articles can be sent through the [contact form](/about/contact).
$md$),

-- The prototype has no archiving page; its indexing page says preservation
-- is planned. The DOI and OAI-PMH lines describe this system. Not his text,
-- so it keeps the draft marker and the self-audit reports it.
('archiving', 'Archiving and preservation', $md$
> [DRAFT — needs EiC approval]

Long-term digital preservation is planned; the arrangements are to be confirmed.

Articles receive a DOI when the journal's DOI registration is in place, and article metadata is openly harvestable through the journal's OAI-PMH interface.
$md$)
  ) AS v(slug, title, body)
 WHERE site_pages.slug = v.slug;
