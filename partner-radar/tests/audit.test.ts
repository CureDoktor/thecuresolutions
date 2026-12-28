import { describe, expect, it } from 'vitest';
import { audit, type AuditInput } from '@/domain/audit';
import type { Company } from '@/domain/company';
import type { PracticeDetail } from '@/domain/published';
import { runRadar } from '@/domain/radar';
import { buildRun } from '@/pipeline/build';
import { company, owner, times, verifiedBy } from './helpers';

const acca = 'Association of Chartered Certified Accountants (ACCA)';
const ifa = 'Institute of Financial Accountants (IFA)';

/**
 * A small city with one practice of each kind the audit has something to say about:
 * one with its own record, verified clients and "c/o" clients; one whose provider is
 * listed under a name its company used to hold; and one known only by a trading name,
 * with a company of the same name registered in another town.
 */
function published(): AuditInput {
  const harbour = company({
    name: 'HARBOUR ACCOUNTANTS LIMITED',
    sicCodes: ['69201'],
    incorporatedOn: '2009-03-01',
    address: { line1: '5 Castle Street', postcode: 'L1 2AB' },
  });
  const verified = times(9, (i) =>
    company({
      sicCodes: [i % 2 ? '56101' : '43210'],
      charges: { outstanding: i % 3 === 0 ? 2 : 0 },
      address: { line1: `${i + 1} Elm Road`, postcode: 'L1 3CD' },
    }),
  );
  const named = times(4, () =>
    company({ sicCodes: ['68209'], charges: { outstanding: 1 }, address: { line1: 'C/O Harbour Accountants', line2: '5 Castle Street', postcode: 'L1 2AB' } }),
  );

  const vogue = company({
    name: 'VOGUE BOOKKEEPING & ACCOUNTANCY LTD',
    sicCodes: ['69202'],
    address: { line1: '72 Park Road', postcode: 'L1 6PF' },
    formerNames: [{ name: 'VOGUE BOOKKEEPING LIMITED', until: '2026-01-21' }],
  });
  const vogueClients = times(6, (i) => company({ address: { line1: `${i + 1} Oak Road`, postcode: 'L1 4EF' } }));

  const tideNamesake = company({
    name: 'TIDE ACCOUNTANTS LIMITED',
    sicCodes: ['69201'],
    address: { line1: 'Gothic House', town: 'NOTTINGHAM', postcode: 'NG1 1JU' },
  });
  const tideClients = times(6, (i) => company({ address: { line1: `${i + 1} Ash Road`, postcode: 'L1 5GH' } }));

  const background = times(60, (i) => company({ address: { line1: `${i + 100} Dock Road`, postcode: 'L1 9ZZ' } }));
  const areaCompanies: Company[] = [harbour, ...verified, ...named, vogue, ...vogueClients, ...tideClients, ...background];
  const owners = [
    owner(harbour.number, { name: 'Ms Jane Mary Harbour' }),
    ...verified.map((c) => owner(c.number, { verification: verifiedBy('HARBOUR ACCOUNTANTS LIMITED') })),
    ...vogueClients.map((c) => owner(c.number, { verification: verifiedBy('VOGUE BOOKKEEPING LIMITED', 'HMRC') })),
    ...tideClients.map((c) => owner(c.number, { verification: verifiedBy('Tide Accountants', ifa) })),
  ];
  const result = runRadar({
    city: { slug: 'liverpool', name: 'Liverpool', postTown: 'LIVERPOOL', postcodeAreas: ['L'] },
    asOf: '2026-12-28',
    areaCompanies,
    nationalEntries: [harbour, vogue, tideNamesake],
    owners,
    verifiers: [
      { provider: 'HARBOUR ACCOUNTANTS LIMITED', supervisoryBodies: [acca], companiesNationally: 10 },
      { provider: 'VOGUE BOOKKEEPING LIMITED', supervisoryBodies: ['HMRC'], companiesNationally: 6 },
      { provider: 'Tide Accountants', supervisoryBodies: [ifa], companiesNationally: 7 },
    ],
  });
  const built = buildRun(result, {
    owners,
    sicLabels: { '69201': 'Accounting and auditing activities', '69202': 'Bookkeeping activities' },
    generatedAt: '2026-12-28T12:00:00.000Z',
    sources: {
      companies: { snapshotDate: '2026-12-28', url: 'https://example.test/companies', rows: areaCompanies.length, malformedRows: 0 },
      ownership: { snapshotDate: '2026-12-28', url: 'https://example.test/psc', records: owners.length },
      capzy: { url: 'https://capzy.com/partners/apply', readOn: '2026-12-28' },
    },
  });
  return { summary: built.summary, details: built.details, companies: new Map([...areaCompanies, tideNamesake].map((c) => [c.number, c])), owners };
}

