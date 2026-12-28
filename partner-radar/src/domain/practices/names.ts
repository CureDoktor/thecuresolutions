import { coreName, nameSaysAccountancy, registeredName } from '../accountancy';
import { isActive, yearsBetween, type Company } from '../company';
import { normalise, tokens } from '../text';
import { pushTo } from './collections';
import type { Mention, PracticeEntity } from './types';

const FULL_ACCOUNTS = new Set([
  'TOTAL EXEMPTION FULL',
  'UNAUDITED ABRIDGED',
  'SMALL',
  'MEDIUM',
  'FULL',
  'GROUP',
  'AUDIT EXEMPTION SUBSIDIARY',
  'AUDITED ABRIDGED',
]);

/**
 * How much a register entry looks like the practice itself rather than a side company:
 * accountancy as the main activity, a name that says so, accounts of some substance, and age.
 */
export function entityStrength(e: PracticeEntity, asOf: string): number {
  const { company, evidence } = e;
  let score = evidence.kind === 'sic' ? (evidence.primary ? 3 : 1) : 2;
  if (nameSaysAccountancy(company.name)) score += 2;
  if (FULL_ACCOUNTS.has(company.accounts.category)) score += 3;
  else if (company.accounts.category === 'MICRO ENTITY') score += 2;
  return score + Math.min(4, (yearsBetween(company.incorporatedOn, asOf) ?? 0) / 5);
}

const LEGAL_SUFFIX = new Set(['LTD', 'LIMITED', 'LLP', 'PLC']);

/**
 * Every active company by its registered name in one spelling (see `registeredName`).
 * A name that two entries hold is left out: it cannot say which of them is meant.
 */
export function indexRegisteredNames(companies: Iterable<Company>): Map<string, Company> {
  const seen = new Map<string, Company | null>();
  for (const company of companies) {
    if (!isActive(company)) continue;
    const key = registeredName(company.name);
    if (!key) continue;
    const held = seen.get(key);
    if (held === undefined) seen.set(key, company);
    else if (held && held.number !== company.number) seen.set(key, null);
  }
  const index = new Map<string, Company>();
  for (const [key, company] of seen) if (company) index.set(key, company);
  return index;
}

/**
 * Matches "c/o" text to an accountancy entry anywhere on the register, by the entry's
 * full name: "WILLIAMSON CROFT LIVERPOOL LIMITED 1 OLD HALL STREET" starts with the
 * registered name "WILLIAMSON CROFT (LIVERPOOL) LIMITED". At least two words must match.
 */
export function matchNational(mentions: Mention[], national: ReadonlyMap<string, Company>): Company | null {
  const tally = new Map<string, { company: Company; count: number }>();
  for (const m of mentions) {
    const words = tokens(m.party).filter((w) => !LEGAL_SUFFIX.has(w));
    for (let length = Math.min(words.length, 7); length >= 2; length--) {
      const company = national.get(words.slice(0, length).join(' '));
      if (company && isActive(company)) {
        const entry = tally.get(company.number) ?? { company, count: 0 };
        entry.count++;
        tally.set(company.number, entry);
        break;
      }
    }
  }
  const best = [...tally.values()].sort((a, b) => b.count - a.count || a.company.number.localeCompare(b.company.number))[0];
  return best ? best.company : null;
}

/**
 * Builds the lookup that matches "c/o" text and provider names to the register:
 * registered name, without its legal suffix, → entry.
 *
 * A name also answers to its form without brackets ("WILLIAMSON CROFT (LIVERPOOL)" →
 * "WILLIAMSON CROFT"), but only when that short form belongs to one company. A group
 * with "BK PLUS LIMITED" and "BK PLUS (BIRMINGHAM) LIMITED" must never have one
 * mistaken for the other.
 */
export function indexNationalAccountancy(companies: Iterable<Company>): Map<string, Company> {
  const exact = new Map<string, Company>();
  const short = new Map<string, Company[]>();
  for (const company of companies) {
    const full = normalise(company.name)
      .split(' ')
      .filter((w) => !LEGAL_SUFFIX.has(w))
      .join(' ');
    const existing = exact.get(full);
    // Two entries can share a name ("X LTD", "X LLP"); keep the older so the result is stable.
    if (!existing || (company.incorporatedOn ?? '9') < (existing.incorporatedOn ?? '9')) exact.set(full, company);
    const withoutBrackets = coreName(company.name);
    if (withoutBrackets !== full) pushTo(short, withoutBrackets, company);
  }
  const index = new Map(exact);
  for (const [key, candidates] of short) {
    const only = candidates[0];
    if (candidates.length === 1 && only && !index.has(key)) index.set(key, only);
  }
  return index;
}
