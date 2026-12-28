import { describe, expect, it } from 'vitest';
import { MODEL, type Model } from '@/config/model';
import type { Company } from '@/domain/company';
import { buildFootprint } from '@/domain/footprint';
import type { Practice } from '@/domain/practices';
import { runRadar } from '@/domain/radar';
import { calibrate, practiceStanding, rankStability, scorePractice, type FullMarks, type PracticeStanding, type Weights } from '@/domain/scoring';
import { buildRun } from '@/pipeline/build';
import { company, owner, times, verifiedBy } from './helpers';

const asOf = '2026-12-28';
const acca = 'Association of Chartered Certified Accountants (ACCA)';

/** A practice with the companies given as its verified clients, and nothing else. */
const practiceWith = (clients: Company[], overrides: Partial<Practice> = {}): Practice => ({
  key: 'HARBOUR',
  brand: 'HARBOUR',
  entities: [],
  careOfNames: [],
  providers: [],
  confirmation: null,
  namesake: null,
  sites: [],
  named: [],
  verified: clients,
  ...overrides,
});

const entry = (overrides: Parameters<typeof company>[0] = {}) =>
  company({ name: 'HARBOUR ACCOUNTANTS LIMITED', sicCodes: ['69201'], incorporatedOn: '2009-03-01', accounts: { nextDue: '2027-09-30' }, ...overrides });
const withEntry = (c: Company): Partial<Practice> => ({
  entities: [{ company: c, evidence: { kind: 'sic', primary: true, codes: ['69201'] }, brand: 'HARBOUR', inCity: true }],
});
const provider = (bodies: string[]) => ({
  provider: 'HARBOUR ACCOUNTANTS LIMITED',
  bodies,
  supervisoryBodies: bodies,
  companiesNationally: 10,
  companiesInCity: 10,
});

const fullMarks: FullMarks = { fitBook: 20, borrowing: 10, newBusinesses: 5 };
const points = (score: ReturnType<typeof scorePractice>, key: string) => score.components.find((c) => c.key === key)?.points ?? Number.NaN;

describe('what the register lets us check about a practice', () => {
  it('reads age and whether its accounts are overdue off its own entry', () => {
    const standing = practiceStanding(practiceWith([], withEntry(entry())), 'HARBOUR ACCOUNTANTS LIMITED', asOf);
    expect(standing.ageYears).toBeCloseTo(17.8, 1);
    expect(standing.accountsUpToDate).toBe(true);
    expect(standing.unreadForm).toBeNull();

    const overdue = practiceStanding(practiceWith([], withEntry(entry({ accounts: { nextDue: '2026-09-30' } }))), 'HARBOUR ACCOUNTANTS LIMITED', asOf);
    expect(overdue.accountsUpToDate).toBe(false);
  });

  it('says nothing about accounts when there is no entry or no due date', () => {
    expect(practiceStanding(practiceWith([]), 'HARBOUR & CO', asOf)).toMatchObject({ entity: null, ageYears: null, accountsUpToDate: null, unreadForm: null });
    expect(practiceStanding(practiceWith([]), 'HARBOUR LLP', asOf).unreadForm).toBe('limited liability partnership');
    expect(
      practiceStanding(practiceWith([], withEntry(entry({ accounts: { nextDue: null } }))), 'HARBOUR ACCOUNTANTS LIMITED', asOf).accountsUpToDate,
    ).toBeNull();
  });

  it('lists the accountancy bodies that supervise it, once each', () => {
    const standing = practiceStanding(practiceWith([], { providers: [provider(['ICAEW']), provider(['ACCA', 'ICAEW']), provider([])] }), 'HARBOUR', asOf);
    expect(standing.supervisedBy).toEqual(['ACCA', 'ICAEW']);
    expect(standing.isProvider).toBe(true);
  });
});

