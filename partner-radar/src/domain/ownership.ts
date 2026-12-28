/**
 * A person with significant control (PSC) of a company, from the Companies House PSC
 * register. Only what the radar uses is kept: no dates of birth, no home addresses.
 */
export interface Owner {
  companyNumber: string;
  /** Name as registered, e.g. "Mr John Smith" or "MC TOPCO LIMITED". */
  name: string;
  kind: OwnerKind;
  notifiedOn: string | null;
  ceasedOn: string | null;
  naturesOfControl: string[];
  verification: Verification | null;
}

export type OwnerKind = 'individual' | 'corporate' | 'other';

/**
 * Who verified this owner's identity with Companies House. An owner can verify directly,
 * or through an Authorised Corporate Service Provider (ACSP), which in practice is very
 * often their accountant. For the second route the register names the provider and the
 * body that supervises it for anti-money-laundering.
 */
export interface Verification {
  /** Provider as registered, without the trailing "ACSP". */
  provider: string;
  supervisoryBodies: string[];
  verifiedOn: string | null;
}

/** A provider with how many companies' owners it has verified, anywhere in the UK. */
export interface Verifier {
  provider: string;
  supervisoryBodies: string[];
  companiesNationally: number;
}

/** Supervisory bodies whose members are accountants, bookkeepers or tax advisers. */
const ACCOUNTANCY_BODIES: Record<string, string> = {
  'Institute of Chartered Accountants in England and Wales (ICAEW)': 'ICAEW',
  'Association of Chartered Certified Accountants (ACCA)': 'ACCA',
  'Association of Accounting Technicians (AAT)': 'AAT',
  'Institute of Financial Accountants (IFA)': 'IFA',
  'Institute of Chartered Accountants of Scotland (ICAS)': 'ICAS',
  'Institute of Chartered Accountants in Ireland (ICAI)': 'ICAI',
  'Chartered Institute of Management Accountants (CIMA)': 'CIMA',
  'Chartered Institute of Taxation (CIOT)': 'CIOT',
  'Institute of Certified Bookkeepers (ICB)': 'ICB',
  'Association of Taxation Technicians (ATT)': 'ATT',
  'Association of International Accountants (AIA)': 'AIA',
  'International Association of Bookkeepers (IAB)': 'IAB',
};

/** Short names of the accountancy bodies among a provider's supervisors, e.g. ["ICAEW"]. */
export function accountancyBodies(supervisoryBodies: readonly string[]): string[] {
  return supervisoryBodies.map((b) => ACCOUNTANCY_BODIES[b]).filter((b): b is string => Boolean(b));
}

export const isCurrent = (owner: Owner): boolean => owner.ceasedOn === null;

const CONTROL_PHRASES: [RegExp, string][] = [
  [/ownership-of-shares-75-to-100/, 'owns 75% or more of the shares'],
  [/ownership-of-shares-50-to-75/, 'owns more than half of the shares'],
  [/ownership-of-shares-25-to-50/, 'owns between a quarter and half of the shares'],
  [/right-to-share-surplus-assets-75-to-100/, 'is entitled to 75% or more of the partnership’s surplus assets'],
  [/right-to-share-surplus-assets-50-to-75/, 'is entitled to more than half of the partnership’s surplus assets'],
  [/right-to-share-surplus-assets-25-to-50/, 'is entitled to between a quarter and half of the partnership’s surplus assets'],
  [/voting-rights-75-to-100/, 'holds 75% or more of the voting rights'],
  [/voting-rights-50-to-75/, 'holds more than half of the voting rights'],
  [/voting-rights-25-to-50/, 'holds between a quarter and half of the voting rights'],
  [/right-to-appoint-and-remove/, 'can appoint and remove directors'],
  [/significant-influence-or-control/, 'has significant influence or control'],
];

/** The register's control codes in plain words, strongest first. Falls back to a neutral phrase. */
export function describeControl(naturesOfControl: readonly string[]): string {
  for (const [pattern, phrase] of CONTROL_PHRASES) {
    if (naturesOfControl.some((n) => pattern.test(n))) return phrase;
  }
  return 'is a person with significant control';
}
