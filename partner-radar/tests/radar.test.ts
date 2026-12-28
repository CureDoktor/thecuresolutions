import { describe, expect, it } from 'vitest';
import { MODEL } from '@/config/model';
import type { CityDefinition } from '@/domain/city';
import type { Company } from '@/domain/company';
import type { Owner, Verifier } from '@/domain/ownership';
import { scannedRegister } from '@/domain/practices';
import { runRadar } from '@/domain/radar';
import { calibrate, logPoints, nationalNetwork } from '@/domain/scoring';
import { keptNationally } from '@/pipeline/extract';
import { company, owner, times, verifiedBy } from './helpers';

const liverpool: CityDefinition = { slug: 'liverpool', name: 'Liverpool', postTown: 'LIVERPOOL', postcodeAreas: ['L'] };
const asOf = '2026-12-28';

/** Enough ordinary companies for the district to count as part of the city. */
const background = () => times(60, (i) => company({ address: { line1: `${i + 100} Dock Road`, postcode: 'L1 9ZZ' } }));

function radar(companies: Company[], owners: Owner[] = [], verifiers: Verifier[] = [], national: Company[] = []) {
  return runRadar({
    city: liverpool,
    asOf,
    areaCompanies: [...background(), ...companies],
    nationalEntries: [...companies.filter(keptNationally), ...national],
    owners,
    verifiers,
  });
}

const practiceNamed = (result: ReturnType<typeof radar>, name: string) => {
  const found = result.ranked.find((c) => c.name === name);
  if (!found) throw new Error(`${name} not ranked; got ${result.ranked.map((c) => c.name).join(', ')}`);
  return found;
};

describe('linking companies to a practice', () => {
  it('counts a company whose owner the practice verified, wherever it is registered', () => {
    const firm = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: { line1: '5 Castle Street', postcode: 'L1 2AB' } });
    const clients = times(12, (i) => company({ address: { line1: `${i + 1} Elm Road`, postcode: 'L1 3CD' } }));
    const owners = clients.map((c) => owner(c.number, { verification: verifiedBy('HARBOUR ACCOUNTANTS LIMITED') }));
    const result = radar([firm, ...clients], owners, [
      { provider: 'HARBOUR ACCOUNTANTS LIMITED', supervisoryBodies: ['Association of Chartered Certified Accountants (ACCA)'], companiesNationally: 14 },
    ]);

    const harbour = practiceNamed(result, 'HARBOUR ACCOUNTANTS LIMITED');
    expect(harbour.footprint.links).toEqual({ verified: 12, named: 0, address: 0 });
    expect(harbour.standing.supervisedBy).toEqual(['ACCA']);
  });

  it('ignores an owner who has ceased', () => {
    const firm = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: { line1: '5 Castle Street', postcode: 'L1 2AB' } });
    const client = company({ address: { line1: '9 Elm Road', postcode: 'L1 3CD' } });
    const result = radar([firm, client], [owner(client.number, { ceasedOn: '2026-01-01', verification: verifiedBy('HARBOUR ACCOUNTANTS LIMITED') })]);
    expect(practiceNamed(result, 'HARBOUR ACCOUNTANTS LIMITED').footprint.active).toBe(0);
  });

  it('counts companies that write the practice into their address, and finds a partnership that way', () => {
    const clients = times(8, () => company({ address: { line1: 'C/O Quay & Marsh Chartered Accountants', line2: '12 Water Street', postcode: 'L1 4EF' } }));
    const result = radar(clients);
    const quay = practiceNamed(result, 'QUAY & MARSH CHARTERED ACCOUNTANTS');
    expect(quay.footprint.links.named).toBe(8);
    expect(quay.practice.entities).toHaveLength(0);
  });

  it('does not count a "c/o" party the register cannot show to be an accountant', () => {
    const clients = times(8, () => company({ address: { line1: 'C/O Stellar Asset Management', line2: '20 Chapel Street', postcode: 'L1 4EF' } }));
    const result = radar(clients);
    expect(result.ranked).toHaveLength(0);
    expect(result.unconfirmedHubs).toEqual([{ party: 'Stellar Asset Management', companies: 8, postcode: 'L1 4EF' }]);
  });

  it('matches "c/o" text to an accountancy company registered in another town', () => {
    const outside = company({ name: 'WILLIAMSON CROFT (LIVERPOOL) LIMITED', sicCodes: ['69201'], address: { postcode: 'M2 3HZ', town: 'MANCHESTER' } });
    const clients = times(6, () => company({ address: { line1: 'C/O Williamson Croft (Liverpool) Limited', line2: '1 Old Hall Street', postcode: 'L1 5GH' } }));
    const result = radar(clients, [], [], [outside]);
    const croft = practiceNamed(result, 'WILLIAMSON CROFT (LIVERPOOL) LIMITED');
    expect(croft.practice.entities[0]?.inCity).toBe(false);
    expect(croft.footprint.links.named).toBe(6);
  });
});