describe('scoring a practice', () => {
  const clients = times(20, (i) =>
    company({ sicCodes: ['43210'], charges: { outstanding: i < 10 ? 1 : 0 }, incorporatedOn: i < 5 ? '2026-03-01' : '2012-01-01' }),
  );
  const footprint = buildFootprint(practiceWith(clients), asOf);
  const established: PracticeStanding = { entity: entry(), unreadForm: null, ageYears: 17, accountsUpToDate: true, supervisedBy: ['ACCA'], isProvider: true };

  it('gives full marks to a practice at the city’s scale on every measure, and they add up to 100', () => {
    expect(footprint).toMatchObject({ active: 20, fitBook: { count: 20 }, borrowing: { count: 10 }, newBusinesses: { count: 5 } });
    const score = scorePractice(footprint, established, fullMarks);
    expect(score.components.map((c) => [c.key, c.points, c.max])).toEqual([
      ['fitBook', 35, 35],
      ['borrowing', 30, 30],
      ['newBusinesses', 15, 15],
      ['practice', 20, 20],
    ]);
    expect(score.total).toBe(100);
  });

  it('never gives more than full marks, however large the book', () => {
    const score = scorePractice(footprint, established, { fitBook: 2, borrowing: 2, newBusinesses: 2 });
    expect(score.total).toBe(100);
  });

  it('gives nothing for a measure the book has none of', () => {
    const none = buildFootprint(practiceWith(times(6, () => company({ sicCodes: ['68209'], incorporatedOn: '2010-01-01' }))), asOf);
    const score = scorePractice(none, established, fullMarks);
    expect([points(score, 'fitBook'), points(score, 'borrowing'), points(score, 'newBusinesses')]).toEqual([0, 0, 0]);
    expect(score.total).toBe(20);
  });

  it('scores the practice itself on its age and its own accounts', () => {
    const practicePoints = (standing: Partial<PracticeStanding>) => points(scorePractice(footprint, { ...established, ...standing }, fullMarks), 'practice');
    expect(practicePoints({})).toBe(20);
    expect(practicePoints({ accountsUpToDate: false })).toBe(12);
    expect(practicePoints({ ageYears: 3 })).toBe(14);
    expect(practicePoints({ ageYears: 1, accountsUpToDate: null })).toBe(0);
    // Right on the lines the model draws.
    expect(practicePoints({ ageYears: MODEL.practice.establishedYears })).toBe(20);
    expect(practicePoints({ ageYears: MODEL.practice.youngYears, accountsUpToDate: false })).toBe(6);
  });

  it('scores a practice with no record on who supervises it, and lower', () => {
    const noRecord = (standing: Partial<PracticeStanding>) =>
      points(
        scorePractice(
          footprint,
          { entity: null, unreadForm: null, ageYears: null, accountsUpToDate: null, supervisedBy: [], isProvider: false, ...standing },
          fullMarks,
        ),
        'practice',
      );
    expect(noRecord({ supervisedBy: ['ICAEW'], isProvider: true })).toBe(14);
    expect(noRecord({ isProvider: true })).toBe(8);
    expect(noRecord({})).toBe(6);
  });

  it('counts a company tied only by a shared address for less, by how far the address can be trusted', () => {
    const site = (level: 'high' | 'medium' | 'low') => ({
      site: { key: 'door', postcode: 'L1 2AB', lines: ['5 Castle Street'], kind: 'street' as const, companies: clients, unitsInBuilding: 0 },
      named: [],
      verified: [],
      colocated: clients,
      alsoHere: [],
      assessment: { level, reasons: [] },
    });
    const at = (level: 'high' | 'medium' | 'low') => buildFootprint(practiceWith([], { sites: [site(level)] }), asOf);
    expect(at('high').fitBook).toEqual({ count: 20, weighted: 20 });
    expect(at('medium').fitBook).toEqual({ count: 20, weighted: 15 });
    expect(at('medium').confidenceLevel).toBe('medium');
    expect(at('low').fitBook).toEqual({ count: 20, weighted: 0 });
    // The same company tied two ways keeps its strongest link.
    expect(buildFootprint(practiceWith(clients, { sites: [site('medium')] }), asOf)).toMatchObject({
      links: { verified: 20, address: 0 },
      confidenceLevel: 'high',
    });
  });

  it('follows the weights it is given', () => {
    const weights: Weights = { fitBook: 10, borrowing: 10, newBusinesses: 10, practice: 70 };
    const score = scorePractice(footprint, established, fullMarks, weights);
    expect(score.components.map((c) => c.max)).toEqual([10, 10, 10, 70]);
    expect(score.total).toBe(100);
  });
});

