/**
 * A company as it appears in the Companies House register snapshot.
 * Every field is copied from the register; nothing here is inferred.
 */
export interface Company {
  /** Eight-character company number, e.g. "08300562". */
  number: string;
  /** Name exactly as registered (upper case on the register). */
  name: string;
  status: CompanyStatus;
  /** The register's own wording, e.g. "Active - Proposal to Strike off". */
  statusText: string;
  /** e.g. "Private Limited Company", "Limited Liability Partnership". */
  category: string;
  address: RegisteredAddress;
  /** ISO date (YYYY-MM-DD), or null when the register holds none. */
  incorporatedOn: string | null;
  accounts: {
    /** e.g. "MICRO ENTITY", "TOTAL EXEMPTION FULL", "DORMANT", "NO ACCOUNTS FILED". */
    category: string;
    nextDue: string | null;
    lastMadeUp: string | null;
  };
  charges: { total: number; outstanding: number };
  /** Five-digit SIC 2007 codes in the order the company listed them. */
  sicCodes: string[];
}

export type CompanyStatus = 'active' | 'strike-off-proposed' | 'insolvency' | 'other';

export interface RegisteredAddress {
  careOf: string;
  line1: string;
  line2: string;
  town: string;
  /** Normalised "L15 5AF" form, or "" when missing or malformed. */
  postcode: string;
}

export function statusFromRegister(text: string): CompanyStatus {
  const t = text.trim().toLowerCase();
  if (t === 'active') return 'active';
  if (t.includes('strike off')) return 'strike-off-proposed';
  if (/liquidation|administration|receiver|voluntary arrangement/.test(t)) return 'insolvency';
  return 'other';
}

export const isActive = (c: Company): boolean => c.status === 'active';

/** Whole years between two ISO dates. Null when the start date is unknown. */
export function yearsBetween(fromIso: string | null, toIso: string): number | null {
  if (!fromIso) return null;
  const ms = Date.parse(toIso) - Date.parse(fromIso);
  return Number.isFinite(ms) ? ms / (365.25 * 24 * 3600 * 1000) : null;
}

export const companiesHouseUrl = (number: string): string =>
  `https://find-and-update.company-information.service.gov.uk/company/${number}`;
