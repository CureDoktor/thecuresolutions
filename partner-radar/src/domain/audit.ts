import { MODEL } from '@/config/model';
import { brandOf, registeredName } from './accountancy';
import { careOfParty } from './address';
import { isActive, yearsBetween, type Company } from './company';
import { isCurrent, type Owner } from './ownership';
import { districtOf } from './postcode';
import type { AuditCheck, PracticeDetail, RunSummary } from './published';
import { isCapzyIndustry, sectorOf } from './sectors';
import { normalise, readableName } from './text';

export interface AuditInput {
  summary: Omit<RunSummary, 'audit'>;
  details: readonly PracticeDetail[];
  /** Raw register rows by company number: every company in the scanned areas, plus accountancy entries UK-wide. */
  companies: ReadonlyMap<string, Company>;
  /** Raw PSC records for the same companies. */
  owners: readonly Owner[];
}

type Verdict = [ok: boolean, label: string];
type BookRow = PracticeDetail['bookDetail']['companies'][number];

/**
 * Re-derives what was published from the raw register rows, independently of the code
 * that produced it. A run with any failure is not published. The checks answer one
 * question each: "is this thing we are about to show somebody actually on the register?"
 */
export function audit(input: AuditInput): RunSummary['audit'] {
  const { summary, details, companies } = input;
  const asOf = summary.sources.companies.snapshotDate;
  const districts = new Set(summary.city.districts);
  const ownersByCompany = new Map<string, Owner[]>();
  for (const o of input.owners) {
    const list = ownersByCompany.get(o.companyNumber);
    if (list) list.push(o);
    else ownersByCompany.set(o.companyNumber, [o]);
  }

  const checks: AuditCheck[] = [];
  /** Runs one check. Each item is `true`, or `false` with a label saying what failed. */
  const check = (name: string, detail: string, items: Iterable<Verdict>) => {
    let checked = 0;
    const failed: string[] = [];
    for (const [ok, label] of items) {
      checked++;
      if (!ok) failed.push(label);
    }
    checks.push({ name, detail, checked, failures: failed.length, examples: failed.slice(0, 3) });
  };
  const book = function* (test: (company: BookRow, practice: PracticeDetail) => boolean): Generator<Verdict> {
    for (const practice of details) {
      for (const company of practice.bookDetail.companies) yield [test(company, practice), `${company.name} (${company.number}) under ${practice.name}`];
    }
  };
  const each = (test: (practice: PracticeDetail, index: number) => boolean): Verdict[] => details.map((p, i) => [test(p, i), p.name]);

  check(
    'Companies exist',
    'Every company shown in a practice’s book is on the snapshot under that name, and active.',
    book((c) => {
      const raw = companies.get(c.number);
      return raw !== undefined && isActive(raw) && raw.name === c.name;
    }),
  );

  check(
    'Companies are in the city',
    'Every company shown is registered in one of the city’s postcode districts.',
    book((c) => districts.has(districtOf(companies.get(c.number)?.address.postcode ?? ''))),
  );

  check(
    'Verified links are on the PSC register',
    'Every “verified” company has a current owner whose identity-verification provider is the practice.',
    book((c, p) => {
      if (c.link !== 'verified') return true;
      const names = new Set(p.providers.map((provider) => provider.name));
      return (ownersByCompany.get(c.number) ?? []).some((o) => isCurrent(o) && o.verification !== null && names.has(o.verification.provider));
    }),
  );

  check(
    'Named links are in the address',
    'Every “care of” company carries the practice’s name in its own registered address.',
    book((c, p) => {
      if (c.link !== 'named') return true;
      const raw = companies.get(c.number);
      const party = raw ? careOfParty(raw.address) : null;
      if (!party) return false;
      // The practice's distinguishing words must appear, in order, in what the company wrote.
      // In order rather than adjacent, so "Williamson and Croft" still names "Williamson Croft".
      const written = normalise(party.party).split(' ');
      const brands = [p.name, ...p.careOfNames.map((n) => n.text)].map((text) => brandOf(text, { cityName: summary.city.name, party: true }));
      return brands.some((brand) => brand !== '' && inOrder(brand.split(' '), written));
    }),
  );

  check(
    'Sectors follow SIC codes',
    'Every company’s sector is the one its first SIC code maps to.',
    book((c) => {
      const raw = companies.get(c.number);
      return raw !== undefined && sectorOf(raw) === c.sector;
    }),
  );

  check(
    'Charges match the register',
    'Every company’s outstanding-charge count equals the snapshot’s.',
    book((c) => companies.get(c.number)?.charges.outstanding === c.charges),
  );

  check(
    'Counts recompute',
    'Each practice’s headline counts equal a fresh count over its listed companies.',
    each((p) => {
      const list = p.bookDetail.companies;
      const count = (test: (c: (typeof list)[number]) => boolean) => list.filter(test).length;
      const isNew = (c: (typeof list)[number]) => {
        const age = yearsBetween(c.incorporatedOn, asOf);
        return age !== null && age * 12 <= MODEL.newBusinessMonths && c.sector !== 'non-trading';
      };
      return (
        p.book.active === list.length &&
        p.book.links.verified === count((c) => c.link === 'verified') &&
        p.book.links.named === count((c) => c.link === 'named') &&
        p.book.links.address === count((c) => c.link === 'address') &&
        p.book.fit === count((c) => isCapzyIndustry(c.sector as never)) &&
        p.book.borrowing === count((c) => c.charges > 0) &&
        p.bookDetail.borrowingOutsideProperty === count((c) => c.charges > 0 && c.sector !== 'property') &&
        p.book.newBusinesses === count(isNew) &&
        p.book.sectors.every((s) => s.count === count((c) => c.sector === s.key) && s.borrowing === count((c) => c.sector === s.key && c.charges > 0)) &&
        p.book.sectors.reduce((sum, s) => sum + s.count, 0) === list.length
      );
    }),
  );

  check(
    'Practice records exist',
    'Every practice with a company record is on the snapshot under that name, and active.',
    each((p) => {
      if (!p.entity) return true;
      const raw = companies.get(p.entity.number);
      return raw !== undefined && isActive(raw) && raw.name === p.entity.name && raw.name === p.name;
    }),
  );

  // A practice shown without a record must not have one sitting on the snapshot under its own name.
  const activeNames = new Set<string>();
  for (const raw of companies.values()) {
    const key = isActive(raw) ? registeredName(raw.name) : null;
    if (key) activeNames.add(key);
  }
  check(
    'No record overlooked',
    'A practice shown without a company record has a name that no active company on the snapshot holds.',
    each((p) => p.entity !== null || !activeNames.has(registeredName(p.name) ?? '')),
  );

  check(
    'Named people are current owners',
    'Everyone listed as a person to ask for is a current person with significant control of that entry.',
    details.flatMap((p) =>
      p.people.map((person): Verdict => [
        (ownersByCompany.get(person.entryNumber) ?? []).some((o) => isCurrent(o) && normalise(readableName(o.name)).endsWith(normalise(person.name))),
        `${person.name} at ${person.entryName}`,
      ]),
    ),
  );

  check(
    'Scores add up',
    'Each score is the sum of its components, and no component exceeds its maximum.',
    each((p) => {
      const sum = p.scoreComponents.reduce((total, c) => total + c.points, 0);
      return Math.abs(sum - p.score) <= 0.25 && p.scoreComponents.every((c) => c.points >= 0 && c.points <= c.max + 0.05);
    }),
  );

  check(
    'Ranking is consistent',
    'Ranks run 1, 2, 3 … in score order, and exactly the top of the list is marked as the shortlist.',
    each((p, i) => {
      const previous = details[i - 1];
      return p.rank === i + 1 && (!previous || previous.score >= p.score) && p.shortlisted === p.rank <= summary.model.shortlist;
    }),
  );

  check(
    'Briefs say only what the record says',
    'Every figure in every drafted line is a figure from that practice’s record.',
    each((p) => unsupportedFigures(p).length === 0),
  );

  return { passed: checks.every((c) => c.failures === 0), checks };
}

