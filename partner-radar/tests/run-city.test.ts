import { afterEach, describe, expect, it, vi } from 'vitest';
import type { LiveRegister } from '@/domain/livecheck';
import { runCity, type CityRows } from '@/pipeline/run-city';
import { company, owner, times, verifiedBy } from './helpers';

// The audit is the real one unless a test says otherwise, so the gate can be seen to close.
const failTheAudit = vi.hoisted(() => ({ on: false }));
vi.mock('@/domain/audit', async (original) => {
  const real = await original<typeof import('@/domain/audit')>();
  return {
    ...real,
    audit: (input: Parameters<typeof real.audit>[0]) => {
      const verdict = real.audit(input);
      if (!failTheAudit.on) return verdict;
      return { passed: false, checks: verdict.checks.map((c, i) => (i === 0 ? { ...c, failures: 1, examples: ['made to fail'] } : c)) };
    },
  };
});
afterEach(() => {
  failTheAudit.on = false;
});

function rows(): CityRows {
  const harbour = company({
    name: 'HARBOUR ACCOUNTANTS LIMITED',
    sicCodes: ['69201'],
    incorporatedOn: '2009-03-01',
    address: { line1: '5 Castle Street', postcode: 'L1 2AB' },
  });
  const clients = times(9, (i) => company({ address: { line1: `${i + 1} Elm Road`, postcode: 'L1 3CD' } }));
  const background = times(60, (i) => company({ address: { line1: `${i + 100} Dock Road`, postcode: 'L1 9ZZ' } }));
  return {
    city: { slug: 'liverpool', name: 'Liverpool', postTown: 'LIVERPOOL', postcodeAreas: ['L'] },
    asOf: '2026-12-28',
    areaCompanies: [harbour, ...clients, ...background],
    nationalEntries: [harbour],
    owners: [
      owner(harbour.number, { name: 'Ms Jane Mary Harbour' }),
      ...clients.map((c) => owner(c.number, { verification: verifiedBy('HARBOUR ACCOUNTANTS LIMITED') })),
    ],
    verifiers: [
      { provider: 'HARBOUR ACCOUNTANTS LIMITED', supervisoryBodies: ['Association of Chartered Certified Accountants (ACCA)'], companiesNationally: 10 },
    ],
  };
}

const context = {
  sicLabels: { '69201': 'Accounting and auditing activities' },
  generatedAt: '2026-12-28T12:00:00.000Z',
  sources: {
    companies: { snapshotDate: '2026-12-28', url: 'https://example.test/companies', rows: 70, malformedRows: 0 },
    ownership: { snapshotDate: '2026-12-28', url: 'https://example.test/psc', records: 10 },
    capzy: { url: 'https://capzy.com/partners/apply', readOn: '2026-12-28' },
  },
};

/** A live register that agrees with the snapshot, and counts how often it is asked. */
function liveRegister(overrides: Partial<LiveRegister> = {}): LiveRegister & { asked: number } {
  const live = {
    asked: 0,
    async company() {
      live.asked++;
      return { name: 'HARBOUR ACCOUNTANTS LIMITED', status: 'active', postcode: 'L1 2AB' };
    },
    async owners() {
      return [{ name: 'Ms Jane Mary Harbour', ceased: false }];
    },
    ...overrides,
  };
  return live;
}

describe('running one city', () => {
  it('hands back the run and its dossiers when the audit passes', async () => {
    const outcome = await runCity(rows(), context);
    if (!outcome.publish) throw new Error('expected a run to publish');
    expect(outcome.run.audit.passed).toBe(true);
    expect(outcome.run.practices[0]?.name).toBe('HARBOUR ACCOUNTANTS LIMITED');
    expect(outcome.details).toHaveLength(outcome.run.practices.length);
    // No live register was offered, so the run makes no claim about one.
    expect(outcome.run.liveCheck).toBeNull();
    expect(outcome.liveCheckFailed).toBeNull();
    expect(outcome.details.every((d) => d.live === null)).toBe(true);
  });

  it('publishes nothing when the audit fails, and does not go on to the live register', async () => {
    failTheAudit.on = true;
    const live = liveRegister();
    const outcome = await runCity(rows(), context, live);
    expect(outcome.publish).toBe(false);
    expect(outcome).not.toHaveProperty('run');
    expect(outcome).not.toHaveProperty('details');
    if (!outcome.publish) expect(outcome.audit.checks.filter((c) => c.failures > 0)).toHaveLength(1);
    expect(live.asked).toBe(0);
  });

  it('records the comparison with the live register on the run and on each dossier compared', async () => {
    const outcome = await runCity(rows(), context, liveRegister());
    if (!outcome.publish) throw new Error('expected a run to publish');
    expect(outcome.run.liveCheck).toMatchObject({ checkedOn: '2026-12-28', places: 1, matched: 1, noRecord: 0, differences: [] });
    expect(outcome.details[0]?.live).toEqual({ checkedOn: '2026-12-28', differences: [] });
  });

  it('says what differs when the live register has moved on', async () => {
    const moved = liveRegister({ company: async () => ({ name: 'HARBOUR ACCOUNTANTS LIMITED', status: 'active', postcode: 'L3 9QQ' }) });
    const outcome = await runCity(rows(), context, moved);
    if (!outcome.publish) throw new Error('expected a run to publish');
    expect(outcome.run.liveCheck?.matched).toBe(0);
    expect(outcome.details[0]?.live?.differences).toEqual(['Its registered office is now at L3 9QQ; the list has L1 2AB.']);
  });

  it('publishes without the comparison, and says why, when it cannot be finished', async () => {
    const broken = liveRegister({
      company: async () => {
        throw new Error('Companies House refused the API key.');
      },
    });
    const outcome = await runCity(rows(), context, broken);
    if (!outcome.publish) throw new Error('expected a run to publish');
    // A check that was not finished is not claimed, in part or in whole.
    expect(outcome.run.liveCheck).toBeNull();
    expect(outcome.details.every((d) => d.live === null)).toBe(true);
    expect(outcome.liveCheckFailed).toBe('Companies House refused the API key.');
  });
});
