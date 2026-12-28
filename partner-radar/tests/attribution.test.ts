import { describe, expect, it } from 'vitest';
import { MODEL, type Model } from '@/config/model';
import { filingBaseline, median, siteAssessor, type FilingBaseline } from '@/domain/attribution';
import type { Company } from '@/domain/company';
import type { AttributionLevel, Site, SiteAssessment, SiteLead } from '@/domain/practices';
import { company, times } from './helpers';

const asOf = '2026-12-28';

/**
 * The rules these tests are written under, spelled out so every number below can be read
 * against them, and so retuning the model does not move a boundary here.
 */
const rules: Model['attribution'] = {
  ...MODEL.attribution,
  verifiedMin: 5,
  verifiedShare: 0.5,
  verifiedElsewhereShare: 0.2,
  verifiedCoverage: 0.5,
  verifiedCoverageMinCompanies: 20,
  unlinkedBusyMin: 30,
  namedMin: 5,
  namedShare: 0.2,
  houseStyleShare: 0.8,
  houseStyleMinFilers: 25,
  houseStyleLiftOverCity: 0.15,
  multiTenantUnits: 3,
  formationMedianAgeYears: 3,
  formationUnfiledShare: 0.4,
  formationMinCompanies: 10,
};

const MICRO = 'MICRO ENTITY';
const FULL_EXEMPTION = 'TOTAL EXEMPTION FULL';
const NEVER_FILED = 'NO ACCOUNTS FILED';

/** A city where every company files as `company()` does, so a crowd of default companies shows no filing type of its own. */
const everyoneFilesMicro: FilingBaseline = new Map([[MICRO, 1]]);
/** A city where half the filed accounts are of each of two types. */
const halfAndHalf: FilingBaseline = new Map([
  [MICRO, 0.5],
  [FULL_EXEMPTION, 0.5],
]);

const companies = (count: number, overrides: Parameters<typeof company>[0] = {}): Company[] => times(count, () => company(overrides));
const filing = (count: number, category: string): Company[] => companies(count, { accounts: { category } });

const site = (overrides: Partial<Site> = {}): Site => ({
  key: 'L1 2AB|5 CASTLE STREET',
  postcode: 'L1 2AB',
  lines: ['5 Castle Street'],
  kind: 'street',
  companies: [],
  unitsInBuilding: 0,
  ...overrides,
});

/** A practice plainly at home at the address, which verifies nobody and which no company there mentions. */
const lead = (overrides: Partial<SiteLead> = {}): SiteLead => ({
  credible: true,
  established: true,
  isProvider: false,
  verifiedByLead: 0,
  verifiedByAnyone: 0,
  siteCompanies: 0,
  careOfOthers: 0,
  ownAccounts: null,
  ...overrides,
});

/** A practice that verifies identities: how many companies at the address it verified, out of how many verified by anyone. */
const provider = (verifiedByLead: number, verifiedByAnyone: number, siteCompanies = verifiedByAnyone): Partial<SiteLead> => ({
  isProvider: true,
  verifiedByLead,
  verifiedByAnyone,
  siteCompanies,
});

interface Case {
  site?: Partial<Site>;
  clients?: Company[];
  named?: Company[];
  lead?: Partial<SiteLead>;
  city?: FilingBaseline;
  cityVerifiedRate?: number;
  rules?: Model['attribution'];
}

/**
 * Assesses one address. Whatever a case leaves out is unremarkable: a street-numbered address, no companies,
 * nobody in the city verified. So a case that misses every rule comes out as `medium`, the street reading.
 */
const assess = (c: Case): SiteAssessment =>
  siteAssessor(c.city ?? everyoneFilesMicro, asOf, c.cityVerifiedRate ?? 0, c.rules ?? rules)(
    site(c.site),
    c.clients ?? [],
    c.named ?? [],
    lead({ siteCompanies: c.clients?.length ?? 0, ...c.lead }),
  );

const said = (verdict: SiteAssessment): string => verdict.reasons.join(' ');

