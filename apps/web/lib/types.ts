import type {
  ArticleType,
  ContributorView,
  DecisionKind,
  SubmissionFileView,
  SubmissionStage,
} from '@agriome/shared';

export interface Section {
  id: number;
  slug: string;
  title: string;
  abbreviation: string;
  scope: string;
  accepts_submissions: boolean;
  subtopics: string[];
}

export interface ChecklistItem {
  key: string;
  text: string;
}

// Mirrors AuthorSubmissionView in apps/api/src/submissions/views/author-view.ts.
export interface AuthorSubmission {
  id: string;
  reference: string | null;
  stage: SubmissionStage;
  section: { id: number; title: string };
  article_type: ArticleType;
  subtopic: string | null;
  title: string;
  abstract: string;
  keywords: string[];
  current_round: number;
  submitted_at: string | null;
  withdrawn_at: string | null;
  contributors: ContributorView[];
  declarations: Record<string, string | null>;
  files: SubmissionFileView[];
  missing: string[];
  decisions: { round_number: number; decision: DecisionKind; letter_to_author: string; decided_at: string }[];
  reviews: { round_number: number; reviewer: string; comments: string; attachment?: { id: string; name: string } }[];
  timeline: { at: string; event: string }[];
  production: {
    id: string;
    stage: 'copyediting' | 'proofreading';
    version: number;
    file_id: string;
    file_name: string;
    uploaded_at: string;
    note: string | null;
    author_response: 'approved' | 'changes_requested' | null;
    author_comment: string | null;
    editor_signed_off: boolean;
  }[];
  article: { doi: string | null; slug: string; published_at: string | null } | null;
}

export interface SubmissionSummary {
  id: string;
  reference: string | null;
  title: string;
  stage: SubmissionStage;
  article_type: ArticleType;
  section_title: string;
  submitted_at: string | null;
  updated_at: string;
}
