// Every email and letter the platform writes, as editable templates.
//
// The admin portal can override any of them (email_templates); these are the
// defaults. Placeholders are {{name}}; each template lists the variables it
// receives. No template ever names a reviewer to an author or an author to a
// reviewer — the variables passed in make that impossible.

export interface Rendered {
  subject: string;
  text: string;
}

export interface TemplateDef {
  kind: 'email' | 'letter';
  description: string;
  variables: string[];
  subject: string;
  body: string;
}

// The journal's own name goes in every message: {{journal}} (the name) and
// {{journal_short}} (its short code) are supplied by TemplateService for the
// journal the mail is sent for (Phase 9), as is {{site}} (its domain).
export const JOURNAL_VARIABLES = ['journal', 'journal_short', 'site'] as const;
export const SIGNATURE = '\n\n—\n{{journal}}\nThis mailbox is not monitored.';

export const TEMPLATES = {
  verify_email: {
    kind: 'email',
    description: 'Sent on registration: confirm the email address.',
    variables: ['given_name', 'link'],
    subject: 'Confirm your email address',
    body:
      'Dear {{given_name}},\n\nPlease confirm your email address to finish setting up your {{journal_short}} account:\n\n{{link}}\n\n' +
      'The link expires in 24 hours. If you did not create an account, ignore this message.',
  },
  password_reset: {
    kind: 'email',
    description: 'Password reset link (also used when an admin forces a reset).',
    variables: ['given_name', 'link'],
    subject: 'Reset your password',
    body:
      'Dear {{given_name}},\n\nA password reset was requested for your {{journal_short}} account. To choose a new password, open:\n\n{{link}}\n\n' +
      'The link expires in 1 hour and works once. If you did not ask for this, ignore this message; your password is unchanged.',
  },
  account_created: {
    kind: 'email',
    description: 'Sent when a Journal Manager creates an account: choose a password.',
    variables: ['given_name', 'link'],
    subject: 'Your {{journal_short}} account',
    body:
      'Dear {{given_name}},\n\nAn account has been created for you on the {{journal_short}} editorial system. To choose a password and sign in, open:\n\n{{link}}\n\n' +
      'The link expires in 72 hours and works once.',
  },
  submission_confirmation: {
    kind: 'email',
    description: 'To the submitting author when a manuscript is submitted.',
    variables: ['given_name', 'reference', 'title', 'link'],
    subject: 'Submission received: {{reference}}',
    body:
      'Dear {{given_name}},\n\nThank you for submitting "{{title}}" to {{journal}}. Its reference is {{reference}}; please quote it in any correspondence.\n\n' +
      'The editors will screen it for scope, completeness and similarity, and you will hear from us when a decision is made. You can follow its progress at:\n\n{{link}}',
  },
  co_author_notice: {
    kind: 'email',
    description: 'To every other listed author when a manuscript is submitted.',
    variables: ['given_name', 'reference', 'title'],
    subject: 'You are listed as an author on {{reference}}',
    body:
      'Dear {{given_name}},\n\nA manuscript listing you as an author, "{{title}}", has been submitted to {{journal}} under reference {{reference}}.\n\n' +
      'If you did not agree to be an author of this work, please tell the journal through the contact details on {{site}}, quoting the reference.',
  },
  decision_letter: {
    kind: 'email',
    description: 'Carries an editorial decision letter to the author.',
    variables: ['letter', 'reference', 'title', 'link'],
    subject: 'Decision on {{reference}}',
    body: '{{letter}}\n\nManuscript: {{reference}} — "{{title}}"\nView the full decision: {{link}}',
  },
  review_invitation: {
    kind: 'email',
    description: 'Invites a reviewer. Title and abstract only — never the authors.',
    variables: ['given_name', 'title', 'abstract', 'section', 'respond_by', 'review_days', 'link'],
    subject: 'Invitation to review for {{journal_short}}: "{{title}}"',
    body:
      'Dear {{given_name}},\n\nThe editors invite you to review the following manuscript for the {{section}} section of {{journal}}. ' +
      'Review is double-anonymous: you will not learn who the authors are and they will not learn who you are.\n\n' +
      'Title: {{title}}\n\nAbstract:\n{{abstract}}\n\n' +
      'Please accept or decline by {{respond_by}}. If you accept, the review is due {{review_days}} days later.\n\n' +
      'Accept or decline here (sign-in required):\n{{link}}\n\n' +
      'If you have a conflict of interest with this work, please decline.',
  },
  invitation_reminder: {
    kind: 'email',
    description: 'Reminder before the invitation response is due.',
    variables: ['given_name', 'title', 'respond_by', 'link'],
    subject: 'Reminder: review invitation awaiting your response',
    body:
      'Dear {{given_name}},\n\nWe have not yet had your response to our invitation to review "{{title}}". Please respond by {{respond_by}}.\n\nAccept or decline here:\n{{link}}',
  },
  invitation_overdue: {
    kind: 'email',
    description: 'Reminder after the invitation response was due.',
    variables: ['given_name', 'title', 'respond_by', 'link'],
    subject: 'Overdue: please respond to a review invitation',
    body:
      'Dear {{given_name}},\n\nWe have not yet had your response to our invitation to review "{{title}}". A response was due on {{respond_by}}.\n\nAccept or decline here:\n{{link}}',
  },
  review_reminder: {
    kind: 'email',
    description: 'Reminder before a review is due.',
    variables: ['given_name', 'title', 'due_date', 'link'],
    subject: 'Reminder: your review for {{journal_short}} is due soon',
    body: 'Dear {{given_name}},\n\nThis is a reminder about your review of "{{title}}", due on {{due_date}}.\n\nSubmit your report here:\n{{link}}',
  },
  review_overdue: {
    kind: 'email',
    description: 'Reminder after a review was due.',
    variables: ['given_name', 'title', 'due_date', 'link'],
    subject: 'Overdue: your review for {{journal_short}}',
    body: 'Dear {{given_name}},\n\nThis is a reminder about your review of "{{title}}", which was due on {{due_date}}.\n\nSubmit your report here:\n{{link}}',
  },
  review_cancelled: {
    kind: 'email',
    description: 'Tells a reviewer their review is no longer needed.',
    variables: ['given_name'],
    subject: 'Review no longer needed',
    body:
      'Dear {{given_name}},\n\nThe editors no longer need your review of the manuscript we invited you to assess. Thank you for your time; there is nothing further for you to do.',
  },
  revision_confirmation: {
    kind: 'email',
    description: 'To the author when a revision is resubmitted.',
    variables: ['given_name', 'reference', 'title', 'link'],
    subject: 'Revision received: {{reference}}',
    body: 'Dear {{given_name}},\n\nThank you for your revised manuscript "{{title}}" ({{reference}}). It has been returned to review.\n\n{{link}}',
  },
  editor_notice: {
    kind: 'email',
    description: 'Workflow notices to editors (new submission, reviewer responses, escalations…).',
    variables: ['reference', 'event', 'detail', 'link'],
    subject: '[{{reference}}] {{event}}',
    body: '{{event}}.\n\n{{detail}}\n\nOpen the submission:\n{{link}}',
  },
  contact_message: {
    kind: 'email',
    description: 'A message from the public contact form, to the editorial office. Reply to the sender’s address in the text, not to this email.',
    variables: ['name', 'email', 'topic', 'message'],
    subject: 'Contact form: {{topic}}',
    body:
      'A message from the journal website’s contact form.\n\nFrom: {{name}} <{{email}}>\nTopic: {{topic}}\n\n{{message}}\n\n' +
      'To answer, write to {{email}} from the editorial mailbox; replies to this message go nowhere. It is also in the admin portal under Messages.',
  },
  production_notice: {
    kind: 'email',
    description: 'Production steps: copyedit or proof ready for the author, author response, publication.',
    variables: ['given_name', 'reference', 'title', 'event', 'detail', 'link'],
    subject: '[{{reference}}] {{event}}',
    body: 'Dear {{given_name}},\n\n{{event}}: "{{title}}".\n\n{{detail}}\n\n{{link}}',
  },
  issue_countdown: {
    kind: 'email',
    description: 'Alert when a scheduled issue is short of research articles.',
    variables: ['issue', 'scheduled_for', 'weeks', 'count', 'minimum', 'link'],
    subject: 'Issue {{issue}} is short: {{count}} of {{minimum}} research articles, {{weeks}} weeks to go',
    body:
      'Issue {{issue}} is scheduled for {{scheduled_for}}, {{weeks}} weeks from now. It has {{count}} accepted research article(s); ' +
      'HEC requires at least {{minimum}} per issue.\n\nAssemble the issue:\n{{link}}',
  },
  compliance_alert: {
    kind: 'email',
    description: 'Alert to the Editor-in-Chief and Journal Managers: a failed deposit, or a published article that no longer passes the publish gate.',
    variables: ['event', 'detail', 'link'],
    subject: '{{journal_short}} compliance alert: {{event}}',
    body: '{{event}}.\n\n{{detail}}\n\nCheck the compliance page:\n{{link}}',
  },
  // Phase 9: the platform's messages to a journal's owner.
  journal_welcome: {
    kind: 'email',
    description: 'To a new journal’s owner: the journal exists, in trial; finish setting it up.',
    variables: ['given_name', 'link', 'trial_days', 'admin'],
    subject: '{{journal}} is ready to set up',
    body:
      'Dear {{given_name}},\n\n{{journal}} has been created, with a free trial of {{trial_days}} days. To sign in and set it up, open:\n\n{{link}}\n\n' +
      'Its administration pages are at {{admin}}. A checklist there shows what is left: the ISSN, the editorial board, the policies and the journal’s own domain.',
  },
  billing_notice: {
    kind: 'email',
    description: 'To a journal’s owner about its subscription: a payment failed, the journal was suspended or reinstated.',
    variables: ['given_name', 'event', 'detail', 'link'],
    subject: '{{journal}}: {{event}}',
    body: 'Dear {{given_name}},\n\n{{event}}.\n\n{{detail}}\n\nThe journal’s plan and invoices:\n{{link}}',
  },
  letter_desk_reject: {
    kind: 'letter',
    description: 'Pre-filled desk-rejection letter. The editor edits it before sending.',
    variables: ['given_name', 'title', 'reference'],
    subject: '',
    body:
      'Dear {{given_name}},\n\nThank you for submitting "{{title}}" ({{reference}}) to {{journal}}.\n\n' +
      'After editorial screening we have decided not to send this manuscript for peer review. ' +
      "[State the reason: outside the journal's scope / does not meet the article-type requirements / similarity above the journal's threshold / incomplete submission.]\n\n" +
      'This decision is final for this version of the manuscript. We are grateful for your interest in the journal.\n\nYours sincerely,\nThe Editors',
  },
  letter_accept: {
    kind: 'letter',
    description: 'Pre-filled acceptance letter. {{reviewer_comments}} lists the reviewers’ comments for the author as Reviewer 1, 2…',
    variables: ['given_name', 'title', 'reference', 'reviewer_comments'],
    subject: '',
    body:
      'Dear {{given_name}},\n\nRe: "{{title}}" ({{reference}})\n\nWe are pleased to tell you that your manuscript has been accepted for publication in {{journal}}.\n\n{{reviewer_comments}}\n\nYours sincerely,\nThe Editors',
  },
  letter_minor_revision: {
    kind: 'letter',
    description: 'Pre-filled minor-revision letter.',
    variables: ['given_name', 'title', 'reference', 'reviewer_comments'],
    subject: '',
    body:
      'Dear {{given_name}},\n\nRe: "{{title}}" ({{reference}})\n\nThe reviewers and editors consider your manuscript suitable for publication after minor revision. ' +
      'Please address the comments below and upload a revised manuscript with a point-by-point response.\n\n{{reviewer_comments}}\n\nYours sincerely,\nThe Editors',
  },
  letter_major_revision: {
    kind: 'letter',
    description: 'Pre-filled major-revision letter.',
    variables: ['given_name', 'title', 'reference', 'reviewer_comments'],
    subject: '',
    body:
      'Dear {{given_name}},\n\nRe: "{{title}}" ({{reference}})\n\nThe reviewers and editors consider that your manuscript requires major revision before it can be considered further. ' +
      'Please address the comments below and upload a revised manuscript with a point-by-point response. The revision will be returned to the reviewers.\n\n{{reviewer_comments}}\n\nYours sincerely,\nThe Editors',
  },
  letter_reject: {
    kind: 'letter',
    description: 'Pre-filled rejection-after-review letter.',
    variables: ['given_name', 'title', 'reference', 'reviewer_comments'],
    subject: '',
    body:
      'Dear {{given_name}},\n\nRe: "{{title}}" ({{reference}})\n\nAfter peer review we have decided not to publish your manuscript in {{journal}}. ' +
      'The reviewers’ comments are below; we hope you find them useful.\n\n{{reviewer_comments}}\n\nYours sincerely,\nThe Editors',
  },
} satisfies Record<string, TemplateDef>;

export type TemplateKey = keyof typeof TEMPLATES;
export type TemplateVars = Record<string, string | number | null | undefined>;

export function isTemplateKey(key: string): key is TemplateKey {
  return Object.prototype.hasOwnProperty.call(TEMPLATES, key);
}

// {{name}} → value. Unknown placeholders render empty; blank lines left by an
// empty value are collapsed.
export function fill(text: string, vars: TemplateVars): string {
  return text
    .replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (_, name: string) => String(vars[name] ?? ''))
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// "Reviewer 1:\n…\n\nReviewer 2:\n…" — numbered, never named.
export function reviewerCommentsBlock(comments: string[]): string {
  return comments.map((text, i) => `Reviewer ${i + 1}:\n${text}`).join('\n\n');
}
