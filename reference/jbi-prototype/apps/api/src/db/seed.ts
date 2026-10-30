import * as bcrypt from 'bcryptjs';
import { q, one } from './db';
import { config } from '../config';

export const DEFAULT_SETTINGS: Record<string, any> = {
  submissions_open: true,
  show_fees_page: true,
  maintenance_notice: '',
  journal: {
    publisher: 'To be confirmed',
    issn_online: 'Pending assignment',
    issn_print: 'Pending assignment',
    abbreviation: 'JBI (proposed)',
    frequency: 'To be determined',
    publishing_model: 'To be confirmed',
    editorial_email: 'To be confirmed',
    editorial_office: 'To be established',
    current_volume: 1,
    current_issue: 1,
    launch_year: 2026,
  },
};

const BOARD: [string, string, string, string, number][] = [
  ['Editor-in-Chief', 'Dr Zaid Chachar', 'The Chinese University of Hong Kong, Shenzhen', 'Biochemistry, molecular biology, plant genetics and genomics', 1],
  ['Deputy Editor', 'Dr Saira Gul', '', '', 2],
  ['Editorial Board Member', 'Dr Feijuan Huang', 'First Affiliated Hospital of Shenzhen University', 'Clinical laboratory science and molecular diagnostics', 3],
  ['Editorial Board Member', 'Dr Yuanzhe Cai', '', '', 4],
  ['Editorial Board Member', 'Dr Sadaruddin Chachar', '', '', 5],
  ['Statistical and Methodological Advisor', 'Dr Yuanzhe Cai', '', 'Statistical and methodological review', 6],
  ['Statistical and Methodological Advisor', 'Uzair Bin Abdul Hameed', '', 'AI, computational methods and data systems', 7],
  ['Research Integrity and Ethics Advisor', 'Dr Sadaruddin Chachar', '', 'Research integrity and publication ethics', 8],
];

export async function seed(log = console.log) {
  for (const [k, v] of Object.entries(DEFAULT_SETTINGS)) {
    await q('INSERT INTO settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO NOTHING', [k, JSON.stringify(v)]);
  }

  if (config.admin.email && config.admin.password) {
    const email = config.admin.email.trim().toLowerCase();
    const existing = await one('SELECT id FROM users WHERE email=$1', [email]);
    if (!existing) {
      if (config.admin.password.length < 12) throw new Error('ADMIN_PASSWORD must be at least 12 characters');
      const hash = await bcrypt.hash(config.admin.password, 12);
      await q(
        `INSERT INTO users(email,password_hash,first_name,last_name,roles,email_verified)
         VALUES ($1,$2,'Site','Administrator',ARRAY['admin','editor','reviewer','author'],true)`,
        [email, hash],
      );
      log(`[seed] created administrator ${email}`);
    }
  }

  const boardCount = await one<{ n: string }>('SELECT count(*) n FROM board_members');
  if (boardCount && Number(boardCount.n) === 0) {
    for (const [role, name, aff, exp, ord] of BOARD) {
      await q('INSERT INTO board_members(role_group,name,affiliation,expertise,ord) VALUES ($1,$2,$3,$4,$5)', [role, name, aff, exp, ord]);
    }
    log('[seed] editorial board loaded from the content guide');
  }

  const annCount = await one<{ n: string }>('SELECT count(*) n FROM announcements');
  if (annCount && Number(annCount.n) === 0) {
    await q(`INSERT INTO announcements(title,body) VALUES
      ('Editorial board appointments in progress','Names, affiliations and responsibilities are published as each appointment is confirmed.'),
      ('Peer-review model and timelines','The journal''s peer-review model, decision categories, confidentiality requirements and appeals procedure are published in the Peer-Review Policy.')`);
  }
}