describe('the city’s filing mix', () => {
  it('is the share of each accounts type among active companies that have filed', () => {
    const city = [
      ...filing(3, MICRO),
      ...filing(1, FULL_EXEMPTION),
      ...filing(4, 'DORMANT'),
      ...filing(2, NEVER_FILED),
      ...filing(1, ''),
      company({ status: 'insolvency', accounts: { category: 'FULL' } }),
    ];
    expect([...filingBaseline(city)]).toEqual([
      [MICRO, 0.75],
      [FULL_EXEMPTION, 0.25],
    ]);
  });

  it('is empty where nobody has filed', () => {
    expect(filingBaseline(filing(3, 'DORMANT')).size).toBe(0);
  });

  it('takes the middle value, or the mean of the two middle ones', () => {
    expect(median([])).toBeNull();
    expect(median([9, 1, 4])).toBe(4);
    expect(median([9, 1, 4, 2])).toBe(3);
  });
});

describe('a formation or shared-workspace address', () => {
  const young = { incorporatedOn: '2025-01-01' };
  const youngAndUnfiled = { ...young, accounts: { category: NEVER_FILED } };

  it('is not read as a client list: ten companies, half under three years old, two in five never having filed', () => {
    const verdict = assess({ clients: [...companies(6, young), ...companies(4, youngAndUnfiled)] });
    expect(verdict.level).toBe('low');
    expect(verdict.reasons).toHaveLength(1);
    expect(said(verdict)).toContain('under 2.0 years old and 40% have never filed accounts');
    expect(said(verdict)).toContain('formation or shared-workspace address');
  });

  it('stays unattributed however many of the companies name the practice or were verified by it', () => {
    const clients = [...companies(6, young), ...companies(4, youngAndUnfiled)];
    const verdict = assess({ clients, named: clients, lead: provider(10, 10) });
    expect(verdict.level).toBe('low');
    expect(said(verdict)).toContain('formation or shared-workspace address');
  });

  it('counts a company as new until the day it turns three', () => {
    const incorporated = (incorporatedOn: string) => companies(10, { incorporatedOn, accounts: { category: NEVER_FILED } });
    expect(assess({ clients: incorporated('2023-12-29') }).level).toBe('low');
    expect(assess({ clients: incorporated('2023-12-28') }).level).toBe('medium');
  });

  it.each<[string, Company[]]>([
    ['nine companies', [...companies(5, young), ...companies(4, youngAndUnfiled)]],
    [
      'nine active companies and one being struck off',
      [...companies(5, young), ...companies(4, youngAndUnfiled), company({ ...youngAndUnfiled, status: 'strike-off-proposed' })],
    ],
    ['three in ten never having filed', [...companies(7, young), ...companies(3, youngAndUnfiled)]],
    ['more old companies than new ones', [...companies(6), ...companies(4, youngAndUnfiled)]],
    ['no incorporation dates to tell their age by', companies(10, { incorporatedOn: null, accounts: { category: NEVER_FILED } })],
  ])('is an ordinary address with %s', (_, clients) => {
    expect(assess({ clients }).level).toBe('medium');
  });
});