describe('a company of the same name somewhere else', () => {
  const ifa = 'Institute of Financial Accountants (IFA)';
  const nottingham = () =>
    company({ name: 'TIDE ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: { line1: 'Gothic House', town: 'NOTTINGHAM', postcode: 'NG1 1JU' } });
  const clients = () => times(12, (i) => company({ address: { line1: `${i + 1} Elm Road`, postcode: 'L1 3CD' } }));

  it('is a lead to check, not the practice’s record, when only the name ties them', () => {
    const namesake = nottingham();
    const local = clients();
    const result = radar(
      local,
      [owner(namesake.number, { name: 'Miss Jill Example' }), ...local.map((c) => owner(c.number, { verification: verifiedBy('Tide Accountants', ifa) }))],
      [{ provider: 'Tide Accountants', supervisoryBodies: [ifa], companiesNationally: 14 }],
      [namesake],
    );
    const tide = practiceNamed(result, 'TIDE ACCOUNTANTS');
    expect(tide.practice.entities).toEqual([]);
    expect(tide.standing.entity).toBeNull();
    expect(tide.practice.namesake?.number).toBe(namesake.number);
    expect(tide.footprint.links.verified).toBe(12);
  });

  it('is the practice’s record when the provider verified that company’s own owners', () => {
    const own = nottingham();
    const local = clients();
    const result = radar(
      local,
      [
        owner(own.number, { verification: verifiedBy('Tide Accountants', ifa) }),
        ...local.map((c) => owner(c.number, { verification: verifiedBy('Tide Accountants', ifa) })),
      ],
      [{ provider: 'Tide Accountants', supervisoryBodies: [ifa], companiesNationally: 14 }],
      [own],
    );
    const tide = practiceNamed(result, 'TIDE ACCOUNTANTS LIMITED');
    expect(tide.practice.entities.map((e) => e.company.number)).toEqual([own.number]);
    expect(tide.practice.namesake).toBeNull();
  });

  it('is only a lead for a name written after “c/o” without its legal form', () => {
    const croft = company({ name: 'WILLIAMSON CROFT (LIVERPOOL) LIMITED', sicCodes: ['69201'], address: { postcode: 'M2 3HZ', town: 'MANCHESTER' } });
    const named = times(6, () => company({ address: { line1: 'C/O Williamson Croft', line2: '1 Old Hall Street', postcode: 'L1 5GH' } }));
    const result = radar(named, [], [], [croft]);
    // The register entry is why "Williamson Croft" is read as an accountant's name at all.
    const practice = practiceNamed(result, 'WILLIAMSON CROFT');
    expect(practice.practice.entities).toEqual([]);
    expect(practice.practice.namesake?.number).toBe(croft.number);
    expect(practice.footprint.links.named).toBe(6);
  });

  it('puts companies that write a provider’s trading name into that provider’s book, in whichever district they sit', () => {
    const local = clients();
    const named = times(6, () => company({ address: { line1: 'C/O Tide Accountants Ltd, 360 Edge Lane', postcode: 'L3 2BB' } }));
    // Enough other companies for L3 to count as part of the city.
    const elsewhere = times(60, (i) => company({ address: { line1: `${i + 1} Quay Road`, postcode: 'L3 1AA' } }));
    const result = radar(
      [...local, ...named, ...elsewhere],
      local.map((c) => owner(c.number, { verification: verifiedBy('Tide Accountants', ifa) })),
      [{ provider: 'Tide Accountants', supervisoryBodies: [ifa], companiesNationally: 14 }],
    );
    expect(result.ranked.filter((c) => c.name.startsWith('TIDE'))).toHaveLength(1);
    expect(practiceNamed(result, 'TIDE ACCOUNTANTS').footprint.links).toMatchObject({ verified: 12, named: 6 });
  });
});

describe('reading an address as a client list', () => {
  const firmAt = (line1: string, line2 = '') =>
    company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: { line1, line2, postcode: 'L1 2AB' } });

  it('gives medium confidence to a street address with one practice and no sign of other tenants', () => {
    const neighbours = times(10, () => company({ address: { line1: '5 Castle Street', postcode: 'L1 2AB' } }));
    const harbour = practiceNamed(radar([firmAt('5 Castle Street'), ...neighbours]), 'HARBOUR ACCOUNTANTS LIMITED');
    expect(harbour.practice.sites[0]?.assessment.level).toBe('medium');
    expect(harbour.footprint.links.address).toBe(10);
    expect(harbour.footprint.confidence).toBe(MODEL.attribution.factor.medium);
  });

  it('refuses to attribute a building where the register shows several units', () => {
    const neighbours = times(10, () => company({ address: { line1: '5 Castle Street', postcode: 'L1 2AB' } }));
    const tenants = times(3, (i) => company({ address: { line1: `Suite ${i + 1}`, line2: '5 Castle Street', postcode: 'L1 2AB' } }));
    const harbour = radar([firmAt('5 Castle Street'), ...neighbours, ...tenants]).ranked.find((c) => c.name === 'HARBOUR ACCOUNTANTS LIMITED');
    expect(harbour?.practice.sites[0]?.assessment.level).toBe('low');
    expect(harbour?.footprint.active).toBe(0);
  });

  it('raises confidence to high when the practice verified most owners at the address', () => {
    const neighbours = times(20, () => company({ address: { line1: '5 Castle Street', postcode: 'L1 2AB' } }));
    const owners = neighbours.slice(0, 8).map((c) => owner(c.number, { verification: verifiedBy('HARBOUR ACCOUNTANTS LIMITED') }));
    const harbour = practiceNamed(radar([firmAt('5 Castle Street'), ...neighbours], owners), 'HARBOUR ACCOUNTANTS LIMITED');
    expect(harbour.practice.sites[0]?.assessment.level).toBe('high');
    expect(harbour.footprint.links).toEqual({ verified: 8, named: 0, address: 12 });
    expect(harbour.footprint.confidence).toBe(1);
  });

  it('does not hand a serviced office to a practice that verified only a sliver of it', () => {
    const firm = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: { line1: 'Suite 6, Tower House', postcode: 'L1 2AB' } });
    const building = times(200, () => company({ address: { line1: 'Suite 6, Tower House', postcode: 'L1 2AB' } }));
    const elsewhere = times(40, (i) => company({ address: { line1: `${i + 1} Elm Road`, postcode: 'L1 3CD' } }));
    const owners = [...building.slice(0, 6), ...elsewhere].map((c) => owner(c.number, { verification: verifiedBy('HARBOUR ACCOUNTANTS LIMITED') }));
    const harbour = practiceNamed(radar([firm, ...building, ...elsewhere], owners), 'HARBOUR ACCOUNTANTS LIMITED');
    expect(harbour.practice.sites[0]?.assessment.level).toBe('low');
    expect(harbour.footprint.links).toEqual({ verified: 46, named: 0, address: 0 });
  });

  it('does not hand a busy address to a practice that no company there states a link to', () => {
    const at = { line1: 'Park House', line2: '37 Clarence Street', postcode: 'L1 2AB' };
    const firm = company({ name: 'HARBOUR BOOKKEEPING LIMITED', sicCodes: ['69202'], address: at });
    const others = times(60, (i) => company({ address: at, accounts: { category: i % 2 ? 'MICRO ENTITY' : 'TOTAL EXEMPTION FULL' } }));
    const result = radar([firm, ...others]);
    expect(practiceNamed(result, 'HARBOUR BOOKKEEPING LIMITED').footprint.active).toBe(0);

    // A suite is held by one occupier, so the same crowd in a suite is still read as the practice's...
    const suite = { line1: 'Suite 4, Park House', line2: '37 Clarence Street', postcode: 'L1 2AB' };
    const inSuite = company({ name: 'HARBOUR BOOKKEEPING LIMITED', sicCodes: ['69202'], address: suite });
    const suiteCompanies = times(60, (i) => company({ address: suite, accounts: { category: i % 2 ? 'MICRO ENTITY' : 'TOTAL EXEMPTION FULL' } }));
    expect(practiceNamed(radar([inSuite, ...suiteCompanies]), 'HARBOUR BOOKKEEPING LIMITED').footprint.links.address).toBe(60);

    // ...unless one of them says whose office it is.
    const tenant = company({ address: { ...suite, careOf: 'Torr Waterfield' } });
    expect(practiceNamed(radar([inSuite, tenant, ...suiteCompanies]), 'HARBOUR BOOKKEEPING LIMITED').footprint.active).toBe(0);
  });

  it('reads one filing type as the practice’s work only when the practice files the same way', () => {
    const at = { line1: '17 Hawthorne Drive', postcode: 'L1 2AB' };
    const neighbours = () => times(60, () => company({ address: at, accounts: { category: 'TOTAL EXEMPTION FULL' } }));
    const same = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: at, accounts: { category: 'TOTAL EXEMPTION FULL' } });
    expect(practiceNamed(radar([same, ...neighbours()]), 'HARBOUR ACCOUNTANTS LIMITED').practice.sites[0]?.assessment.level).toBe('high');

    const different = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: at, accounts: { category: 'MICRO ENTITY' } });
    expect(practiceNamed(radar([different, ...neighbours()]), 'HARBOUR ACCOUNTANTS LIMITED').footprint.active).toBe(0);
  });

  it('leaves companies verified by another practice out of the book', () => {
    const neighbours = times(10, () => company({ address: { line1: '5 Castle Street', postcode: 'L1 2AB' } }));
    const rival = company({ name: 'TIDE ROW ACCOUNTANCY LIMITED', sicCodes: ['69201'], address: { line1: '80 Bold Street', postcode: 'L1 6JK' } });
    const owners = neighbours.slice(0, 2).map((c) => owner(c.number, { verification: verifiedBy('TIDE ROW ACCOUNTANCY LIMITED') }));
    const result = radar([firmAt('5 Castle Street'), rival, ...neighbours], owners);
    expect(practiceNamed(result, 'HARBOUR ACCOUNTANTS LIMITED').footprint.links.address).toBe(8);
    expect(practiceNamed(result, 'TIDE ROW ACCOUNTANCY LIMITED').footprint.links.verified).toBe(2);
  });

  it('does not attribute neighbours to a company with accountancy as a side line', () => {
    const consultant = company({ name: 'HARBOUR DIGITAL LIMITED', sicCodes: ['62090', '69201'], address: { line1: '5 Castle Street', postcode: 'L1 2AB' } });
    const neighbours = times(10, () => company({ address: { line1: '5 Castle Street', postcode: 'L1 2AB' } }));
    const result = radar([consultant, ...neighbours]);
    expect(practiceNamed(result, 'HARBOUR DIGITAL LIMITED').footprint.active).toBe(0);
  });
});

