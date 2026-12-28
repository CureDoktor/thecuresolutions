import { describe, expect, it } from 'vitest';
import { MODEL } from '@/config/model';
import type { CityDefinition } from '@/domain/city';
import type { Company } from '@/domain/company';
import type { Owner, Verifier } from '@/domain/ownership';
import { indexNationalAccountancy, indexRegisteredNames } from '@/domain/practices';
import { runRadar } from '@/domain/radar';
import { calibrate, logPoints, nationalNetwork } from '@/domain/scoring';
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
    nationalAccountancy: indexNationalAccountancy([...companies, ...national]),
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
    expect(result.ranked.find((c) => c.name === 'HARBOUR ACCOUNTANTS LIMITED')?.footprint.active ?? 0).toBe(0);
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
    expect(result.ranked.find((c) => c.name === 'HARBOUR BOOKKEEPING LIMITED')?.footprint.active ?? 0).toBe(0);

    // A suite is held by one occupier, so the same crowd in a suite is still read as the practice's...
    const suite = { line1: 'Suite 4, Park House', line2: '37 Clarence Street', postcode: 'L1 2AB' };
    const inSuite = company({ name: 'HARBOUR BOOKKEEPING LIMITED', sicCodes: ['69202'], address: suite });
    const suiteCompanies = times(60, (i) => company({ address: suite, accounts: { category: i % 2 ? 'MICRO ENTITY' : 'TOTAL EXEMPTION FULL' } }));
    expect(practiceNamed(radar([inSuite, ...suiteCompanies]), 'HARBOUR BOOKKEEPING LIMITED').footprint.links.address).toBe(60);

    // ...unless one of them says whose office it is.
    const tenant = company({ address: { ...suite, careOf: 'Torr Waterfield' } });
    expect(radar([inSuite, tenant, ...suiteCompanies]).ranked.find((c) => c.name === 'HARBOUR BOOKKEEPING LIMITED')?.footprint.active ?? 0).toBe(0);
  });

  it('reads one filing type as the practice’s work only when the practice files the same way', () => {
    const at = { line1: '17 Hawthorne Drive', postcode: 'L1 2AB' };
    const neighbours = () => times(60, () => company({ address: at, accounts: { category: 'TOTAL EXEMPTION FULL' } }));
    const same = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: at, accounts: { category: 'TOTAL EXEMPTION FULL' } });
    expect(practiceNamed(radar([same, ...neighbours()]), 'HARBOUR ACCOUNTANTS LIMITED').practice.sites[0]?.assessment.level).toBe('high');

    const different = company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], address: at, accounts: { category: 'MICRO ENTITY' } });
    expect(radar([different, ...neighbours()]).ranked.find((c) => c.name === 'HARBOUR ACCOUNTANTS LIMITED')?.footprint.active ?? 0).toBe(0);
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
    expect(result.ranked.find((c) => c.name === 'HARBOUR DIGITAL LIMITED')?.footprint.active ?? 0).toBe(0);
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

  it('leaves a name alone when two active entries hold it', () => {
    const one = company({ name: 'HARBOUR LLP', sicCodes: [] });
    const two = company({ name: 'Harbour, LLP', sicCodes: [] });
    expect(indexRegisteredNames([one, two]).size).toBe(0);
    expect(indexRegisteredNames([one, { ...two, status: 'insolvency' }]).size).toBe(1);
  });
});

describe('matching a name to the register', () => {
  const entry = (name: string, incorporatedOn: string) => company({ name, sicCodes: ['69201'], incorporatedOn });

  it('prefers the company with exactly that name over a bracketed sibling', () => {
    const index = indexNationalAccountancy([entry('BK PLUS (BIRMINGHAM) LIMITED', '2001-01-01'), entry('BK PLUS LIMITED', '2015-01-01')]);
    expect(index.get('BK PLUS')?.name).toBe('BK PLUS LIMITED');
  });

  it('answers to a name without its brackets only when one company has it', () => {
    expect(indexNationalAccountancy([entry('WILLIAMSON CROFT (LIVERPOOL) LIMITED', '2002-01-01')]).get('WILLIAMSON CROFT')?.name).toBe(
      'WILLIAMSON CROFT (LIVERPOOL) LIMITED',
    );
    const two = indexNationalAccountancy([entry('ROSS & PARTNERS (BRISTOL) LIMITED', '2002-01-01'), entry('ROSS & PARTNERS (BATH) LIMITED', '2003-01-01')]);
    expect(two.get('ROSS PARTNERS')).toBeUndefined();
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
    const footprint = (fit: number) => ({ fitBook: { weighted: fit }, borrowing: { weighted: fit / 2 }, newBusinesses: { weighted: 1 } }) as never;
    expect(calibrate([footprint(500), footprint(300), footprint(120), footprint(40)], 3)).toEqual({ fitBook: 120, borrowing: 60, newBusinesses: 1 });
  });
});