describe('identity verification at an address', () => {
  it('shows the address is shared when a provider verified under a fifth of the companies verified there', () => {
    const verdict = assess({ lead: provider(1, 10) });
    expect(verdict.level).toBe('low');
    expect(said(verdict)).toContain('Owners of 10 companies here');
    expect(said(verdict)).toContain('only 1 through this practice, so the address is shared');

    expect(assess({ lead: provider(2, 10) }).level).toBe('medium');
  });

  it('says nothing against a practice on fewer than five verified companies, or one that verifies nobody itself', () => {
    expect(assess({ lead: provider(0, 4) }).level).toBe('medium');
    expect(assess({ lead: { verifiedByAnyone: 10, siteCompanies: 10 } }).level).toBe('medium');
  });

  it('keeps a shared address shared even when the companies there name the practice', () => {
    const clients = companies(10);
    expect(assess({ clients, named: clients, lead: provider(1, 10) }).level).toBe('low');
  });

  it('ties the address to the practice that verified five companies there, at least half of those verified', () => {
    const verdict = assess({ lead: provider(5, 10) });
    expect(verdict.level).toBe('high');
    expect(verdict.reasons).toHaveLength(1);
    expect(said(verdict)).toContain('Of the 10 companies here');
    expect(said(verdict)).toContain('5 did so through this practice');
  });

  it('does not tie it on four companies, or on under half of those verified', () => {
    expect(assess({ lead: provider(4, 4) }).level).toBe('medium');
    expect(assess({ lead: provider(5, 11) }).level).toBe('medium');
  });

  it('wants the practice to have verified its share of the address: half the rate at which the city is verified', () => {
    // Half the city verified, so a quarter of the address is the floor: five companies in twenty.
    expect(assess({ lead: provider(5, 5, 20), cityVerifiedRate: 0.5 }).level).toBe('high');

    const verdict = assess({ lead: provider(5, 5, 21), cityVerifiedRate: 0.5 });
    expect(verdict.level).toBe('low');
    expect(said(verdict)).toContain('did so for only 5 of the 21 companies registered here (24%, against 50% city-wide through any provider)');
    expect(said(verdict)).toContain('most of them are probably not its clients');
  });

  it('holds thin verification against a provider only from twenty companies at the address', () => {
    expect(assess({ lead: provider(0, 0, 20), cityVerifiedRate: 0.5 }).level).toBe('low');
    expect(assess({ lead: provider(0, 0, 19), cityVerifiedRate: 0.5 }).level).toBe('medium');
    // A practice that verifies nobody is not judged on how many it verified.
    expect(assess({ lead: { siteCompanies: 20 }, cityVerifiedRate: 0.5 }).level).toBe('medium');
  });

  it('lets companies that name the practice outweigh thin verification', () => {
    const clients = companies(25);
    const verdict = assess({ clients, named: clients.slice(0, 5), lead: provider(1, 1, 25), cityVerifiedRate: 0.5 });
    expect(verdict.level).toBe('high');
    expect(said(verdict)).toContain('write the practice');
  });
});

describe('companies that write the practice into their address', () => {
  it('tie the address to it when there are five of them and they are a fifth of the companies there', () => {
    const clients = companies(25);
    const verdict = assess({ clients, named: clients.slice(0, 5) });
    expect(verdict.level).toBe('high');
    expect(verdict.reasons).toHaveLength(1);
    expect(said(verdict)).toContain('5 of the 25 companies here write the practice');
  });

  it('do not when there are four of them, or they are under a fifth', () => {
    const twenty = companies(20);
    expect(assess({ clients: twenty, named: twenty.slice(0, 4) }).level).toBe('medium');
    const twentySix = companies(26);
    expect(assess({ clients: twentySix, named: twentySix.slice(0, 5) }).level).toBe('medium');
  });
});

