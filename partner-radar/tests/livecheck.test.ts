import { describe, expect, it } from 'vitest';
import { compareWithLive, differences, type LiveCompany, type LiveOwner, type LiveRegister } from '@/domain/livecheck';
import type { PracticeDetail } from '@/domain/published';

/** Only the parts of a published practice that the comparison reads. */
function practice(overrides: Partial<Pick<PracticeDetail, 'slug' | 'tradingName' | 'entity' | 'people'>> = {}): PracticeDetail {
  return {
    slug: 'harbour',
    tradingName: 'Harbour Accountants',
    entity: { number: '01234567', name: 'HARBOUR ACCOUNTANTS LIMITED', registeredOffice: ['5 CASTLE STREET', 'LIVERPOOL', 'L1 2AB'] },
    people: [
      { name: 'Gary Andrew Harris', entryNumber: '01234567', entryName: 'HARBOUR ACCOUNTANTS LIMITED' },
      { name: 'BROOKS & CO HOLDING LIMITED', entryNumber: '01234567', entryName: 'HARBOUR ACCOUNTANTS LIMITED' },
    ],
    ...overrides,
  } as unknown as PracticeDetail;
}

const company: LiveCompany = { name: 'Harbour Accountants Limited', status: 'active', postcode: 'l1 2ab' };
const owners = (list: LiveOwner[]) => new Map([['01234567', list]]);
const current: LiveOwner[] = [
  { name: 'Mr Gary Andrew Harris', ceased: false },
  { name: 'Brooks & Co Holding Limited', ceased: false },
];

describe('comparing a practice with the live register', () => {
  it('finds nothing to report when name, status, postcode and owners all agree', () => {
    expect(differences(practice(), company, owners(current))).toEqual([]);
  });

  it('says what has changed, in words', () => {
    const found = differences(
      practice(),
      { name: 'Harbour Advisory Limited', status: 'liquidation', postcode: 'L3 4EF' },
      owners([{ name: 'Mr Gary Andrew Harris', ceased: true }, current[1] as LiveOwner]),
    );
    expect(found).toEqual([
      'It is now registered as “Harbour Advisory Limited”.',
      'Its status on the register is now “liquidation”.',
      'Its registered office is now at L3 4EF; the list has L1 2AB.',
      'The register no longer names Gary Andrew Harris as an owner of HARBOUR ACCOUNTANTS LIMITED.',
    ]);
  });

  it('reports a company that has left the register, and has nothing to say of a practice with no record', () => {
    expect(differences(practice(), null, new Map())).toEqual(['Companies House no longer lists company 01234567.']);
    expect(differences(practice({ entity: null }), null, new Map())).toEqual([]);
  });

  it('counts matches, differences and practices with nothing to compare', async () => {
    const register: LiveRegister = {
      company: async (number) => (number === '01234567' ? company : { ...company, status: 'dissolved' }),
      owners: async () => current,
    };
    const moved = practice({
      slug: 'quay',
      tradingName: 'Quay & Co',
      entity: { ...practice().entity, number: '07654321' } as PracticeDetail['entity'],
      people: [],
    });
    const { summary, bySlug } = await compareWithLive([practice(), moved, practice({ slug: 'partnership', entity: null })], register, '2026-12-28');
    expect(summary).toEqual({
      checkedOn: '2026-12-28',
      places: 3,
      matched: 1,
      noRecord: 1,
      differences: [{ slug: 'quay', name: 'Quay & Co', what: ['Its status on the register is now “dissolved”.'] }],
    });
    expect([...bySlug.keys()]).toEqual(['harbour', 'quay']);
  });

  it('claims nothing when the register cannot be read', async () => {
    const broken: LiveRegister = {
      company: async () => {
        throw new Error('Companies House refused the API key.');
      },
      owners: async () => [],
    };
    await expect(compareWithLive([practice()], broken, '2026-12-28')).rejects.toThrow('refused');
  });
});
