import type { Company } from '@/domain/company';
import type { Owner } from '@/domain/ownership';

let sequence = 0;

/** A register row with sensible defaults; tests state only what they are about. */
export function company(
  overrides: Partial<Omit<Company, 'address' | 'accounts' | 'charges'>> & {
    address?: Partial<Company['address']>;
    accounts?: Partial<Company['accounts']>;
    charges?: Partial<Company['charges']>;
  } = {},
): Company {
  sequence++;
  const { address, accounts, charges, ...rest } = overrides;
  return {
    number: String(sequence).padStart(8, '0'),
    name: `COMPANY ${sequence} LIMITED`,
    status: 'active',
    statusText: 'Active',
    category: 'Private Limited Company',
    incorporatedOn: '2015-06-01',
    sicCodes: ['43210'],
    ...rest,
    address: { careOf: '', line1: '1 HIGH STREET', line2: '', town: 'LIVERPOOL', postcode: 'L1 1AA', ...address },
    accounts: { category: 'MICRO ENTITY', nextDue: '2027-09-30', lastMadeUp: '2025-12-31', ...accounts },
    charges: { total: 0, outstanding: 0, ...charges },
  };
}

export function owner(companyNumber: string, overrides: Partial<Owner> = {}): Owner {
  return {
    companyNumber,
    name: 'Ms Jane Example',
    kind: 'individual',
    notifiedOn: '2016-04-06',
    ceasedOn: null,
    naturesOfControl: ['ownership-of-shares-75-to-100-percent'],
    verification: null,
    ...overrides,
  };
}

export const verifiedBy = (provider: string, body = 'Association of Chartered Certified Accountants (ACCA)'): Owner['verification'] => ({
  provider,
  supervisoryBodies: [body],
  verifiedOn: '2026-03-01',
});

export const times = <T>(count: number, make: (index: number) => T): T[] => Array.from({ length: count }, (_, i) => make(i));
