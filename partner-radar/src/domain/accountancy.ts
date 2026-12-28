import type { Company } from './company';
import { tokens } from './text';

/** SIC 2007: accounting and auditing; bookkeeping; tax consultancy. */
export const ACCOUNTANCY_SIC: Record<string, string> = {
  '69201': 'Accounting and auditing',
  '69202': 'Bookkeeping',
  '69203': 'Tax consultancy',
};

const ACCOUNTANCY_WORDS = new Set(['ACCOUNTANT', 'ACCOUNTANTS', 'ACCOUNTANCY', 'ACCOUNTING', 'BOOKKEEPING', 'BOOKKEEPER', 'BOOKKEEPERS']);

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

/** The words a registered name ends with to state its legal form. */
export const LEGAL_SUFFIX: ReadonlySet<string> = new Set(Object.keys(FORM_BY_SUFFIX));

/** The legal form a name ends with ("Ltd", "LLP"), or null for a name that carries none. */
export function legalForm(name: string): LegalForm | null {
  return FORM_BY_SUFFIX[tokens(name).at(-1) ?? ''] ?? null;
}

/**
 * A registered name in one spelling, so that "X LTD" and "X Limited" are equal, or null
 * for a name with no legal form. Punctuation is dropped, so on rare occasions two bodies
 * are equal in this form ("B.H. ACCOUNTANCY" and "B & H ACCOUNTANCY"); `nameAsWritten`
 * tells those apart.
 */
export function registeredName(name: string): string | null {
  const form = legalForm(name);
  return form ? `${tokens(name).slice(0, -1).join(' ')} / ${form}` : null;
}

/**
 * A name as the register writes it, for telling two entries apart that differ only in
 * punctuation ("B.H. ACCOUNTANCY LIMITED" and "B & H ACCOUNTANCY LIMITED" are two bodies):
 * capitals, single spaces, "LTD" spelled out, nothing else changed.
 */
export function nameAsWritten(name: string): string {
  return name
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/ LTD\.?$/, ' LIMITED');
}

/** The date a company gave up a name (ISO), if it once held this one and does not hold it now. */
export function heldUntil(company: Company, name: string): string | null {
  if (nameAsWritten(company.name) === nameAsWritten(name)) return null;
  const spelled = registeredName(name);
  const once = company.formerNames.find(
    (former) => nameAsWritten(former.name) === nameAsWritten(name) || (spelled !== null && registeredName(former.name) === spelled),
  );
  return once?.until ?? null;
}

/**
 * Why a body whose name states a legal form is shown without its register entry. Said one
 * way everywhere: it reports what the run saw, not what the practice is. "Exactly one"
 * because the run leaves a name alone both when no entry holds it and when two could be it.
 */
export const whyNotRead = (form: LegalForm): string =>
  `its name says it is a ${form}, which would have its own entry at Companies House, but the companies scanned do not hold exactly one active entry of that name`;

/** What to say of a practice whose own register entry was not found. */
export function unmatchedRecordNote(name: string): string {
  const form = legalForm(name);
  return form
    ? `Not read: ${whyNotRead(form)}.`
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