/** True when every word appears in the text, in the same order. */
function inOrder(words: readonly string[], text: readonly string[]): boolean {
  let at = 0;
  for (const word of words) {
    at = text.indexOf(word, at) + 1;
    if (at === 0) return false;
  }
  return true;
}

/** Figures in a practice's brief that do not appear in its record. Exported for tests and for debugging a failed run. */
export function unsupportedFigures(p: PracticeDetail): string[] {
  const allowed = new Set<number>([
    p.book.active,
    p.book.links.verified,
    p.book.links.named,
    p.book.links.address,
    p.book.fit,
    p.book.borrowing,
    p.book.newBusinesses,
    p.bookDetail.borrowingOutsideProperty,
    ...p.book.sectors.map((s) => s.count),
    ...p.bookDetail.products.map((product) => product.count),
    MODEL.newBusinessMonths,
    MODEL.shortlist,
    Math.round(p.stability * 100),
  ]);
  // Names and postcodes can contain digits ("1ST PAY", "L20 7EP"); they are not figures.
  const names = [p.name, p.tradingName, p.entity?.name ?? '', ...p.people.flatMap((x) => [x.name, x.entryName]), ...p.relatedEntries.map((e) => e.name)]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  const { brief } = p;
  const lines = [
    brief.headline,
    ...brief.reasons,
    brief.leadWith?.why ?? '',
    brief.askFor,
    brief.opener,
    brief.email.subject,
    brief.email.body,
    ...brief.caveats,
  ];
  const unsupported: string[] = [];
  for (let line of lines) {
    for (const name of names) line = line.split(name).join(' ');
    line = line.replace(/\b[A-Z]{1,2}\d[A-Z\d]? ?\d[A-Z]{2}\b/g, ' ');
    for (const match of line.matchAll(/\d[\d,]*(?:\.\d+)?/g)) {
      const value = Number(match[0].replace(/,/g, ''));
      if (!allowed.has(value)) unsupported.push(`${match[0]} in “${line.trim().slice(0, 80)}”`);
    }
  }
  return unsupported;
}