describe('finding a practice’s own register entry', () => {
  const acca = 'Association of Chartered Certified Accountants (ACCA)';
  const clientsOf = (provider: string) => {
    const clients = times(12, (i) => company({ address: { line1: `${i + 1} Elm Road`, postcode: 'L1 3CD' } }));
    return { clients, owners: clients.map((c) => owner(c.number, { verification: verifiedBy(provider) })) };
  };

  it('ties a provider to the entry that holds its exact name, though a partnership files no SIC code', () => {
    const llp = company({
      name: 'HARBOUR LLP',
      category: 'Limited Liability Partnership',
      sicCodes: [],
      address: { line1: '4 Castle Street', postcode: 'L1 2AB' },
    });
    const { clients, owners } = clientsOf('Harbour LLP');
    const result = radar([llp, ...clients], owners, [{ provider: 'Harbour LLP', supervisoryBodies: [acca], companiesNationally: 12 }]);

    const harbour = practiceNamed(result, 'HARBOUR LLP');
    expect(harbour.practice.entities.map((e) => [e.company.number, e.evidence.kind])).toEqual([[llp.number, 'own-name']]);
    expect(harbour.standing.entity?.number).toBe(llp.number);
    expect(harbour.standing.unreadForm).toBeNull();
    // Its own entry is its record, not one of its clients.
    expect(harbour.footprint.links).toEqual({ verified: 12, named: 0, address: 0 });
  });

  it('treats "Ltd" and "Limited" as one name, and a different legal form as another', () => {
    const limited = company({ name: 'HARBOUR ADVISERS LIMITED', sicCodes: ['70229'], address: { line1: '4 Castle Street', postcode: 'L1 2AB' } });
    const { clients, owners } = clientsOf('HARBOUR ADVISERS LTD');
    const result = radar([limited, ...clients], owners, [{ provider: 'HARBOUR ADVISERS LTD', supervisoryBodies: [acca], companiesNationally: 12 }]);
    expect(practiceNamed(result, 'HARBOUR ADVISERS LIMITED').standing.entity?.number).toBe(limited.number);

    const other = clientsOf('HARBOUR ADVISERS LLP');
    const unmatched = radar([limited, ...other.clients], other.owners, [
      { provider: 'HARBOUR ADVISERS LLP', supervisoryBodies: [acca], companiesNationally: 12 },
    ]);
    const llp = practiceNamed(unmatched, 'HARBOUR ADVISERS LLP');
    expect(llp.standing.entity).toBeNull();
    expect(llp.standing.unreadForm).toBe('limited liability partnership');
  });

  it('finds a provider that is listed under the name its company used to hold', () => {
    const renamed = company({
      name: 'VOGUE BOOKKEEPING & ACCOUNTANCY LTD',
      sicCodes: ['69202'],
      address: { line1: '72 Park Road', postcode: 'L2 6PF' },
      formerNames: [{ name: 'VOGUE BOOKKEEPING LIMITED', until: '2026-01-21' }],
    });
    const { clients, owners } = clientsOf('VOGUE BOOKKEEPING LIMITED');
    const result = radar([renamed, ...clients], owners, [{ provider: 'VOGUE BOOKKEEPING LIMITED', supervisoryBodies: ['HMRC'], companiesNationally: 12 }]);
    expect(result.ranked.filter((c) => c.name.startsWith('VOGUE'))).toHaveLength(1);
    // Shown under the name the PSC register lists, with the renamed company as its record.
    const vogue = practiceNamed(result, 'VOGUE BOOKKEEPING LIMITED');
    expect(vogue.standing.entity).toMatchObject({ number: renamed.number, name: 'VOGUE BOOKKEEPING & ACCOUNTANCY LTD' });
    expect(vogue.footprint.links.verified).toBe(12);
  });

  it('shows a renamed practice under its new name once the PSC register lists it under that', () => {
    const renamed = company({
      name: 'VOGUE BOOKKEEPING & ACCOUNTANCY LTD',
      sicCodes: ['69202'],
      address: { line1: '72 Park Road', postcode: 'L2 6PF' },
      formerNames: [{ name: 'VOGUE BOOKKEEPING LIMITED', until: '2026-01-21' }],
    });
    const before = clientsOf('VOGUE BOOKKEEPING LIMITED');
    const since = clientsOf('VOGUE BOOKKEEPING & ACCOUNTANCY LTD');
    const result = radar(
      [renamed, ...before.clients, ...since.clients],
      [...before.owners, ...since.owners],
      [
        { provider: 'VOGUE BOOKKEEPING LIMITED', supervisoryBodies: ['HMRC'], companiesNationally: 12 },
        { provider: 'VOGUE BOOKKEEPING & ACCOUNTANCY LTD', supervisoryBodies: ['HMRC'], companiesNationally: 12 },
      ],
    );
    expect(practiceNamed(result, 'VOGUE BOOKKEEPING & ACCOUNTANCY LTD').footprint.links.verified).toBe(24);
  });

  it('sets aside a practice whose company a national firm has renamed, whatever the PSC register still calls it', () => {
    const bought = company({
      name: 'AZETS NI LIMITED',
      sicCodes: ['69201'],
      address: { line1: '16 Mount Charles', postcode: 'L1 1NZ' },
      formerNames: [{ name: 'MULDOON & CO LTD', until: '2026-06-05' }],
    });
    const { clients, owners } = clientsOf('MULDOON & CO LTD');
    const result = radar([bought, ...clients], owners, [{ provider: 'MULDOON & CO LTD', supervisoryBodies: [acca], companiesNationally: 12 }]);
    expect(result.ranked.map((c) => c.name)).not.toContain('MULDOON & CO LTD');
    expect(result.setAside).toEqual([expect.objectContaining({ name: 'MULDOON & CO LTD', network: 'AZETS' })]);
  });

  it('folds a provider registered in the city into the practice of its brand there, as it would any accountancy entry', () => {
    const practice = company({ name: 'KELP ACCOUNTANCY LTD', sicCodes: ['69201'], address: { line1: 'Unit 3 Morris Park', postcode: 'L1 0YD' } });
    // The same firm's other company: no accountancy code, and a different postcode typed for the same unit.
    const verifier = company({ name: 'KELP LIVERPOOL SOUTH LTD', sicCodes: ['82990'], address: { line1: 'Unit 3 Morris Park', postcode: 'L1 0YE' } });
    const { clients, owners } = clientsOf('KELP LIVERPOOL SOUTH LTD');
    const result = radar([practice, verifier, ...clients], owners, [
      { provider: 'KELP LIVERPOOL SOUTH LTD', supervisoryBodies: [acca], companiesNationally: 12 },
    ]);
    expect(result.ranked.filter((c) => c.name.startsWith('KELP'))).toHaveLength(1);
    const kelp = practiceNamed(result, 'KELP LIVERPOOL SOUTH LTD');
    expect(kelp.practice.entities.map((e) => e.company.name).sort()).toEqual(['KELP ACCOUNTANCY LTD', 'KELP LIVERPOOL SOUTH LTD']);
    expect(kelp.footprint.links.verified).toBe(12);
  });

  it('never counts a practice’s own register entries, or another practice’s, among its clients', () => {
    const firm = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: { line1: '5 Castle Street', postcode: 'L1 2AB' } });
    const sister = company({ name: 'HARBOUR PAYROLL LIMITED', sicCodes: ['69202'], address: { line1: '5 Castle Street', postcode: 'L1 2AB' } });
    // Another practice altogether, which happens to use Harbour for its own paperwork.
    const rival = company({
      name: 'TIDE ROW ACCOUNTANCY LIMITED',
      sicCodes: ['69201'],
      address: { line1: 'C/O Harbour Accountants Limited', line2: '80 Bold Street', postcode: 'L1 6JK' },
    });
    const { clients, owners } = clientsOf('HARBOUR ACCOUNTANTS LIMITED');
    const own = [firm, sister, rival].map((c) => owner(c.number, { verification: verifiedBy('HARBOUR ACCOUNTANTS LIMITED') }));
    const result = radar(
      [firm, sister, rival, ...clients],
      [...owners, ...own],
      [{ provider: 'HARBOUR ACCOUNTANTS LIMITED', supervisoryBodies: [acca], companiesNationally: 15 }],
    );

    const harbour = practiceNamed(result, 'HARBOUR ACCOUNTANTS LIMITED');
    expect(harbour.footprint.links).toEqual({ verified: 12, named: 0, address: 0 });
    const inBook = new Set(
      [...harbour.practice.verified, ...harbour.practice.named, ...harbour.practice.sites.flatMap((s) => s.colocated)].map((c) => c.number),
    );
    for (const entry of [firm, sister, rival]) expect(inBook.has(entry.number), entry.name).toBe(false);
  });

  it('says a practice has no legal form only when its name carries none', () => {
    const { clients, owners } = clientsOf('Harbour & Co Chartered Accountants');
    const result = radar(clients, owners, [{ provider: 'Harbour & Co Chartered Accountants', supervisoryBodies: [acca], companiesNationally: 12 }]);
    const harbour = practiceNamed(result, 'HARBOUR & CO CHARTERED ACCOUNTANTS');
    expect(harbour.standing.entity).toBeNull();
    expect(harbour.standing.unreadForm).toBeNull();
  });

  it('does not fold two registered bodies into one practice because they share a word', () => {
    const river = company({ name: 'MERSEY BUSINESS SERVICES LTD', sicCodes: ['69201'], address: { line1: '5 Castle Street', postcode: 'L1 2AB' } });
    const other = company({ name: 'MERSEY ACCOUNTING SOLUTIONS LTD', sicCodes: ['70229'], address: { line1: '8 Park Lane', postcode: 'L3 4EF' } });
    const mine = clientsOf('MERSEY BUSINESS SERVICES LTD');
    const theirs = clientsOf('MERSEY ACCOUNTING SOLUTIONS LTD');
    const lawyers = clientsOf('MERSEY & CO LLP');
    const result = radar(
      [river, other, ...mine.clients, ...theirs.clients, ...lawyers.clients],
      [
        ...mine.owners,
        ...theirs.owners,
        ...lawyers.owners.map((o) => ({ ...o, verification: verifiedBy('MERSEY & CO LLP', 'Solicitors Regulation Authority') })),
      ],
      [
        { provider: 'MERSEY BUSINESS SERVICES LTD', supervisoryBodies: [acca], companiesNationally: 12 },
        { provider: 'MERSEY ACCOUNTING SOLUTIONS LTD', supervisoryBodies: [acca], companiesNationally: 12 },
        { provider: 'MERSEY & CO LLP', supervisoryBodies: ['Solicitors Regulation Authority'], companiesNationally: 400 },
      ],
    );

    expect(practiceNamed(result, 'MERSEY BUSINESS SERVICES LTD').footprint.links.verified).toBe(12);
    expect(practiceNamed(result, 'MERSEY ACCOUNTING SOLUTIONS LTD').footprint.links.verified).toBe(12);
    expect(result.ranked.map((c) => c.name)).not.toContain('MERSEY & CO LLP');
  });

  it('folds a registered provider into a practice with its brand when one owns the other', () => {
    const local = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: { line1: '5 Castle Street', postcode: 'L1 2AB' } });
    const parent = company({
      name: 'HARBOUR ACCOUNTING LIMITED',
      sicCodes: ['69201'],
      address: { line1: '9 Market Place', town: 'BARNSLEY', postcode: 'S72 8BE' },
    });
    const mine = clientsOf('HARBOUR ACCOUNTANTS LIMITED');
    const theirs = clientsOf('HARBOUR ACCOUNTING LIMITED');
    const result = radar(
      [local, ...mine.clients, ...theirs.clients],
      [...mine.owners, ...theirs.owners, owner(local.number, { name: 'Harbour Accounting Limited', kind: 'corporate' })],
      [
        { provider: 'HARBOUR ACCOUNTANTS LIMITED', supervisoryBodies: [acca], companiesNationally: 12 },
        { provider: 'HARBOUR ACCOUNTING LIMITED', supervisoryBodies: [acca], companiesNationally: 400 },
      ],
      [parent],
    );

    const harbour = practiceNamed(result, 'HARBOUR ACCOUNTANTS LIMITED');
    expect(harbour.footprint.links.verified).toBe(24);
    expect(harbour.practice.entities.map((e) => e.company.name)).toEqual(['HARBOUR ACCOUNTANTS LIMITED', 'HARBOUR ACCOUNTING LIMITED']);
  });

  it('still joins a provider known by a trading name to the practice with that brand', () => {
    const firm = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: { line1: '5 Castle Street', postcode: 'L1 2AB' } });
    const { clients, owners } = clientsOf('Harbour Chartered Accountants');
    const result = radar([firm, ...clients], owners, [{ provider: 'Harbour Chartered Accountants', supervisoryBodies: [acca], companiesNationally: 12 }]);
    expect(practiceNamed(result, 'HARBOUR ACCOUNTANTS LIMITED').footprint.links.verified).toBe(12);
  });

  it('does not credit a practice with what a namesake working mostly elsewhere verified', () => {
    const firm = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: { line1: '5 Castle Street', postcode: 'L1 2AB' } });
    const mine = clientsOf('HARBOUR ACCOUNTANTS LIMITED');
    const stray = times(2, (i) => company({ address: { line1: `${i + 40} Oak Road`, postcode: 'L1 3CD' } }));
    const result = radar(
      [firm, ...mine.clients, ...stray],
      [...mine.owners, ...stray.map((c) => owner(c.number, { verification: verifiedBy('Harbour Accountancy') }))],
      [
        { provider: 'HARBOUR ACCOUNTANTS LIMITED', supervisoryBodies: [acca], companiesNationally: 12 },
        { provider: 'Harbour Accountancy', supervisoryBodies: [acca], companiesNationally: 34 },
      ],
    );
    const harbour = practiceNamed(result, 'HARBOUR ACCOUNTANTS LIMITED');
    expect(harbour.footprint.links.verified).toBe(12);
    expect(harbour.practice.providers.map((p) => p.provider)).toEqual(['HARBOUR ACCOUNTANTS LIMITED']);
  });
});

