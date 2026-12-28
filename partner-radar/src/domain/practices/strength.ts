import type { Model } from '@/config/model';
import { nameSaysAccountancy } from '../accountancy';
import { yearsBetween } from '../company';
import type { PracticeEntity } from './types';

const FULL_ACCOUNTS = new Set([
  'TOTAL EXEMPTION FULL',
  'UNAUDITED ABRIDGED',
  'SMALL',
  'MEDIUM',
  'FULL',
  'GROUP',
  'AUDIT EXEMPTION SUBSIDIARY',
  'AUDITED ABRIDGED',
]);

/**
 * How much a register entry looks like the practice itself rather than a side company:
 * accountancy as the main activity, a name that says so, accounts of some substance, and age.
 * The points for each are in the model (`leadEntry`).
 */
export function entityStrength(e: PracticeEntity, asOf: string, points: Model['leadEntry']): number {
  const { company, evidence } = e;
  let score = points.otherEvidence;
  if (evidence.kind === 'sic') score = evidence.primary ? points.sicPrimary : points.sicSecondary;
  if (nameSaysAccountancy(company.name)) score += points.nameSaysAccountancy;
  if (FULL_ACCOUNTS.has(company.accounts.category)) score += points.fullAccounts;
  else if (company.accounts.category === 'MICRO ENTITY') score += points.microAccounts;
  return score + Math.min(points.maxAgePoints, (yearsBetween(company.incorporatedOn, asOf) ?? 0) / points.yearsPerPoint);
}