const failing = (input: AuditInput) =>
  audit(input)
    .checks.filter((c) => c.failures > 0)
    .map((c) => c.name);

/** Changes one practice's dossier, leaving the rest of what is published alone. */
const withDossier = (input: AuditInput, name: string, change: (detail: PracticeDetail) => PracticeDetail): AuditInput => {
  if (!input.details.some((d) => d.name === name)) throw new Error(`${name} is not in the run: ${input.details.map((d) => d.name).join(', ')}`);
  return { ...input, details: input.details.map((d) => (d.name === name ? change(d) : d)) };
};
/** Changes one row of the register as the audit is handed it. */
const withRow = (input: AuditInput, number: string, change: (row: Company) => Company): AuditInput => {
  const row = input.companies.get(number);
  if (!row) throw new Error(`${number} is not on the snapshot`);
  return { ...input, companies: new Map(input.companies).set(number, change(row)) };
};

const HARBOUR = 'HARBOUR ACCOUNTANTS LIMITED';
/** Shown under the name the PSC register lists it by; its company has since been renamed. */
const VOGUE = 'VOGUE BOOKKEEPING LIMITED';
const TIDE = 'TIDE ACCOUNTANTS';
const dossier = (input: AuditInput, name: string): PracticeDetail => input.details.find((d) => d.name === name) as PracticeDetail;
const firstOf = (input: AuditInput, name: string, link: 'verified' | 'named') =>
  dossier(input, name).bookDetail.companies.find((c) => c.link === link) as PracticeDetail['bookDetail']['companies'][number];
const inBook = (
  d: PracticeDetail,
  number: string,
  change: (c: PracticeDetail['bookDetail']['companies'][number]) => PracticeDetail['bookDetail']['companies'][number],
) => ({
  ...d,
  bookDetail: { ...d.bookDetail, companies: d.bookDetail.companies.map((c) => (c.number === number ? change(c) : c)) },
});

