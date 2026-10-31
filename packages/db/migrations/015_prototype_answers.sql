-- Phase 1R.2 — the remaining schema from the prototype, now that R1–R9 are
-- answered (DECISIONS.md D-277).

-- ---------------------------------------------------------- sections

-- The nine subject areas replace the seven sections (R2). Each carries its
-- sub-topics, copied from the prototype's lib/constants.ts; an author picks
-- one. scope is the sub-topics joined, for the OAI-PMH set descriptions.
INSERT INTO sections (slug, title, abbreviation, scope, subtopics, sort_order) VALUES
  ('agricultural-plant-sciences', 'Agricultural and Plant Sciences', 'APS',
   'Crop physiology, growth, development, and productivity; Plant genetics, genomics, and molecular breeding; Crop improvement, genetic diversity, and germplasm characterization; Plant responses to drought, salinity, heavy metals, and other environmental stresses; Plant molecular biology, gene regulation, and functional genomics; Plant nutrition, nutrient-use efficiency, and biofortification; Plant–microbe interactions and plant disease resistance; Sustainable agriculture and agricultural biotechnology',
   '["Crop physiology, growth, development, and productivity","Plant genetics, genomics, and molecular breeding","Crop improvement, genetic diversity, and germplasm characterization","Plant responses to drought, salinity, heavy metals, and other environmental stresses","Plant molecular biology, gene regulation, and functional genomics","Plant nutrition, nutrient-use efficiency, and biofortification","Plant–microbe interactions and plant disease resistance","Sustainable agriculture and agricultural biotechnology"]'::jsonb, 1),
  ('molecular-biology-genetics', 'Molecular Biology, Biochemistry, and Genetics', 'MBG',
   'Molecular and cellular biology; Biochemistry and chemical biology; Gene expression, transcriptional regulation, and signaling pathways; Genetics, genomics, epigenetics, and functional genomics; Protein structure, function, and interactions; Molecular mechanisms underlying biological traits and diseases; Genetic engineering, genome editing, and gene-function analysis; Molecular evolution and biological diversity',
   '["Molecular and cellular biology","Biochemistry and chemical biology","Gene expression, transcriptional regulation, and signaling pathways","Genetics, genomics, epigenetics, and functional genomics","Protein structure, function, and interactions","Molecular mechanisms underlying biological traits and diseases","Genetic engineering, genome editing, and gene-function analysis","Molecular evolution and biological diversity"]'::jsonb, 2),
  ('biotechnology-bioengineering', 'Biotechnology and Biological Engineering', 'BBE',
   'Agricultural, industrial, and environmental biotechnology; Genetic engineering and genome-editing technologies; Synthetic biology and biological system design; Bioprocess development and optimization; Enzyme biotechnology and microbial production systems; Biomaterials and bio-based technologies; Novel biological assays and laboratory methods; Biotechnology applications in agriculture, industry, and healthcare',
   '["Agricultural, industrial, and environmental biotechnology","Genetic engineering and genome-editing technologies","Synthetic biology and biological system design","Bioprocess development and optimization","Enzyme biotechnology and microbial production systems","Biomaterials and bio-based technologies","Novel biological assays and laboratory methods","Biotechnology applications in agriculture, industry, and healthcare"]'::jsonb, 3),
  ('microbiology-infectious-diseases', 'Microbiology and Infectious Diseases', 'MID',
   'Environmental, agricultural, industrial, and medical microbiology; Bacterial, viral, fungal, and other microbial systems; Microbial ecology and community dynamics; Host–microbe interactions and microbial pathogenesis; Antimicrobial resistance and molecular epidemiology; Microbial genomics and metagenomics; Pathogen detection, characterization, and surveillance; Beneficial microorganisms, biocontrol, and microbial biotechnology',
   '["Environmental, agricultural, industrial, and medical microbiology","Bacterial, viral, fungal, and other microbial systems","Microbial ecology and community dynamics","Host–microbe interactions and microbial pathogenesis","Antimicrobial resistance and molecular epidemiology","Microbial genomics and metagenomics","Pathogen detection, characterization, and surveillance","Beneficial microorganisms, biocontrol, and microbial biotechnology"]'::jsonb, 4),
  ('environmental-science-sustainability', 'Environmental Science and Biological Sustainability', 'ESS',
   'Environmental microbiology and microbial ecology; Soil biology, soil health, and nutrient cycling; Environmental contamination and biological risk assessment; Bioremediation and biological waste treatment; Water quality and environmental monitoring; Environmental toxicology and biological responses to pollutants; Climate-related effects on biological systems; Sustainable agricultural and environmental management',
   '["Environmental microbiology and microbial ecology","Soil biology, soil health, and nutrient cycling","Environmental contamination and biological risk assessment","Bioremediation and biological waste treatment","Water quality and environmental monitoring","Environmental toxicology and biological responses to pollutants","Climate-related effects on biological systems","Sustainable agricultural and environmental management"]'::jsonb, 5),
  ('ai-bioinformatics-computational-biology', 'Artificial Intelligence, Bioinformatics, and Computational Biology', 'ABC',
   'Artificial intelligence and machine learning in biological research; Bioinformatics, computational biology, and biological data science; Genome-wide association studies and genetic data analysis; Predictive modeling of biological and agricultural traits; Multi-omics integration and systems biology; Computational genomics, proteomics, and metabolomics; Biological network analysis and molecular modeling; Digital tools for agriculture, biotechnology, and biomedical research',
   '["Artificial intelligence and machine learning in biological research","Bioinformatics, computational biology, and biological data science","Genome-wide association studies and genetic data analysis","Predictive modeling of biological and agricultural traits","Multi-omics integration and systems biology","Computational genomics, proteomics, and metabolomics","Biological network analysis and molecular modeling","Digital tools for agriculture, biotechnology, and biomedical research"]'::jsonb, 6),
  ('biomedical-science-diagnostics', 'Biomedical Science and Molecular Diagnostics', 'BMD',
   'Molecular mechanisms of human disease; Cellular biology, immunology, and disease pathogenesis; Biomarker discovery and validation; Molecular diagnostics and pathogen detection; Proteomics, metabolomics, and translational omics; Drug discovery, pharmacology, and therapeutic mechanisms; Natural products and bioactive compounds; Precision medicine and clinically relevant biological research',
   '["Molecular mechanisms of human disease","Cellular biology, immunology, and disease pathogenesis","Biomarker discovery and validation","Molecular diagnostics and pathogen detection","Proteomics, metabolomics, and translational omics","Drug discovery, pharmacology, and therapeutic mechanisms","Natural products and bioactive compounds","Precision medicine and clinically relevant biological research"]'::jsonb, 7),
  ('public-health-surveillance', 'Public Health and Environmental Surveillance', 'PHS',
   'Wastewater-based epidemiology; Environmental surveillance of infectious diseases; Molecular epidemiology and pathogen monitoring; Environmental health and exposure assessment; Population-level biological surveillance; Molecular and computational approaches to disease monitoring; Environmental determinants of health; Data-driven approaches to public health challenges',
   '["Wastewater-based epidemiology","Environmental surveillance of infectious diseases","Molecular epidemiology and pathogen monitoring","Environmental health and exposure assessment","Population-level biological surveillance","Molecular and computational approaches to disease monitoring","Environmental determinants of health","Data-driven approaches to public health challenges"]'::jsonb, 8),
  ('integrative-translational-bioscience', 'Integrative and Translational Bioscience', 'ITB',
   'Research integrating multiple biological disciplines; Translation of molecular discoveries into practical applications; Interactions among genes, proteins, cells, organisms, and environments; Integrative approaches to agriculture, ecology, and health; Emerging biological technologies and interdisciplinary methods; Cross-disciplinary studies linking fundamental and applied science',
   '["Research integrating multiple biological disciplines","Translation of molecular discoveries into practical applications","Interactions among genes, proteins, cells, organisms, and environments","Integrative approaches to agriculture, ecology, and health","Emerging biological technologies and interdisciplinary methods","Cross-disciplinary studies linking fundamental and applied science"]'::jsonb, 9);

