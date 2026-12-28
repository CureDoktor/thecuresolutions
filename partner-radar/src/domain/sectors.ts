import { INDUSTRIES, type IndustryKey } from '@/config/capzy';
import type { Company } from './company';

/** Where a company sits for a finance conversation. */
export type Sector = IndustryKey | 'property' | 'other-trading' | 'non-trading' | 'unclassified';

export const SECTOR_LABELS: Record<Sector, string> = {
  ...(Object.fromEntries(INDUSTRIES.map((i) => [i.key, i.label])) as Record<IndustryKey, string>),
  property: 'Property',
  'other-trading': 'Other trading',
  'non-trading': 'Holding or dormant',
  unclassified: 'No SIC code given',
};

/** Codes that say "this company does not trade": holding companies, head offices, dormant, residents' management. */
const NON_TRADING_CODES = new Set(['64201', '64202', '64203', '64204', '64205', '64209', '70100', '74990', '98000', '99999']);

const byDivision = new Map<number, (typeof INDUSTRIES)[number]>();
for (const industry of INDUSTRIES) for (const d of industry.divisions) byDivision.set(d, industry);

/** Classifies by the first SIC code a company lists, which the register treats as its main activity. */
export function sectorOf(company: Company): Sector {
  const code = company.sicCodes[0];
  if (!code) return 'unclassified';
  if (NON_TRADING_CODES.has(code) || company.accounts.category === 'DORMANT') return 'non-trading';
  const division = Number(code.slice(0, 2));
  if (division === 68) return 'property';
  const industry = byDivision.get(division);
  if (industry && !industry.exceptCodes?.includes(code)) return industry.key;
  return 'other-trading';
}

const INDUSTRY_KEYS = new Set<string>(INDUSTRIES.map((i) => i.key));
export const isCapzyIndustry = (sector: Sector): sector is IndustryKey => INDUSTRY_KEYS.has(sector);