describe('the audit, check by check', () => {
  it('passes the run as built, and the run has one of each kind of practice', () => {
    const run = published();
    expect(failing(run)).toEqual([]);
    expect(dossier(run, HARBOUR).entity?.name).toBe(HARBOUR);
    expect(dossier(run, VOGUE).entity?.name).toBe('VOGUE BOOKKEEPING & ACCOUNTANCY LTD');
    expect(dossier(run, VOGUE).evidence.join(' ')).toContain('That is the name VOGUE BOOKKEEPING & ACCOUNTANCY LTD held until 21 January 2026.');
    expect(dossier(run, VOGUE).brief.caveats.join(' ')).toContain('has since been renamed VOGUE BOOKKEEPING & ACCOUNTANCY LTD');
    expect(dossier(run, TIDE)).toMatchObject({ entity: null, namesake: { name: 'TIDE ACCOUNTANTS LIMITED' } });
  });

  // One way of being wrong for each check. Each must be caught by the check that is named for it.
  const tampering: [check: string, wrong: (run: AuditInput) => AuditInput][] = [
    [
      'Companies exist',
      (run) => withDossier(run, HARBOUR, (d) => inBook(d, firstOf(run, HARBOUR, 'verified').number, (c) => ({ ...c, name: 'SOMEBODY ELSE LIMITED' }))),
    ],
    [
      'Companies are in the city',
      (run) => withRow(run, firstOf(run, HARBOUR, 'verified').number, (row) => ({ ...row, address: { ...row.address, postcode: 'M1 1AA' } })),
    ],
    [
      'Verified links are on the PSC register',
      (run) => ({ ...run, owners: run.owners.filter((o) => o.companyNumber !== firstOf(run, HARBOUR, 'verified').number) }),
    ],
    [
      'Named links are in the address',
      (run) => withRow(run, firstOf(run, HARBOUR, 'named').number, (row) => ({ ...row, address: { ...row.address, line1: '5 Castle Street', line2: '' } })),
    ],
    [
      'Sectors were carried over',
      (run) => withDossier(run, HARBOUR, (d) => inBook(d, firstOf(run, HARBOUR, 'verified').number, (c) => ({ ...c, sector: 'healthcare' }))),
    ],
    [
      'Charges were carried over',
      (run) => withDossier(run, HARBOUR, (d) => inBook(d, firstOf(run, HARBOUR, 'verified').number, (c) => ({ ...c, charges: c.charges + 1 }))),
    ],
    ['Counts recompute', (run) => withDossier(run, HARBOUR, (d) => ({ ...d, book: { ...d.book, borrowing: d.book.borrowing + 1 } }))],
    ['Practice records exist', (run) => withDossier(run, HARBOUR, (d) => ({ ...d, entity: d.entity && { ...d.entity, number: '99999999' } }))],
    [
      'Care-of counts agree',
      (run) => withDossier(run, HARBOUR, (d) => ({ ...d, evidence: d.evidence.map((line) => line.replace(/^4 companies write/, '5 companies write')) })),
    ],
    ['No record overlooked', (run) => withDossier(run, HARBOUR, (d) => ({ ...d, entity: null, people: [] }))],
    [
      'Former names are on the register',
      (run) => withDossier(run, VOGUE, (d) => ({ ...d, evidence: d.evidence.map((line) => line.replace('21 January 2026', '22 January 2026')) })),
    ],
    [
      'Same-name companies are only that',
      (run) => withDossier(run, TIDE, (d) => ({ ...d, namesake: d.namesake && { ...d.namesake, name: 'TIDE ACCOUNTANTS (LIVERPOOL) LIMITED' } })),
    ],
    [
      'Named people are current owners',
      (run) => withDossier(run, HARBOUR, (d) => ({ ...d, people: d.people.map((person) => ({ ...person, name: 'Somebody Else' })) })),
    ],
    [
      'Scores add up',
      (run) => withDossier(run, VOGUE, (d) => ({ ...d, scoreComponents: d.scoreComponents.map((c, i) => (i === 0 ? { ...c, points: c.points + 3 } : c)) })),
    ],
    ['Ranking is consistent', (run) => withDossier(run, HARBOUR, (d) => ({ ...d, rank: d.rank + 1 }))],
    [
      'Briefs say only what the record says',
      (run) => withDossier(run, HARBOUR, (d) => ({ ...d, brief: { ...d.brief, opener: `${d.brief.opener} We funded 4,321 firms last year.` } })),
    ],
  ];

  it('has a way of being wrong for every check it runs', () => {
    expect(tampering.map(([check]) => check).sort()).toEqual(
      audit(published())
        .checks.map((c) => c.name)
        .sort(),
    );
  });

  it.each(tampering)('“%s” catches what it is named for', (check, wrong) => {
    const run = published();
    expect(failing(run)).toEqual([]);
    expect(failing(wrong(run))).toContain(check);
  });

  it('counts a check only over the rows it applies to', () => {
    const run = published();
    const checked = (name: string) => audit(run).checks.find((c) => c.name === name)?.checked;
    const book = run.details.flatMap((d) => d.bookDetail.companies);
    expect(checked('Verified links are on the PSC register')).toBe(book.filter((c) => c.link === 'verified').length);
    expect(checked('Named links are in the address')).toBe(book.filter((c) => c.link === 'named').length);
    expect(checked('Companies exist')).toBe(book.length);
  });
});