describe('which register entry a name means', () => {
  const entry = (name: string, incorporatedOn = '2010-01-01') => company({ name, sicCodes: ['69201'], incorporatedOn });
  const llp = (name: string) => company({ name, sicCodes: [], category: 'Limited Liability Partnership' });

  it('ties a name that states a legal form only to the entry of exactly that name', () => {
    const scotland = entry('ARMSTRONG WATSON (SCOTLAND) LIMITED');
    // The partnership itself was not among the rows read: its namesake must not stand in for it.
    expect(scannedRegister([], [scotland]).named('ARMSTRONG WATSON LLP')).toBeNull();

    const partnership = llp('ARMSTRONG WATSON LLP');
    expect(scannedRegister([], [scotland, partnership]).named('Armstrong Watson LLP')).toEqual({ entry: partnership, how: 'exact' });
  });

  it('tells a limited company from a partnership of the same name', () => {
    const limited = entry('HARBOUR & CO LIMITED');
    const partnership = llp('HARBOUR & CO LLP');
    const register = scannedRegister([limited], [partnership]);
    expect(register.named('HARBOUR & CO LTD')?.entry).toBe(limited);
    expect(register.named('HARBOUR & CO LLP')?.entry).toBe(partnership);
  });

  it('leaves a name alone when two active entries could be it', () => {
    const one = llp('HARBOUR LLP');
    const two = llp('Harbour, LLP');
    const register = scannedRegister([one, two], []);
    // Written exactly as one of them is registered, it is that one.
    expect(register.named('Harbour LLP')?.entry).toBe(one);
    // Written a third way, it is neither.
    expect(register.named('Harbour - LLP')).toBeNull();
    expect(scannedRegister([one, { ...two, status: 'insolvency' }], []).named('Harbour - LLP')?.entry).toBe(one);
  });

  it('tells apart two bodies whose names differ only in punctuation', () => {
    const dots = entry('B.H. ACCOUNTANCY LIMITED');
    const ampersand = entry('B & H ACCOUNTANCY LIMITED');
    const register = scannedRegister([dots], [ampersand]);
    expect(register.named('B.H. Accountancy Ltd')?.entry).toBe(dots);
    expect(register.named('B & H ACCOUNTANCY LIMITED')?.entry).toBe(ampersand);
    expect(register.writtenAs('B.H. Accountancy Ltd, 363 West Road')?.entry).toBe(dots);
    // Written a third way, it could be either: neither is chosen.
    expect(register.named('BH Accountancy Limited')).toBeNull();
    expect(register.named('B H Accountancy Limited')).toBeNull();
  });

  it('reads a name nobody holds now as the entry that used to hold it', () => {
    const renamed = { ...entry('VOGUE BOOKKEEPING & ACCOUNTANCY LTD'), formerNames: [{ name: 'VOGUE BOOKKEEPING LIMITED', until: '2026-01-21' }] };
    expect(scannedRegister([renamed], []).named('Vogue Bookkeeping Limited')).toEqual({ entry: renamed, how: 'former' });

    // Once another company has taken the name, it is that company's.
    const taker = entry('VOGUE BOOKKEEPING LIMITED');
    expect(scannedRegister([renamed, taker], []).named('Vogue Bookkeeping Limited')).toEqual({ entry: taker, how: 'exact' });

    // Two companies that both once held it cannot say which is meant.
    const other = { ...entry('VOGUE & CO LTD'), formerNames: [{ name: 'VOGUE BOOKKEEPING LIMITED', until: '2019-05-01' }] };
    expect(scannedRegister([renamed, other], []).named('Vogue Bookkeeping Limited')).toBeNull();
  });

  it('matches a trading name loosely, and only to an accountancy entry', () => {
    const harbour = entry('HARBOUR ACCOUNTANTS (LIVERPOOL) LIMITED');
    const plumber = company({ name: 'HARBOUR PLUMBING LIMITED', sicCodes: ['43220'] });
    const register = scannedRegister([plumber], [harbour]);
    expect(register.named('Harbour Accountants')).toEqual({ entry: harbour, how: 'loose' });
    expect(register.named('Harbour Plumbing')).toBeNull();
  });

  it('prefers the entry with exactly that name over a bracketed sibling', () => {
    const register = scannedRegister([], [entry('BK PLUS (BIRMINGHAM) LIMITED', '2001-01-01'), entry('BK PLUS LIMITED', '2015-01-01')]);
    expect(register.named('BK Plus')?.entry.name).toBe('BK PLUS LIMITED');
  });

  it('answers to a name without its brackets only when one entry has it', () => {
    expect(scannedRegister([], [entry('WILLIAMSON CROFT (LIVERPOOL) LIMITED')]).named('Williamson Croft')?.entry.name).toBe(
      'WILLIAMSON CROFT (LIVERPOOL) LIMITED',
    );
    const two = scannedRegister([], [entry('ROSS & PARTNERS (BRISTOL) LIMITED'), entry('ROSS & PARTNERS (BATH) LIMITED')]);
    expect(two.named('Ross & Partners')).toBeNull();
  });

  it('reads the entry out of the start of a “c/o” line', () => {
    const croft = entry('WILLIAMSON CROFT (LIVERPOOL) LIMITED');
    const smith = company({ name: 'SMITH TAX LTD', sicCodes: ['70229'] });
    const register = scannedRegister([smith], [croft]);
    expect(register.writtenAs('Williamson Croft 1 Old Hall Street')?.entry).toBe(croft);
    // Text that states a legal form names that body, whatever code it declares, and nothing looser.
    expect(register.writtenAs('Smith Tax Ltd, 4 Castle Street')).toEqual({ entry: smith, how: 'exact' });
    expect(register.writtenAs('Smith Tax LLP, 4 Castle Street')).toBeNull();
    expect(register.writtenAs('Somebody Else Entirely')).toBeNull();
  });
});