describe('one filing type across an address', () => {
  it('points to one preparer when four in five filers there file alike and the city does not', () => {
    const verdict = assess({ clients: [...filing(20, FULL_EXEMPTION), ...filing(5, MICRO)], city: halfAndHalf });
    expect(verdict.level).toBe('high');
    expect(verdict.reasons).toHaveLength(1);
    expect(said(verdict)).toContain('80% of the accounts filed from this address are of one type (“total exemption full”, against 50% city-wide)');
    expect(said(verdict)).toContain('points to one firm preparing them');
  });

  it('measures the address against a city mix worked out from the register', () => {
    const city = filingBaseline([...filing(30, MICRO), ...filing(10, FULL_EXEMPTION), ...filing(20, NEVER_FILED)]);
    const verdict = assess({ clients: filing(25, FULL_EXEMPTION), city });
    expect(verdict.level).toBe('high');
    expect(said(verdict)).toContain('against 25% city-wide');
  });

  it('needs twenty-five filers, and four in five of them alike', () => {
    expect(assess({ clients: filing(24, FULL_EXEMPTION), city: halfAndHalf }).level).toBe('medium');
    expect(assess({ clients: [...filing(19, FULL_EXEMPTION), ...filing(6, MICRO)], city: halfAndHalf }).level).toBe('medium');
  });

  it('counts as filers only active companies that have filed something other than dormant accounts', () => {
    const notFilers = [...filing(1, 'DORMANT'), ...filing(1, NEVER_FILED), company({ status: 'insolvency', accounts: { category: FULL_EXEMPTION } })];
    expect(assess({ clients: [...filing(25, FULL_EXEMPTION), ...notFilers], city: halfAndHalf }).level).toBe('high');
    expect(assess({ clients: [...filing(24, FULL_EXEMPTION), ...notFilers], city: halfAndHalf }).level).toBe('medium');
  });

  it('must be fifteen points more common at the address than in the city', () => {
    const clients = filing(25, FULL_EXEMPTION);
    expect(assess({ clients, city: new Map([[FULL_EXEMPTION, 0.85]]) }).level).toBe('high');
    expect(assess({ clients, city: new Map([[FULL_EXEMPTION, 0.86]]) }).level).toBe('medium');
    // A type the city's filers never use is as uncommon as it gets.
    expect(said(assess({ clients, city: everyoneFilesMicro }))).toContain('against 0% city-wide');
  });

  it('at a busy address where no company states a link, counts only if the practice files its own accounts that way', () => {
    const clients = filing(30, FULL_EXEMPTION);
    const whenThePracticeFiles = (ownAccounts: string | null) => assess({ clients, city: halfAndHalf, lead: { ownAccounts } });

    expect(whenThePracticeFiles(FULL_EXEMPTION).level).toBe('high');
    // No entry of its own here, or audited accounts that say nothing about how it prepares a small company's.
    expect(whenThePracticeFiles(null).level).toBe('high');
    expect(whenThePracticeFiles('FULL').level).toBe('high');

    const different = whenThePracticeFiles(MICRO);
    expect(different.level).toBe('low');
    expect(said(different)).toContain('Most file “total exemption full” accounts while the practice files its own as “micro entity”');
    // A dormant practice, or one with no accounts filed, prepares nobody's accounts.
    expect(whenThePracticeFiles('DORMANT').level).toBe('low');
    expect(whenThePracticeFiles(NEVER_FILED).level).toBe('low');
  });

  it('counts however the practice files once the address is smaller, or one company there states a link', () => {
    const filesDifferently = { ownAccounts: MICRO };
    expect(assess({ clients: filing(29, FULL_EXEMPTION), city: halfAndHalf, lead: filesDifferently }).level).toBe('high');

    const clients = filing(30, FULL_EXEMPTION);
    expect(assess({ clients, named: clients.slice(0, 1), city: halfAndHalf, lead: filesDifferently }).level).toBe('high');
    expect(assess({ clients, city: halfAndHalf, lead: { ...filesDifferently, ...provider(1, 1, 30) } }).level).toBe('high');
  });
});

describe('an address tied to the practice in more than one way', () => {
  it('gives every reason that holds: verification, then names, then the filing type', () => {
    const clients = filing(25, FULL_EXEMPTION);
    const verdict = assess({ clients, named: clients.slice(0, 5), city: halfAndHalf, lead: provider(5, 5, 25) });
    expect(verdict.level).toBe('high');
    expect(verdict.reasons).toEqual([
      expect.stringContaining('5 did so through this practice'),
      expect.stringContaining('5 of the 25 companies here write the practice'),
      expect.stringContaining('points to one firm preparing them'),
    ]);
  });

  it('is read as the practice’s whatever else is true of the practice or the building', () => {
    const clients = companies(25);
    const verdict = assess({
      clients,
      named: clients.slice(0, 5),
      site: { kind: 'building', unitsInBuilding: 9 },
      lead: { established: false, credible: false, careOfOthers: 3 },
    });
    expect(verdict.level).toBe('high');
  });
});