describe('the stress test on the ranking', () => {
  /** Three practices and two places: a leader on every measure, and two that trade places with the weights. */
  const candidates = [
    { name: 'leader', fit: 30, practice: 20 },
    { name: 'big book', fit: 22, practice: 4 },
    { name: 'old firm', fit: 12, practice: 20 },
    { name: 'also-ran', fit: 2, practice: 2 },
  ];
  const score = (c: (typeof candidates)[number], weights: Weights) =>
    (c.fit / 30) * (weights.fitBook + weights.borrowing + weights.newBusinesses) + (c.practice / 20) * weights.practice;
  const under = (stability: Partial<Model['stability']>): Model => ({ ...MODEL, stability: { ...MODEL.stability, ...stability } });
  const shares = (model: Model = MODEL) => {
    const result = rankStability(candidates, score, 2, model);
    return Object.fromEntries(candidates.map((c) => [c.name, result.get(c) ?? Number.NaN]));
  };

  it('keeps a practice that leads on every measure on the list however the evidence is weighed', () => {
    expect(shares().leader).toBe(1);
    expect(shares()['also-ran']).toBe(0);
  });

  it('shows two practices that depend on the weights as depending on them', () => {
    const result = shares();
    expect(result['big book']).toBeGreaterThan(0);
    expect(result['big book']).toBeLessThan(1);
    expect(result['old firm']).toBeGreaterThan(0);
    expect(result['old firm']).toBeLessThan(1);
  });

  it('fills exactly the shortlist in every run', () => {
    const total = Object.values(shares()).reduce((a, b) => a + b, 0);
    expect(total).toBeCloseTo(2, 10);
  });

  it('gives the same answer every time, and another seed gives another draw', () => {
    expect(shares()).toEqual(shares());
    expect(shares(under({ seed: 7 }))['big book']).not.toBe(shares()['big book']);
  });

  it('is the plain ranking when the weights are not allowed to move', () => {
    expect(shares(under({ wobble: 0 }))).toEqual({ leader: 1, 'big book': 1, 'old firm': 0, 'also-ran': 0 });
  });

  it('reads the scale off the practice ranked where the model says', () => {
    const footprints = [50, 30, 12, 4].map((n) => ({ fitBook: { weighted: n }, borrowing: { weighted: n / 2 }, newBusinesses: { weighted: 1 } }));
    expect(calibrate(footprints, 1).fitBook).toBe(50);
    expect(calibrate(footprints, 3).fitBook).toBe(12);
    // Fewer practices than the rank: the scale never falls below one company.
    expect(calibrate(footprints.slice(0, 2), 3)).toEqual({ fitBook: 1, borrowing: 1, newBusinesses: 1 });
  });
});

