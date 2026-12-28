import type { Company } from './company';
import { tokens } from './text';

/** SIC 2007: accounting and auditing; bookkeeping; tax consultancy. */
export const ACCOUNTANCY_SIC: Record<string, string> = {
  '69201': 'Accounting and auditing',
  '69202': 'Bookkeeping',
  '69203': 'Tax consultancy',
};

const ACCOUNTANCY_WORDS = new Set(['ACCOUNTANT', 'ACCOUNTANTS', 'ACCOUNTANCY', 'ACCOUNTING', 'BOOKKEEPING', 'BOOKKEEPER', 'BOOKKEEPERS']);

/** Why we believe a register entry is an accountancy practice. */
/**
 * Why an entry is treated as a practice's record. `sic` and `name` are read off the
 * entry itself. `own-name` means the entry holds exactly the name the practice is known
 * by on the register (as an identity-verification provider, or after "c/o") while
 * declaring no accountancy code of its own: no limited liability partnership files one.
 * `bodies` are the accountancy bodies that supervise it as a provider, if any.
 */
export type AccountancyEvidence = { kind: 'sic'; primary: boolean; codes: string[] } | { kind: 'name'; word: string } | { kind: 'own-name'; bodies: string[] };

export type LegalForm = 'limited company' | 'limited liability partnership' | 'public limited company';

const FORM_BY_SUFFIX: Readonly<Record<string, LegalForm>> = {
  LTD: 'limited company',
  LIMITED: 'limited company',
  LLP: 'limited liability partnership',
  PLC: 'public limited company',
};

/** The legal form a name ends with ("Ltd", "LLP"), or null for a name that carries none. */
export function legalForm(name: string): LegalForm | null {
  return FORM_BY_SUFFIX[tokens(name).at(-1) ?? ''] ?? null;
}

/**
 * A registered name in one spelling, so that "X LTD" and "X Limited" are equal, or null
 * for a name with no legal form. No two bodies on the register may hold the same name,
 * so two names equal in this form are one body.
 */
export function registeredName(name: string): string | null {
  const form = legalForm(name);
  return form ? `${tokens(name).slice(0, -1).join(' ')} / ${form}` : null;
}

/** What to say of a practice whose own register entry was not found. It reports what the run saw, not what the practice is. */
export function unmatchedRecordNote(name: string): string {
  const form = legalForm(name);
  return form
    ? `Not read. Its name says it is a ${form}, which would have its own entry at Companies House, but no active entry of that name was among the companies scanned.`
    : 'None matched. Its name has no “Ltd” or “LLP”, as with a partnership or sole practitioner, and those are not on the companies register.';
}

export function nameSaysAccountancy(name: string): string | null {
  return tokens(name).find((t) => ACCOUNTANCY_WORDS.has(t)) ?? null;
}

/**
 * Accountancy evidence for a company. SIC codes are the company's own declaration.
 * Limited liability partnerships do not file SIC codes at all, so for entries with no
 * codes the name is the only evidence the register offers.
 */
export function accountancyEvidence(company: Company): AccountancyEvidence | null {
  const codes = company.sicCodes.filter((c) => c in ACCOUNTANCY_SIC);
  if (codes.length > 0) return { kind: 'sic', primary: company.sicCodes[0] === codes[0], codes };
  if (company.sicCodes.length === 0) {
    const word = nameSaysAccountancy(company.name);
    if (word) return { kind: 'name', word };
  }
  return null;
}

/** Words that describe what a firm is rather than who it is. A brand ends where these begin. */
const DESCRIPTORS = new Set([
  ...ACCOUNTANCY_WORDS,
  'CO',
  'COMPANY',
  'LTD',
  'LIMITED',
  'LLP',
  'PLC',
  'CIC',
  'CHARTERED',
  'CERTIFIED',
  'ACCOUNTS',
  'BOOK',
  'KEEPING',
  'TAX',
  'TAXATION',
  'AUDIT',
  'AUDITORS',
  'PAYROLL',
  'SERVICES',
  'SERVICE',
  'SOLUTIONS',
  'GROUP',
  'HOLDINGS',
  'ASSOCIATES',
  'PARTNERS',
  'PARTNERSHIP',
  'CONSULTING',
  'CONSULTANTS',
  'CONSULTANCY',
  'ADVISERS',
  'ADVISORS',
  'ADVISORY',
  'BUSINESS',
  'PROFESSIONAL',
  'FINANCIAL',
  'FINANCE',
  'MANAGEMENT',
  'TRUSTEES',
  'NOMINEES',
  'SECRETARIES',
  'WEALTH',
  'UK',
  'NW',
  'NORTH',
  'WEST',
  'SOUTH',
  'EAST',
  'THE',
  'AND',
  'REGISTERED',
  'OFFICE',
]);

/** Words that start an address inside a "c/o" line, where the firm's name has ended. */
const PLACE_WORDS = new Set([
  'SUITE',
  'SUITES',
  'UNIT',
  'UNITS',
  'FLOOR',
  'OFFICE',
  'OFFICES',
  'HOUSE',
  'CHAMBERS',
  'BUILDING',
  'BUILDINGS',
  'COURT',
  'EXCHANGE',
  'STREET',
  'ROAD',
  'LANE',
  'PLAZA',
  'CENTRE',
  'PARK',
  'SQUARE',
  'PO',
]);
const NUMBER_LIKE = /^\d+(ST|ND|RD|TH)?[A-Z]?$/;
const LEGAL_SUFFIX = new Set(['LTD', 'LIMITED', 'LLP', 'PLC']);

export interface BrandOptions {
  /** Words of the city's name are not part of a brand ("ADAMS ACCOUNTANTS LIVERPOOL"). */
  cityName?: string;
  /** The text is a "c/o" party, which may run on into an address. */
  party?: boolean;
}

/**
 * The part of a name that identifies the firm: "STUART MCBAIN LTD ACCOUNTANTS" and
 * "STUART MCBAIN LIMITED" share the brand "STUART MCBAIN". Text in brackets and the
 * city name are ignored. Names made only of descriptors keep every word, so
 * "THE ACCOUNTANCY PRACTICE" never collides with another firm.
 */
export function brandOf(name: string, options: BrandOptions = {}): string {
  const cityWords = new Set(tokens(options.cityName ?? ''));
  const words = tokens(name.replace(/\([^)]*\)/g, ' '));
  const brand: string[] = [];
  for (const word of words) {
    if (word === 'THE' && brand.length === 0) continue;
    if (word === 'AND') continue;
    if (DESCRIPTORS.has(word) || cityWords.has(word)) break;
    if (options.party && brand.length > 0 && (NUMBER_LIKE.test(word) || PLACE_WORDS.has(word))) break;
    brand.push(word);
  }
  if (brand.length > 0) return brand.join(' ');
  return words.filter((w) => !LEGAL_SUFFIX.has(w)).join(' ');
}

/** A registered name without its legal suffix, normalised: the form used to match "c/o" text to the register. */
export function coreName(name: string): string {
  return tokens(name.replace(/\([^)]*\)/g, ' '))
    .filter((w) => !LEGAL_SUFFIX.has(w))
    .join(' ');
}
