import { accountancyEvidence, coreName, LEGAL_SUFFIX, legalForm, nameAsWritten, registeredName } from '../accountancy';
import { isActive, type Company } from '../company';
import { normalise, tokens } from '../text';
import { pushTo } from './collections';

/** A register entry that a name was matched to, and what the match rests on. */
export interface NameMatch {
  entry: Company;
  /**
   * - `exact`: the entry holds this registered name, legal form included. It is the body the name refers to.
   * - `former`: no active entry holds the name now, and this one held it until it was renamed. The same body.
   * - `loose`: an accountancy entry whose name, without its legal form or a bracketed place, is
   *   the name written. That is a company of the same name, and reason to think the name is an
   *   accountant's. It is not proof that it is the same firm: see `isSameBody`.
   */
  how: 'exact' | 'former' | 'loose';
}

/** True when the match says the entry is the body named, not a company that shares its name. */
export const isSameBody = (match: NameMatch | null): match is NameMatch => match !== null && match.how !== 'loose';

/**
 * Answers one question about the rows a run scanned: which register entry does this
 * name mean? Every rule about matching a name to an entry lives here.
 */
export interface ScannedRegister {
  /** The entry behind a name the register itself gives, such as a provider's. */
  named(name: string): NameMatch | null;
  /** The entry that text written after "c/o" starts with: "Williamson Croft Liverpool Limited 1 Old Hall Street". */
  writtenAs(text: string): NameMatch | null;
}

/** The start of a line up to and including the first legal form: "Smith Tax Ltd" out of "Smith Tax Ltd, 4 Castle Street". */
const BODY_AT_START = new RegExp(`^.*?\\b(?:${[...LEGAL_SUFFIX].join('|')})\\b`, 'i');

/**
 * @param area     every company in the postcode areas the run read
 * @param national entries read wherever in the UK they are registered: those with accountancy
 *                 evidence, and every limited liability partnership (which files no SIC code)
 */
export function scannedRegister(area: Iterable<Company>, national: Iterable<Company>): ScannedRegister {
  // Exact: every active entry by its name as written, and by its name in one spelling.
  // A key two entries hold cannot say which is meant, and is left answering to neither.
  const written = new Map<string, Company | null>();
  const spelled = new Map<string, Company | null>();
  // Former: the same two ways, over the names entries held before. A provider is listed under the name it was approved in.
  const onceWritten = new Map<string, Company | null>();
  const onceSpelled = new Map<string, Company | null>();
  const hold = (index: Map<string, Company | null>, key: string | null, company: Company) => {
    if (!key) return;
    const held = index.get(key);
    if (held === undefined) index.set(key, company);
    else if (held && held.number !== company.number) index.set(key, null);
  };
  const note = (company: Company) => {
    if (!isActive(company)) return;
    hold(written, nameAsWritten(company.name), company);
    hold(spelled, registeredName(company.name), company);
    for (const former of company.formerNames) {
      hold(onceWritten, nameAsWritten(former.name), company);
      hold(onceSpelled, registeredName(former.name), company);
    }
  };
  for (const company of area) note(company);

  // Loose: accountancy entries by name without the legal form. A name also answers to its
  // form without brackets ("WILLIAMSON CROFT (LIVERPOOL)" as "WILLIAMSON CROFT"), but only
  // when one entry has that short form: "BK PLUS" must never mean "BK PLUS (BIRMINGHAM)".
  const loose = new Map<string, Company>();
  const short = new Map<string, Company[]>();
  for (const company of national) {
    note(company);
    if (!accountancyEvidence(company)) continue;
    const full = normalise(company.name)
      .split(' ')
      .filter((word) => !LEGAL_SUFFIX.has(word))
      .join(' ');
    const existing = loose.get(full);
    // Two entries can share a name ("X LTD", "X LLP"); keep the older so the result is stable.
    if (!existing || (company.incorporatedOn ?? '9') < (existing.incorporatedOn ?? '9')) loose.set(full, company);
    const withoutBrackets = coreName(company.name);
    if (withoutBrackets !== full) pushTo(short, withoutBrackets, company);
  }
  for (const [key, candidates] of short) {
    const only = candidates[0];
    if (candidates.length === 1 && only && !loose.has(key)) loose.set(key, only);
  }

  // As written first: "B.H. ACCOUNTANCY LIMITED" and "B & H ACCOUNTANCY LIMITED" are one name once punctuation is dropped.
  const exactly = (name: string): NameMatch | null => {
    const asWritten = nameAsWritten(name);
    const asSpelled = registeredName(name) ?? '';
    const now = written.get(asWritten) ?? spelled.get(asSpelled);
    if (now) return { entry: now, how: 'exact' };
    // A name somebody holds today is theirs, even where it cannot be told whose. Only a name nobody holds is read as a former one.
    if (now === null) return null;
    const once = onceWritten.get(asWritten) ?? onceSpelled.get(asSpelled);
    return once ? { entry: once, how: 'former' } : null;
  };
  const loosely = (key: string): NameMatch | null => {
    const entry = loose.get(key);
    return entry && isActive(entry) && accountancyEvidence(entry) ? { entry, how: 'loose' } : null;
  };

  return {
    named: (name) => (legalForm(name) ? exactly(name) : loosely(coreName(name))),

    writtenAs(text) {
      // Text that states a legal form names one registered body: the words up to and including it.
      const body = BODY_AT_START.exec(text)?.[0];
      if (body && legalForm(body) && tokens(body).length > 1) return exactly(body);
      // Otherwise the longest opening run of words, at least two, that is an accountancy entry's name.
      const words = tokens(text);
      for (let length = Math.min(words.length, 7); length >= 2; length--) {
        const match = loosely(words.slice(0, length).join(' '));
        if (match) return match;
      }
      return null;
    },
  };
}