describe('the model as an input', () => {
  /** Five practices with books of different sizes, so there is a list to cut. */
  function city() {
    const firms = times(5, (i) =>
      company({
        name: `FIRM ${'ABCDE'[i]} ACCOUNTANTS LIMITED`,
        sicCodes: ['69201'],
        incorporatedOn: '2009-03-01',
        address: { line1: `${i + 1} Castle Street`, postcode: 'L1 2AB' },
      }),
    );
    const clients = firms.map((firm, i) =>
      times(4 + i * 6, (j) => company({ charges: { outstanding: j % 2 }, address: { line1: `${i * 100 + j} Elm Road`, postcode: 'L1 3CD' } })),
    );
    const background = times(60, (i) => company({ address: { line1: `${i + 500} Dock Road`, postcode: 'L1 9ZZ' } }));
    const owners = firms.flatMap((firm, i) => (clients[i] ?? []).map((c) => owner(c.number, { verification: verifiedBy(firm.name) })));
    return {
      city: { slug: 'liverpool', name: 'Liverpool', postTown: 'LIVERPOOL', postcodeAreas: ['L'] },
      asOf,
      areaCompanies: [...firms, ...clients.flat(), ...background],
      nationalEntries: firms,
      owners,
      verifiers: firms.map((firm, i) => ({ provider: firm.name, supervisoryBodies: [acca], companiesNationally: 4 + i * 6 })),
    };
  }
  const context = {
    owners: [],
    sicLabels: {},
    generatedAt: '2026-12-28T12:00:00.000Z',
    sources: {
      companies: { snapshotDate: asOf, url: 'https://example.test/companies', rows: 1, malformedRows: 0 },
      ownership: { snapshotDate: asOf, url: 'https://example.test/psc', records: 1 },
      capzy: { url: 'https://capzy.com/partners/apply', readOn: asOf },
    },
  };

  it('cuts the list where the model says, and lays the run out under the same rules', () => {
    const model: Model = { ...MODEL, shortlist: 2, bench: 1 };
    const result = runRadar(city(), model);
    expect(result.ranked).toHaveLength(5);
    expect(result.model).toBe(model);

    const built = buildRun(result, context);
    expect(built.summary.model.shortlist).toBe(2);
    expect(built.details.map((d) => [d.rank, d.shortlisted])).toEqual([
      [1, true],
      [2, true],
      [3, false],
    ]);
  });

  it('marks a close call by the line the model draws', () => {
    const strict: Model = { ...MODEL, shortlist: 2, bench: 1, stability: { ...MODEL.stability, closeCallBelow: 1.01 } };
    const lenient: Model = { ...strict, stability: { ...strict.stability, closeCallBelow: 0 } };
    const closeCalls = (model: Model) =>
      buildRun(runRadar(city(), model), context).details.filter((d) => d.brief.caveats.some((line) => line.startsWith('A close call')));
    expect(closeCalls(strict).map((d) => d.rank)).toEqual([1, 2]);
    expect(closeCalls(lenient)).toEqual([]);
  });

  it('changes the scores when a rule changes, and nothing else', () => {
    const base = runRadar(city());
    const harsher = runRadar(city(), { ...MODEL, practice: { ...MODEL.practice, share: { ...MODEL.practice.share, established: 0.1 } } });
    expect(harsher.ranked.map((c) => c.name).sort()).toEqual(base.ranked.map((c) => c.name).sort());
    for (const candidate of harsher.ranked) {
      const before = base.ranked.find((c) => c.name === candidate.name);
      expect(candidate.score.total).toBeCloseTo((before?.score.total ?? Number.NaN) - 0.5 * MODEL.weights.practice, 10);
      expect(candidate.footprint.active).toBe(before?.footprint.active);
    }
  });

  it('keeps the promises its own comments make', () => {
    expect(Object.values(MODEL.weights).reduce((a, b) => a + b, 0)).toBe(100);
    const { share, withoutRecord } = MODEL.practice;
    expect(share.established + share.accountsUpToDate).toBe(1);
    // A practice with nothing to check never outscores one whose record is in good order.
    expect(Math.max(...Object.values(withoutRecord))).toBeLessThan(1);
    expect(MODEL.attribution.factor.high).toBe(1);
    expect(MODEL.attribution.factor.medium).toBeGreaterThan(MODEL.attribution.factor.low);
    expect(MODEL.confidence.high).toBeGreaterThan(MODEL.confidence.medium);

    const { leadEntry } = MODEL;
    const strongest = Math.max(leadEntry.sicPrimary, leadEntry.otherEvidence) + leadEntry.nameSaysAccountancy + leadEntry.fullAccounts + leadEntry.maxAgePoints;
    // Being registered in the city outweighs everything about an entry; being named as the provider outweighs that too.
    expect(leadEntry.inCity).toBeGreaterThan(strongest);
    expect(leadEntry.namedAsProvider).toBeGreaterThan(strongest + leadEntry.inCity);
    // Two companies that state a link to a practice outweigh any register entry at the address.
    expect(2 * MODEL.attribution.claimPerTiedCompany).toBeGreaterThan(strongest);
  });
});
