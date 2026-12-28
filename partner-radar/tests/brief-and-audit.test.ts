import { describe, expect, it } from 'vitest';
import { audit, unsupportedFigures } from '@/domain/audit';
import type { Company } from '@/domain/company';
import { ownerFromLine } from '@/pipeline/sources/ownership';
import { indexNationalAccountancy } from '@/domain/practices';
import { runRadar } from '@/domain/radar';
import { buildRun } from '@/pipeline/build';
import { company, owner, times, verifiedBy } from './helpers';

function publishedRun() {
  const firm = company({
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
  const background = times(60, (i) => company({ address: { line1: `${i + 100} Dock Road`, postcode: 'L1 9ZZ' } }));
  const companies: Company[] = [firm, ...verified, ...named, ...background];
  const owners = [
    owner(firm.number, { name: 'Ms Jane Mary Harbour' }),
    ...verified.map((c) => owner(c.number, { verification: verifiedBy('HARBOUR ACCOUNTANTS LIMITED') })),
  ];
  const result = runRadar({
    city: { slug: 'liverpool', name: 'Liverpool', postTown: 'LIVERPOOL', postcodeAreas: ['L'] },
    asOf: '2026-12-28',
    areaCompanies: companies,
    nationalAccountancy: indexNationalAccountancy([firm]),
    owners,
    verifiers: [
      { provider: 'HARBOUR ACCOUNTANTS LIMITED', supervisoryBodies: ['Association of Chartered Certified Accountants (ACCA)'], companiesNationally: 10 },
    ],
  });
  const built = buildRun(result, {
    owners,
    sicLabels: { '69201': 'Accounting and auditing activities' },
    generatedAt: '2026-12-28T12:00:00.000Z',
    sources: {
      companies: { snapshotDate: '2026-12-28', url: 'https://example.test/companies', rows: companies.length, malformedRows: 0 },
      ownership: { snapshotDate: '2026-12-28', url: 'https://example.test/psc', records: owners.length },
      capzy: { url: 'https://capzy.com/partners/apply', readOn: '2026-12-28' },
    },
  });
  return { built, companies: new Map(companies.map((c) => [c.number, c])), owners };
}

describe('the brief', () => {
  it('names the person the register names, and greets them by first name', () => {
    const { built } = publishedRun();
    const harbour = built.details[0];
    expect(harbour?.people[0]).toMatchObject({ name: 'Jane Mary Harbour', control: 'owns 75% or more of the shares' });
    expect(harbour?.brief.opener.startsWith('Hi Jane, ')).toBe(true);
    expect(harbour?.brief.askFor).toContain('Jane Mary Harbour');
  });

  it('leads with the product its largest group of clients points to', () => {
    const { built } = publishedRun();
    const lead = built.details[0]?.brief.leadWith;
    expect(lead?.product).toBe('Asset finance');
    expect(lead?.also).toBeNull();
  });

  it('uses no figure that is not in the record', () => {
    const { built } = publishedRun();
    for (const detail of built.details) expect(unsupportedFigures(detail)).toEqual([]);
  });
});

describe('the audit', () => {
  it('passes a run built from the register', () => {
    const { built, companies, owners } = publishedRun();
    const verdict = audit({ summary: built.summary, details: built.details, companies, owners });
    expect(verdict.checks.filter((c) => c.failures > 0)).toEqual([]);
    expect(verdict.passed).toBe(true);
  });

  it('fails when a published count is not what the companies add up to', () => {
    const { built, companies, owners } = publishedRun();
    const tampered = built.details.map((d, i) => (i === 0 ? { ...d, book: { ...d.book, borrowing: d.book.borrowing + 1 } } : d));
    const verdict = audit({ summary: built.summary, details: tampered, companies, owners });
    expect(verdict.passed).toBe(false);
    expect(verdict.checks.find((c) => c.name === 'Counts recompute')?.failures).toBe(1);
  });

  it('fails when a brief quotes a figure the record does not hold', () => {
    const { built, companies, owners } = publishedRun();
    const tampered = built.details.map((d, i) => (i === 0 ? { ...d, brief: { ...d.brief, opener: `${d.brief.opener} We funded 4,321 firms last year.` } } : d));
    expect(audit({ summary: built.summary, details: tampered, companies, owners }).passed).toBe(false);
  });

  it('fails when a "verified" company has no such record on the PSC register', () => {
    const { built, companies } = publishedRun();
    expect(audit({ summary: built.summary, details: built.details, companies, owners: [] }).passed).toBe(false);
  });
});

describe('reading the PSC snapshot', () => {
  it('keeps the provider and its supervisor, and drops what the radar has no use for', () => {
    const line = JSON.stringify({
      company_number: '08299867',
      data: {
        kind: 'individual-person-with-significant-control',
        name: 'Mr John Smith',
        date_of_birth: { month: 8, year: 1971 },
        address: { postal_code: 'L1 1AA' },
        notified_on: '2016-04-06',
        natures_of_control: ['ownership-of-shares-75-to-100-percent'],
        identity_verification_details: {
          authorised_corporate_service_provider_name: 'CORBETT & CO ACCOUNTANTS LIMITED ACSP',
          anti_money_laundering_supervisory_bodies: ['Association of Chartered Certified Accountants (ACCA)'],
          identity_verified_on: '2026-03-27T00:00:00Z',
        },
      },
    });
    const parsed = ownerFromLine(line);
    expect(parsed).toEqual({
      companyNumber: '08299867',
      name: 'Mr John Smith',
      kind: 'individual',
      notifiedOn: '2016-04-06',
      ceasedOn: null,
      naturesOfControl: ['ownership-of-shares-75-to-100-percent'],
      verification: {
        provider: 'CORBETT & CO ACCOUNTANTS LIMITED',
        supervisoryBodies: ['Association of Chartered Certified Accountants (ACCA)'],
        verifiedOn: '2026-03-27',
      },
    });
    expect(JSON.stringify(parsed)).not.toContain('1971');
  });
});
