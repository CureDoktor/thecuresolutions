import { brandOf, legalForm, nameAsWritten, registeredName } from './accountancy';
import { careOfParty } from './address';
import { isActive, yearsBetween, type Company } from './company';
import { isCurrent, type Owner } from './ownership';
import { districtOf } from './postcode';
import { CARE_OF_NAMES_SHOWN, FORMER_NAME_CLAUSE, type AuditCheck, type PracticeDetail, type RunSummary } from './published';
import { isCapzyIndustry, sectorOf } from './sectors';
import { longDate, normalise, readableName } from './text';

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
 * Holds what is about to be published against the raw register rows. A run with any
 * failure is not published. The checks answer one question each: "is this thing we are
 * about to show somebody actually on the register?"
 *
 * What it is and is not. Every link, record, name and named person is looked up again
 * in the raw rows. The headline counts are counted again from the companies listed, and
 * the scores and ranks are checked for adding up and for being in order; neither is
 * worked out a second time from scratch. Two checks (sector, charges) only confirm that
 * a value was carried over unchanged, and the audit reads a row with the same helpers
 * the model does (`sectorOf`, `careOfParty`). So it catches a wrong join, a stale row,
 * a miscount or a broken assembly; it does not catch a mistake inside those helpers or
 * in the scoring. Their own tests do that.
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
  /** Runs one check. Each item is `true`, or `false` with a label saying what failed. Only items the check applies to are passed in. */
  const check = (name: string, detail: string, items: Iterable<Verdict>) => {
    let checked = 0;
    const failed: string[] = [];
    for (const [ok, label] of items) {
      checked++;
      if (!ok) failed.push(label);
    }
    checks.push({ name, detail, checked, failures: failed.length, examples: failed.slice(0, 3) });
  };
  /** Every company in every book, or only those tied by one kind of link. A row a check does not apply to is not counted as checked. */
  const book = function* (test: (company: BookRow, practice: PracticeDetail) => boolean, link?: BookRow['link']): Generator<Verdict> {
    for (const practice of details) {
      for (const company of practice.bookDetail.companies) {
        if (link && company.link !== link) continue;
        yield [test(company, practice), `${company.name} (${company.number}) under ${practice.name}`];
      }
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
      const names = new Set(p.providers.map((provider) => provider.name));
      return (ownersByCompany.get(c.number) ?? []).some((o) => isCurrent(o) && o.verification !== null && names.has(o.verification.provider));
    }, 'verified'),
  );

  check(
    'Named links are in the address',
    'Every “care of” company carries the practice’s name in its own registered address.',
    book((c, p) => {
      const raw = companies.get(c.number);
      const party = raw ? careOfParty(raw.address) : null;
      if (!party) return false;
      // The practice's distinguishing words must appear, in order, in what the company wrote.
      // In order rather than adjacent, so "Williamson and Croft" still names "Williamson Croft".
      const written = normalise(party).split(' ');
      const brands = [p.name, ...p.careOfNames.map((n) => n.text)].map((text) => brandOf(text, { cityName: summary.city.name, party: true }));
      return brands.some((brand) => brand !== '' && inOrder(brand.split(' '), written));
    }, 'named'),
  );

  check(
    'Sectors were carried over',
    'The sector shown for every company is the one the model reads from its SIC codes on the snapshot.',
    book((c) => {
      const raw = companies.get(c.number);
      return raw !== undefined && sectorOf(raw) === c.sector;
    }),
  );

  check(
    'Charges were carried over',
    'The outstanding-charge count shown for every company equals the snapshot’s.',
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
        return age !== null && age * 12 <= summary.model.newBusinessMonths && c.sector !== 'non-trading';
      };
      return (
        p.book.active === list.length &&
        p.book.links.verified === count((c) => c.link === 'verified') &&
        p.book.links.named === count((c) => c.link === 'named') &&
        p.book.links.address === count((c) => c.link === 'address') &&
        p.book.fit === count((c) => isCapzyIndustry(c.sector)) &&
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
    'Every practice with a company record is on the snapshot, active, under the name shown or with the name shown among its former names.',
    details.flatMap((p): Verdict[] => {
      if (!p.entity) return [];
      const raw = companies.get(p.entity.number);
      // Shown under the company's own name, or under one the snapshot says it used to hold.
      const named = raw !== undefined && (raw.name === p.name || raw.formerNames.some((former) => normalise(former.name) === normalise(p.name)));
      return [[raw !== undefined && isActive(raw) && raw.name === p.entity.name && named, p.name]];
    }),
  );

  check(
    'Care-of counts agree',
    'Where a practice is said to be named in N addresses and its book to count M of them, M is the book’s figure and N covers the names listed.',
    details.flatMap((p): Verdict[] => {
      const line = p.evidence.find((text) => /writes? its name into/.test(text));
      if (!line) return [];
      const [all = Number.NaN, counted = all] = [...line.matchAll(/(?:^|The book counts )([\d,]+) /g)].map((m) => Number((m[1] ?? '').replace(/,/g, '')));
      // The dossier lists the commonest spellings only, so they add up to N exactly when all of them fit.
      const listed = p.careOfNames.reduce((sum, name) => sum + name.count, 0);
      const covers = p.careOfNames.length < CARE_OF_NAMES_SHOWN ? listed === all : listed <= all;
      return [[counted === p.book.links.named && counted <= all && covers, p.name]];
    }),
  );

  // A practice shown without a record must not have its entry sitting on the snapshot: one
  // active company, and only one, that its name singles out, by the name it holds now or,
  // if nobody holds that name now, by one it used to hold. Counted here from the raw rows.
  const holders = (namesOf: (raw: Company) => string[], keyOf: (name: string) => string | null) => {
    const index = new Map<string, Set<string>>();
    for (const raw of companies.values()) {
      if (!isActive(raw)) continue;
      for (const name of namesOf(raw)) {
        const key = keyOf(name);
        if (key) index.set(key, (index.get(key) ?? new Set<string>()).add(raw.number));
      }
    }
    return (name: string) => index.get(keyOf(name) ?? '')?.size ?? 0;
  };
  const present = (raw: Company) => [raw.name];
  const past = (raw: Company) => raw.formerNames.map((former) => former.name);
  // Most exact first; the first way of reading the name that finds any holder decides.
  const readings = [holders(present, nameAsWritten), holders(present, registeredName), holders(past, nameAsWritten), holders(past, registeredName)];
  const singledOut = (name: string): boolean => {
    if (!legalForm(name)) return false;
    const found = readings.map((count) => count(name)).find((count) => count > 0);
    return found === 1;
  };
  check(
    'No record overlooked',
    'A practice shown without a company record has a name that does not single out one active company on the snapshot.',
    each((p) => p.entity !== null || !singledOut(p.name)),
  );

  check(
    'Former names are on the register',
    'Where a practice is said to be listed under a name its company used to hold, the snapshot gives that company that former name and that date.',
    details.flatMap((p) =>
      p.providers.flatMap((provider): Verdict[] => {
        const line = p.evidence.find((text) => text.includes(`“${provider.name}”`) && text.includes(' held until '));
        if (!line) return [];
        const holders = [p.entity?.number ?? '', ...p.relatedEntries.map((e) => e.number)].flatMap((number) => companies.get(number) ?? []);
        const stated = holders.some((raw) =>
          raw.formerNames.some(
            (former) => normalise(former.name) === normalise(provider.name) && line.endsWith(FORMER_NAME_CLAUSE(raw.name, longDate(former.until))),
          ),
        );
        return [[stated, `${provider.name} under ${p.name}`]];
      }),
    ),
  );

  check(
    'Same-name companies are only that',
    'A company shown as sharing a practice’s name is active on the snapshot under that name, and the practice is shown with no record of its own.',
    details.flatMap((p): Verdict[] => {
      if (!p.namesake) return [];
      const raw = companies.get(p.namesake.number);
      return [[p.entity === null && raw !== undefined && isActive(raw) && raw.name === p.namesake.name, p.name]];
    }),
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
    each((p) => unsupportedFigures(p, summary.model).length === 0),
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

/**
 * Figures in a practice's brief that appear neither in its record nor among the run's own
 * rules. Exported for tests and for debugging a failed run.
 */
export function unsupportedFigures(p: PracticeDetail, model: Pick<RunSummary['model'], 'shortlist' | 'newBusinessMonths'>): string[] {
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
    model.newBusinessMonths,
    model.shortlist,
    Math.round(p.stability * 100),
  ]);
  // Names and postcodes can contain digits ("1ST PAY", "L20 7EP"); they are not figures.
  const names = [
    p.name,
    p.tradingName,
    p.entity?.name ?? '',
    p.namesake?.name ?? '',
    ...p.providers.map((provider) => provider.name),
    ...p.people.flatMap((x) => [x.name, x.entryName]),
    ...p.relatedEntries.map((e) => e.name),
  ]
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
