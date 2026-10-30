export const JOURNAL = 'Journal of Bioscience Integration';

export const ARTICLE_TYPES = [
  'Original Research Article', 'Review Article', 'Systematic Review and Meta-Analysis', 'Short Communication', 'Brief Report',
  'Methods and Technical Report', 'Data and Protocol Article', 'Perspective and Commentary', 'Case Report and Case Series', 'Editorial',
];

export const AREAS: [string, string[]][] = [
  ['Agricultural and Plant Sciences', ['Crop physiology, growth, development, and productivity', 'Plant genetics, genomics, and molecular breeding', 'Crop improvement, genetic diversity, and germplasm characterization', 'Plant responses to drought, salinity, heavy metals, and other environmental stresses', 'Plant molecular biology, gene regulation, and functional genomics', 'Plant nutrition, nutrient-use efficiency, and biofortification', 'Plant–microbe interactions and plant disease resistance', 'Sustainable agriculture and agricultural biotechnology']],
  ['Molecular Biology, Biochemistry, and Genetics', ['Molecular and cellular biology', 'Biochemistry and chemical biology', 'Gene expression, transcriptional regulation, and signaling pathways', 'Genetics, genomics, epigenetics, and functional genomics', 'Protein structure, function, and interactions', 'Molecular mechanisms underlying biological traits and diseases', 'Genetic engineering, genome editing, and gene-function analysis', 'Molecular evolution and biological diversity']],
  ['Biotechnology and Biological Engineering', ['Agricultural, industrial, and environmental biotechnology', 'Genetic engineering and genome-editing technologies', 'Synthetic biology and biological system design', 'Bioprocess development and optimization', 'Enzyme biotechnology and microbial production systems', 'Biomaterials and bio-based technologies', 'Novel biological assays and laboratory methods', 'Biotechnology applications in agriculture, industry, and healthcare']],
  ['Microbiology and Infectious Diseases', ['Environmental, agricultural, industrial, and medical microbiology', 'Bacterial, viral, fungal, and other microbial systems', 'Microbial ecology and community dynamics', 'Host–microbe interactions and microbial pathogenesis', 'Antimicrobial resistance and molecular epidemiology', 'Microbial genomics and metagenomics', 'Pathogen detection, characterization, and surveillance', 'Beneficial microorganisms, biocontrol, and microbial biotechnology']],
  ['Environmental Science and Biological Sustainability', ['Environmental microbiology and microbial ecology', 'Soil biology, soil health, and nutrient cycling', 'Environmental contamination and biological risk assessment', 'Bioremediation and biological waste treatment', 'Water quality and environmental monitoring', 'Environmental toxicology and biological responses to pollutants', 'Climate-related effects on biological systems', 'Sustainable agricultural and environmental management']],
  ['Artificial Intelligence, Bioinformatics, and Computational Biology', ['Artificial intelligence and machine learning in biological research', 'Bioinformatics, computational biology, and biological data science', 'Genome-wide association studies and genetic data analysis', 'Predictive modeling of biological and agricultural traits', 'Multi-omics integration and systems biology', 'Computational genomics, proteomics, and metabolomics', 'Biological network analysis and molecular modeling', 'Digital tools for agriculture, biotechnology, and biomedical research']],
  ['Biomedical Science and Molecular Diagnostics', ['Molecular mechanisms of human disease', 'Cellular biology, immunology, and disease pathogenesis', 'Biomarker discovery and validation', 'Molecular diagnostics and pathogen detection', 'Proteomics, metabolomics, and translational omics', 'Drug discovery, pharmacology, and therapeutic mechanisms', 'Natural products and bioactive compounds', 'Precision medicine and clinically relevant biological research']],
  ['Public Health and Environmental Surveillance', ['Wastewater-based epidemiology', 'Environmental surveillance of infectious diseases', 'Molecular epidemiology and pathogen monitoring', 'Environmental health and exposure assessment', 'Population-level biological surveillance', 'Molecular and computational approaches to disease monitoring', 'Environmental determinants of health', 'Data-driven approaches to public health challenges']],
  ['Integrative and Translational Bioscience', ['Research integrating multiple biological disciplines', 'Translation of molecular discoveries into practical applications', 'Interactions among genes, proteins, cells, organisms, and environments', 'Integrative approaches to agriculture, ecology, and health', 'Emerging biological technologies and interdisciplinary methods', 'Cross-disciplinary studies linking fundamental and applied science']],
];
export const SUBJECT_AREAS = AREAS.map((a) => a[0]);

export const CHECKLIST: [string, string][] = [
  ['scope', 'The manuscript fits the journal’s aims and scope.'],
  ['approved', 'All authors have approved the submitted manuscript.'],
  ['original', 'The work is original, appropriately attributed, and not under consideration elsewhere.'],
  ['complete', 'Figures, tables, and references are complete.'],
  ['ethics', 'Relevant ethics approval and consent information is included.'],
  ['funding', 'Funding sources and competing interests are disclosed.'],
  ['contributions', 'Author contributions and data availability are stated.'],
  ['permissions', 'Required permissions and reporting checklists are supplied.'],
  ['corresponding', 'Corresponding-author details are accurate.'],
];

export const STATUS: Record<string, [string, string]> = {
  draft: ['Draft', 'pa'], submitted: ['Submitted', 'pa'], with_editor: ['With editor', 'p2'], under_review: ['Under review', 'p2'],
  revision_requested: ['Revision requested', 'warn'], revised: ['Revision submitted', 'p3'], accepted: ['Accepted', 'good'],
  rejected: ['Rejected', 'bad'], withdrawn: ['Withdrawn', 'pa'], published: ['Published', 'good'],
  invited: ['Invited', 'warn'], declined: ['Declined', 'pa'], completed: ['Completed', 'good'], cancelled: ['Cancelled', 'pa'],
  active: ['Active', 'good'], suspended: ['Suspended', 'bad'],
};

export const DECISION_LABEL: Record<string, string> = {
  accept: 'Accept', minor_revision: 'Minor revision', major_revision: 'Major revision', reject: 'Reject', desk_reject: 'Reject without external review',
};

export const FILE_KIND_LABEL: Record<string, string> = {
  manuscript: 'Manuscript', figure: 'Figure', table: 'Table', supplementary: 'Supplementary', cover_letter: 'Cover letter',
  response_to_reviewers: 'Response to reviewers', revised_tracked: 'Revised (tracked changes)', revised_clean: 'Revised (clean)',
  review_attachment: 'Review attachment', article_pdf: 'Article PDF', other: 'Other',
};

export const EVENT_LABEL: Record<string, string> = {
  draft_created: 'Draft started', submitted: 'Submitted', status: 'Status update', editor_assigned: 'Editor assigned', reviewer_invited: 'Reviewer invited',
  review_accepted: 'Reviewer accepted', review_declined: 'Reviewer declined', review_completed: 'Review completed', review_cancelled: 'Review cancelled',
  decision: 'Decision', revision_submitted: 'Revision submitted', withdrawn: 'Withdrawn', published: 'Published', note: 'Editor note',
};

export const BOARD_GROUPS = ['Editor-in-Chief', 'Deputy Editor', 'Associate Editor', 'Section Editor', 'Editorial Board Member', 'Statistical and Methodological Advisor', 'Research Integrity and Ethics Advisor', 'Managing Editor'];