describe('an address with nothing tying its companies to the practice', () => {
  it('is not attributed to a practice that is not registered there', () => {
    const verdict = assess({ lead: { established: false } });
    expect(verdict.level).toBe('low');
    expect(said(verdict)).toContain('The practice is not registered at this address and no company here names it');
  });

  it('is not attributed to a company that lists accountancy as a side activity', () => {
    const verdict = assess({ lead: { credible: false } });
    expect(verdict.level).toBe('low');
    expect(said(verdict)).toContain('a company that lists accountancy as a side activity');
  });

  it('is not attributed when other companies register at three suites or units in the building', () => {
    const verdict = assess({ site: { unitsInBuilding: 3 } });
    expect(verdict.level).toBe('low');
    expect(said(verdict)).toContain('3 different suites or units inside this building, so it has several tenants');

    expect(assess({ site: { unitsInBuilding: 2 } }).level).toBe('medium');
  });

  it('gives the first reason that applies: the practice’s standing, then the building', () => {
    const tenanted = { unitsInBuilding: 3 };
    expect(said(assess({ site: tenanted, lead: { established: false, credible: false } }))).toContain('not registered at this address');
    expect(said(assess({ site: tenanted, lead: { credible: false } }))).toContain('side activity');
  });

  it('is read as the practice’s, at medium confidence, when it names a suite, floor or unit', () => {
    const verdict = assess({ site: { kind: 'unit' } });
    expect(verdict.level).toBe('medium');
    expect(said(verdict)).toContain('names a specific suite, floor or unit, which one occupier normally holds');
  });

  it('is read as the practice’s, at medium confidence, when it is a street number with no sign of other tenants', () => {
    const verdict = assess({ site: { kind: 'street' } });
    expect(verdict.level).toBe('medium');
    expect(said(verdict)).toContain('A street-numbered address with no sign of other tenants on the register');
  });

  it('is not attributed when it is only a building name', () => {
    const verdict = assess({ site: { kind: 'building' } });
    expect(verdict.level).toBe('low');
    expect(said(verdict)).toContain('A named building that can house unrelated tenants');
  });
});

describe('a busy address where no company states a link to the practice', () => {
  const thirty = companies(30);
  const noneStatesALink = '30 companies are registered here and none states a link to this practice';

  it('is not attributed on a street number or a building name alone', () => {
    const onAStreet = assess({ clients: thirty, site: { kind: 'street' } });
    expect(onAStreet.level).toBe('low');
    expect(onAStreet.reasons).toHaveLength(1);
    expect(said(onAStreet)).toContain(noneStatesALink);
    expect(said(onAStreet)).toContain('Nothing on the register says which firm they belong to');

    const inABuilding = assess({ clients: thirty, site: { kind: 'building' } });
    expect(inABuilding.level).toBe('low');
    expect(said(inABuilding)).toContain(noneStatesALink);
  });

  it('is still read as the practice’s when it is a suite, which one occupier holds', () => {
    expect(assess({ clients: thirty, site: { kind: 'unit' } }).level).toBe('medium');
  });

  it('is not, even as a suite, once a company there is care of somebody else', () => {
    const one = assess({ clients: thirty, site: { kind: 'unit' }, lead: { careOfOthers: 1 } });
    expect(one.level).toBe('low');
    expect(said(one)).toContain(noneStatesALink);
    expect(said(one)).toContain('1 gives its address as care of somebody else, so another firm works from it');

    const several = assess({ clients: thirty, site: { kind: 'unit' }, lead: { careOfOthers: 3 } });
    expect(said(several)).toContain('3 give their address as care of somebody else');
  });

  it('says so when the practice files its own accounts differently from most companies there', () => {
    const verdict = assess({ clients: thirty, lead: { ownAccounts: FULL_EXEMPTION } });
    expect(verdict.level).toBe('low');
    expect(said(verdict)).toContain(
      'Most file “micro entity” accounts while the practice files its own as “total exemption full”, so nothing shows it prepares them',
    );

    // Somebody else working from the address is the plainer thing to say.
    const hosted = assess({ clients: thirty, lead: { ownAccounts: FULL_EXEMPTION, careOfOthers: 1 } });
    expect(said(hosted)).toContain('care of somebody else');
    expect(said(hosted)).not.toContain('Most file');
  });

  it('is an ordinary address below thirty companies, or once one of them names the practice or was verified by it', () => {
    const hosting = { careOfOthers: 3 };
    expect(assess({ clients: companies(29), lead: hosting }).level).toBe('medium');
    expect(assess({ clients: thirty, named: thirty.slice(0, 1), lead: hosting }).level).toBe('medium');
    expect(assess({ clients: thirty, lead: { ...hosting, ...provider(1, 1, 30) } }).level).toBe('medium');
  });
});