describe('who gets ranked', () => {
  it('sets national networks aside instead of ranking them', () => {
    const office = company({ name: 'BDO SERVICES LIMITED', sicCodes: ['69201'], address: { line1: '5 Temple Square', postcode: 'L1 2AB' } });
    const result = radar([office]);
    expect(result.ranked).toHaveLength(0);
    expect(result.setAside[0]).toMatchObject({ name: 'BDO SERVICES LIMITED', network: 'BDO' });
    expect(nationalNetwork('BDOXY ACCOUNTANTS')).toBeNull();
  });

  it('reports a provider that works mostly elsewhere rather than ranking it', () => {
    const clients = times(6, (i) => company({ address: { line1: `${i + 1} Elm Road`, postcode: 'L1 3CD' } }));
    const owners = clients.map((c) => owner(c.number, { verification: verifiedBy('FARAWAY ACCOUNTANTS LIMITED') }));
    const result = radar(clients, owners, [
      { provider: 'FARAWAY ACCOUNTANTS LIMITED', supervisoryBodies: ['Association of Chartered Certified Accountants (ACCA)'], companiesNationally: 900 },
    ]);
    expect(result.ranked).toHaveLength(0);
    expect(result.unplacedProviders[0]).toMatchObject({ provider: 'FARAWAY ACCOUNTANTS LIMITED', reason: 'mostly-elsewhere' });
  });

  it('gives the same ranking and the same stability every time', () => {
    const make = () => {
      const firms = times(4, (i) =>
        company({
          number: `9000000${i}`,
          name: `FIRM ${i} ACCOUNTANTS LIMITED`,
          sicCodes: ['69201'],
          address: { line1: `${i + 1} Castle Street`, postcode: 'L1 2AB' },
        }),
      );
      const clients = firms.flatMap((f, i) =>
        times(5 + i * 4, (j) =>
          company({
            number: `8${i}${String(j).padStart(6, '0')}`,
            address: { line1: f.address.line1, postcode: 'L1 2AB' },
            charges: { outstanding: j % 3 === 0 ? 1 : 0 },
          }),
        ),
      );
      return radar([...firms, ...clients]).ranked.map((c) => [c.name, c.score.total, c.stability]);
    };
    expect(make()).toEqual(make());
  });
});

describe('scoring', () => {
  it('rises with the logarithm of the count and stops at full marks', () => {
    expect(logPoints(0, 100, 30)).toBe(0);
    expect(logPoints(100, 100, 30)).toBe(30);
    expect(logPoints(500, 100, 30)).toBe(30);
    expect(logPoints(10, 100, 30)).toBeGreaterThan(logPoints(5, 100, 30) + (logPoints(100, 100, 30) - logPoints(95, 100, 30)));
  });
  it('sets full marks at the level of the third-strongest practice', () => {
    const footprint = (fit: number) => ({ fitBook: { weighted: fit }, borrowing: { weighted: fit / 2 }, newBusinesses: { weighted: 1 } });
    expect(calibrate([footprint(500), footprint(300), footprint(120), footprint(40)], 3)).toEqual({ fitBook: 120, borrowing: 60, newBusinesses: 1 });
  });
});
