-- The seven subject sections, REQUIREMENTS.md §2.3 (signed off, tracking 0.1).
-- Abbreviations are not in the requirements; see DECISIONS.md.

INSERT INTO sections (slug, title, abbreviation, scope, sort_order) VALUES
  ('crop-genetics-genomics', 'Crop genetics and genomics', 'GEN',
   'GWAS, QTL mapping, gene cloning, transcriptomics, epigenetic regulation, population and comparative genomics', 1),
  ('plant-breeding-germplasm', 'Plant breeding and germplasm', 'BRD',
   'Selection methodology, hybrid and inbred development, genomic and marker-assisted selection, genetic resources, variety evaluation', 2),
  ('crop-physiology-stress', 'Crop physiology and stress biology', 'PHY',
   'Drought, salinity, heat, cold, waterlogging; photosynthesis, source–sink relations, growth analysis, yield formation', 3),
  ('plant-nutrition-soil', 'Plant nutrition and soil science', 'NUT',
   'Nutrient acquisition and use efficiency, micronutrient biofortification, biostimulants, soil fertility, rhizosphere biology', 4),
  ('agricultural-biotechnology', 'Agricultural biotechnology', 'BIO',
   'Genome editing, transformation, tissue culture, molecular markers, biosafety', 5),
  ('plant-protection', 'Plant protection', 'PRO',
   'Host resistance, pathology, entomology, nematology, integrated management with a genetic, molecular or physiological basis', 6),
  ('horticulture-postharvest', 'Horticulture and post-harvest biology', 'HRT',
   'Fruit and vegetable quality traits, ripening, senescence, storage physiology, post-harvest loss', 7);
