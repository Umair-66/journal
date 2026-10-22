// Plain-text templates. Phase 2 moves editable copy into the admin portal;
// until then the wording lives here. No template ever names a reviewer to an
// author or an author to a reviewer.

const SIGNATURE = '\n\n—\nAgriome — Journal of Agricultural Biosciences\nThis mailbox is not monitored.';

export interface Rendered {
  subject: string;
  text: string;
}

export function verifyEmail(p: { givenName: string; link: string }): Rendered {
  return {
    subject: 'Confirm your email address',
    text:
      `Dear ${p.givenName},\n\nPlease confirm your email address to finish setting up your Agriome account:\n\n${p.link}\n\n` +
      `The link expires in 24 hours. If you did not create an account, ignore this message.` +
      SIGNATURE,
  };
}

export function passwordReset(p: { givenName: string; link: string }): Rendered {
  return {
    subject: 'Reset your password',
    text:
      `Dear ${p.givenName},\n\nA password reset was requested for your Agriome account. To choose a new password, open:\n\n${p.link}\n\n` +
      `The link expires in 1 hour and works once. If you did not ask for this, ignore this message; your password is unchanged.` +
      SIGNATURE,
  };
}

export function submissionConfirmation(p: {
  givenName: string;
  reference: string;
  title: string;
  link: string;
}): Rendered {
  return {
    subject: `Submission received: ${p.reference}`,
    text:
      `Dear ${p.givenName},\n\nThank you for submitting "${p.title}" to Agriome. Its reference is ${p.reference}; please quote it in any correspondence.\n\n` +
      `The editors will screen it for scope, completeness and similarity, and you will hear from us when a decision is made. You can follow its progress at:\n\n${p.link}` +
      SIGNATURE,
  };
}

export function coAuthorNotice(p: { givenName: string; reference: string; title: string }): Rendered {
  return {
    subject: `You are listed as an author on ${p.reference}`,
    text:
      `Dear ${p.givenName},\n\nA manuscript listing you as an author, "${p.title}", has been submitted to Agriome under reference ${p.reference}.\n\n` +
      `If you did not agree to be an author of this work, please tell the journal by replying through the contact details on agriome.org, quoting the reference.` +
      SIGNATURE,
  };
}

export function decisionLetter(p: { reference: string; title: string; letter: string; link: string }): Rendered {
  return {
    subject: `Decision on ${p.reference}`,
    text: `${p.letter}\n\nManuscript: ${p.reference} — "${p.title}"\nView the full decision: ${p.link}` + SIGNATURE,
  };
}

export function reviewInvitation(p: {
  givenName: string;
  title: string;
  abstract: string;
  sectionTitle: string;
  respondBy: string;
  reviewDays: number;
  link: string;
}): Rendered {
  return {
    subject: `Invitation to review for Agriome: "${p.title}"`,
    text:
      `Dear ${p.givenName},\n\nThe editors invite you to review the following manuscript for the ${p.sectionTitle} section of Agriome. ` +
      `Review is double-anonymous: you will not learn who the authors are and they will not learn who you are.\n\n` +
      `Title: ${p.title}\n\nAbstract:\n${p.abstract}\n\n` +
      `Please accept or decline by ${p.respondBy}. If you accept, the review is due ${p.reviewDays} days later.\n\n` +
      `Accept or decline here (sign-in required):\n${p.link}\n\n` +
      `If you have a conflict of interest with this work, please decline.` +
      SIGNATURE,
  };
}

export function invitationReminder(p: { givenName: string; title: string; respondBy: string; link: string; overdue: boolean }): Rendered {
  return {
    subject: p.overdue
      ? `Overdue: please respond to a review invitation`
      : `Reminder: review invitation awaiting your response`,
    text:
      `Dear ${p.givenName},\n\nWe have not yet had your response to our invitation to review "${p.title}". ` +
      (p.overdue ? `A response was due on ${p.respondBy}.` : `Please respond by ${p.respondBy}.`) +
      `\n\nAccept or decline here:\n${p.link}` +
      SIGNATURE,
  };
}

export function reviewReminder(p: { givenName: string; title: string; dueDate: string; link: string; overdue: boolean }): Rendered {
  return {
    subject: p.overdue ? `Overdue: your review for Agriome` : `Reminder: your review for Agriome is due soon`,
    text:
      `Dear ${p.givenName},\n\nThis is a reminder about your review of "${p.title}", ` +
      (p.overdue ? `which was due on ${p.dueDate}.` : `due on ${p.dueDate}.`) +
      `\n\nSubmit your report here:\n${p.link}` +
      SIGNATURE,
  };
}

export function editorNotice(p: { reference: string; event: string; detail?: string; link: string }): Rendered {
  return {
    subject: `[${p.reference}] ${p.event}`,
    text: `${p.event}.${p.detail ? `\n\n${p.detail}` : ''}\n\nOpen the submission:\n${p.link}` + SIGNATURE,
  };
}

export function deskRejectTemplate(p: { givenName: string; title: string; reference: string }): string {
  return (
    `Dear ${p.givenName},\n\n` +
    `Thank you for submitting "${p.title}" (${p.reference}) to Agriome.\n\n` +
    `After editorial screening we have decided not to send this manuscript for peer review. ` +
    `[State the reason: outside the journal's scope / does not meet the article-type requirements / similarity above the journal's threshold / incomplete submission.]\n\n` +
    `This decision is final for this version of the manuscript. We are grateful for your interest in the journal.\n\n` +
    `Yours sincerely,\nThe Editors`
  );
}

export function decisionTemplate(p: {
  givenName: string;
  title: string;
  reference: string;
  decision: 'accept' | 'minor_revision' | 'major_revision' | 'reject';
  reviewerComments: string[];
}): string {
  const opening: Record<typeof p.decision, string> = {
    accept: 'We are pleased to tell you that your manuscript has been accepted for publication in Agriome.',
    minor_revision:
      'The reviewers and editors consider your manuscript suitable for publication after minor revision. Please address the comments below and upload a revised manuscript with a point-by-point response.',
    major_revision:
      'The reviewers and editors consider that your manuscript requires major revision before it can be considered further. Please address the comments below and upload a revised manuscript with a point-by-point response. The revision will be returned to the reviewers.',
    reject:
      'After peer review we have decided not to publish your manuscript in Agriome. The reviewers’ comments are below; we hope you find them useful.',
  };
  const comments = p.reviewerComments
    .map((text, i) => `Reviewer ${i + 1}:\n${text}`)
    .join('\n\n');
  return (
    `Dear ${p.givenName},\n\n` +
    `Re: "${p.title}" (${p.reference})\n\n${opening[p.decision]}` +
    (comments ? `\n\n${comments}` : '') +
    `\n\nYours sincerely,\nThe Editors`
  );
}
