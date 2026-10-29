import { z } from 'zod';

const ORCID_FORMAT = /^\d{4}-\d{4}-\d{4}-\d{3}[\dX]$/;

// ISO 7064 MOD 11-2, as specified by ORCID for the final check character.
export function orcidChecksumValid(orcid: string): boolean {
  if (!ORCID_FORMAT.test(orcid)) return false;
  const digits = orcid.replace(/-/g, '');
  let total = 0;
  for (const char of digits.slice(0, 15)) {
    total = (total + Number(char)) * 2;
  }
  const remainder = total % 11;
  const result = (12 - remainder) % 11;
  const expected = result === 10 ? 'X' : String(result);
  return digits[15] === expected;
}

// Accepts a bare iD or an https://orcid.org/ URL; always yields the bare iD.
export const orcidSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/^https?:\/\/orcid\.org\//i, '').toUpperCase())
  .refine((value) => ORCID_FORMAT.test(value), {
    message: 'ORCID iD must look like 0000-0000-0000-0000', // preflight-allow: format hint
  })
  .refine(orcidChecksumValid, { message: 'ORCID iD check digit is wrong' });