describe('the rules the assessor is given', () => {
  type Threshold = Exclude<keyof Model['attribution'], 'factor'>;
  const twenty = companies(20);
  const twentySix = companies(26);
  const youngAndUnfiled = { incorporatedOn: '2025-01-01', accounts: { category: NEVER_FILED } };

  /** An address that just misses a rule, the threshold that makes it miss, and the verdict once that threshold is moved to meet it. */
  const nearMisses: [Threshold, number, Case, AttributionLevel][] = [
    ['verifiedMin', 4, { lead: provider(4, 4) }, 'high'],
    ['verifiedShare', 0.4, { lead: provider(5, 11) }, 'high'],
    ['verifiedElsewhereShare', 0.25, { lead: provider(2, 10) }, 'low'],
    ['verifiedCoverage', 0.4, { lead: provider(5, 5, 19), cityVerifiedRate: 0.6 }, 'high'],
    ['verifiedCoverageMinCompanies', 19, { lead: provider(0, 0, 19), cityVerifiedRate: 0.5 }, 'low'],
    ['unlinkedBusyMin', 29, { clients: companies(29) }, 'low'],
    ['namedMin', 4, { clients: twenty, named: twenty.slice(0, 4) }, 'high'],
    ['namedShare', 0.15, { clients: twentySix, named: twentySix.slice(0, 5) }, 'high'],
    ['houseStyleShare', 0.75, { clients: [...filing(19, FULL_EXEMPTION), ...filing(6, MICRO)], city: halfAndHalf }, 'high'],
    ['houseStyleMinFilers', 24, { clients: filing(24, FULL_EXEMPTION), city: halfAndHalf }, 'high'],
    ['houseStyleLiftOverCity', 0.1, { clients: filing(25, FULL_EXEMPTION), city: new Map([[FULL_EXEMPTION, 0.86]]) }, 'high'],
    ['multiTenantUnits', 2, { site: { unitsInBuilding: 2 } }, 'low'],
    ['formationMedianAgeYears', 4, { clients: companies(10, { ...youngAndUnfiled, incorporatedOn: '2023-06-01' }) }, 'low'],
    ['formationUnfiledShare', 0.3, { clients: [...companies(7, { incorporatedOn: '2025-01-01' }), ...companies(3, youngAndUnfiled)] }, 'low'],
    ['formationMinCompanies', 9, { clients: companies(9, youngAndUnfiled) }, 'low'],
  ];

  it.each(nearMisses)('decide the verdict: %s', (threshold, value, nearMiss, verdict) => {
    expect(assess(nearMiss).level).toBe('medium');
    expect(assess({ ...nearMiss, rules: { ...rules, [threshold]: value } }).level).toBe(verdict);
  });

  it('are the model’s own when none are given', () => {
    const { namedMin } = MODEL.attribution;
    const clients = companies(namedMin);
    const byTheModel = siteAssessor(everyoneFilesMicro, asOf, 0);
    const here = lead({ siteCompanies: clients.length });
    expect(byTheModel(site(), clients, clients, here).level).toBe('high');
    expect(byTheModel(site(), clients, clients.slice(1), here).level).not.toBe('high');
  });
});