-- Anything that pointed at one of the seven moves to the area that holds its
-- subject: agricultural biotechnology to Biotechnology, crop genetics to
-- Molecular Biology, Biochemistry and Genetics, the other five to
-- Agricultural and Plant Sciences. Before launch this is staging and beta
-- data only; a fresh database has none.
CREATE TEMP TABLE section_moves (old_slug text, new_slug text) ON COMMIT DROP;
INSERT INTO section_moves VALUES
  ('crop-genetics-genomics',     'molecular-biology-genetics'),
  ('plant-breeding-germplasm',   'agricultural-plant-sciences'),
  ('crop-physiology-stress',     'agricultural-plant-sciences'),
  ('plant-nutrition-soil',       'agricultural-plant-sciences'),
  ('agricultural-biotechnology', 'biotechnology-bioengineering'),
  ('plant-protection',           'agricultural-plant-sciences'),
  ('horticulture-postharvest',   'agricultural-plant-sciences');

UPDATE submissions s
   SET section_id = n.id
  FROM section_moves m
  JOIN sections o ON o.slug = m.old_slug
  JOIN sections n ON n.slug = m.new_slug
 WHERE s.section_id = o.id;

-- A section editor of an old section becomes section editor of its new area
-- (two old sections may land on one area: the grant is made once).
INSERT INTO user_roles (user_id, role, section_id, granted_by, granted_at)
SELECT DISTINCT ON (r.user_id, r.role, n.id) r.user_id, r.role, n.id, r.granted_by, r.granted_at
  FROM user_roles r
  JOIN sections o ON o.id = r.section_id
  JOIN section_moves m ON m.old_slug = o.slug
  JOIN sections n ON n.slug = m.new_slug
 ORDER BY r.user_id, r.role, n.id, r.granted_at
ON CONFLICT (user_id, role, section_id) DO NOTHING;

-- Removes the old sections' role grants with them (ON DELETE CASCADE).
DELETE FROM sections WHERE slug IN (SELECT old_slug FROM section_moves);

-- ----------------------------------------------------- article types

-- The prototype's ten (R7), in its order, with its descriptions as notes.
-- Word limits: the prototype leaves them to be set before submissions open,
-- so the five existing types keep theirs and the five new ones have none
-- (admin-editable). Every type has an abstract cap, as the column requires.
UPDATE article_type_settings SET
  label = CASE article_type
    WHEN 'research_article'    THEN 'Original Research Article'
    WHEN 'review'              THEN 'Review Article'
    WHEN 'short_communication' THEN 'Short Communication'
    WHEN 'methods_paper'       THEN 'Methods and Technical Report'
    WHEN 'data_note'           THEN 'Data and Protocol Article'
  END,
  notes = CASE article_type
    WHEN 'research_article'    THEN 'Reports of original experimental, observational, computational, agricultural, environmental, or biomedical research.'
    WHEN 'review'              THEN 'Critical and comprehensive evaluations of established knowledge and emerging developments in a defined research area.'
    WHEN 'short_communication' THEN 'Concise reports of significant findings suitable for focused communication.'
    WHEN 'methods_paper'       THEN 'New research methods, analytical approaches, biological tools, and validated technical advances.'
    WHEN 'data_note'           THEN 'Research datasets and detailed experimental or computational protocols, subject to appropriate documentation and validation.'
  END,
  sort_order = CASE article_type
    WHEN 'research_article'    THEN 1
    WHEN 'review'              THEN 2
    WHEN 'short_communication' THEN 4
    WHEN 'methods_paper'       THEN 6
    WHEN 'data_note'           THEN 7
  END;

INSERT INTO article_type_settings (article_type, label, min_words, max_words, abstract_words, notes, sort_order) VALUES
  ('systematic_review', 'Systematic Review and Meta-Analysis', NULL, NULL, 250, 'Evidence syntheses conducted using transparent, reproducible methods.', 3),
  ('brief_report',      'Brief Report',                        NULL, NULL, 150, 'Focused studies presenting useful and clearly supported scientific findings.', 5),
  ('perspective',       'Perspective and Commentary',          NULL, NULL, 150, 'Scholarly discussions of emerging concepts, scientific debates, and future research directions.', 8),
  ('case_report',       'Case Report and Case Series',         NULL, NULL, 150, 'Clinically informative reports, subject to appropriate consent and editorial criteria.', 9),
  ('editorial',         'Editorial',                           NULL, NULL, 150, 'Scholarly commentary commissioned or approved by the editorial team.', 10);

-- ---------------------------------------------------- site settings

-- R4: undecided, so tbc. Replaces the placeholder text from 012.
UPDATE journal_settings SET value = '"tbc"', updated_at = now()
 WHERE key = 'publishing_model';

-- R6: undecided, so tbc. none | apc | tbc.
INSERT INTO journal_settings (key, value) VALUES ('fees_status', '"tbc"');

-- R3: single-anonymised by default. A model an admin has already chosen is
-- left alone.
UPDATE journal_settings SET value = '"single_anonymised"', updated_at = now()
 WHERE key = 'review_model' AND updated_by IS NULL;

-- --------------------------------------------------------- articles

-- R5: the licence is set per article and is empty until it is. Published
-- articles keep the licence they were published under.
ALTER TABLE articles ALTER COLUMN licence SET DEFAULT '';
