import type { IndustryKey, ProductKey } from '@/config/capzy';
import { MODEL, type Model } from '@/config/model';
import { median } from './attribution';
import { isActive, yearsBetween, type Company } from './company';
import type { AttributionLevel, Practice } from './practices';
import { industryOf, isCapzyIndustry, sectorOf, type Sector } from './sectors';

/** One company in a practice's book, with how it got there. */
export interface BookEntry {
  company: Company;
  sector: Sector;
  /** How the register ties the company to the practice, strongest link first. */
  link: BookLink;
  /** How much this entry counts: 1 when verified or named, otherwise the confidence of its address. */
  weight: number;
}

/**
 * - `verified`: the practice verified the identity of one of the company's owners.
 * - `named`: the company's registered address is "care of" the practice.
 * - `address`: the company is registered at the practice's address.
 */
export type BookLink = 'verified' | 'named' | 'address';

export interface Tally {
  /** Companies counted. */
  count: number;
  /** The same companies, each scaled by its confidence weight. This is what scoring uses. */
  weighted: number;
}

/**
 * The companies registered at a practice's address or care of it — the closest thing
 * the public register has to a client list. Counts cover active companies only.
 */
export interface Footprint {
  entries: BookEntry[];
  active: number;
  /** Active companies by their strongest link. */
  links: Record<BookLink, number>;
  /** Active companies in one of the industries Capzy publishes. */
  fitBook: Tally;
  /** Active companies with at least one outstanding charge on the register. */
  borrowing: Tally;
  borrowingOutsideProperty: number;
  /** Active, trading companies incorporated in the last `MODEL.newBusinessMonths` months. */
  newBusinesses: Tally;
  sectors: { sector: Sector; count: number; borrowing: number }[];
  products: { product: ProductKey; count: number; industries: IndustryKey[] }[];
  medianAgeYears: number | null;
  /** Weighted average confidence across the active book, 0–1. */
  confidence: number;
  confidenceLevel: AttributionLevel;
}

export function buildFootprint(practice: Practice, asOf: string, model: Model = MODEL): Footprint {
  // Added strongest link first, so a company keeps the best evidence for it.
  const byNumber = new Map<string, BookEntry>();
  const add = (company: Company, link: BookLink, weight: number) => {
    if (!byNumber.has(company.number)) byNumber.set(company.number, { company, sector: sectorOf(company), link, weight });
  };
  for (const company of practice.verified) add(company, 'verified', 1);
  for (const company of practice.named) add(company, 'named', 1);
  for (const { colocated, assessment } of practice.sites) {
    for (const company of colocated) add(company, 'address', model.attribution.factor[assessment.level]);
  }

  const entries = [...byNumber.values()].sort((a, b) => a.company.number.localeCompare(b.company.number));
  const active = entries.filter((e) => isActive(e.company));
  const tally = (test: (e: BookEntry) => boolean): Tally => {
    const hits = active.filter(test);
    return { count: hits.length, weighted: hits.reduce((sum, e) => sum + e.weight, 0) };
  };

  const isBorrowing = (e: BookEntry) => e.company.charges.outstanding > 0;
  const isNew = (e: BookEntry) => {
    const age = yearsBetween(e.company.incorporatedOn, asOf);
    return age !== null && age * 12 <= model.newBusinessMonths && e.sector !== 'non-trading';
  };

  const sectorCounts = new Map<Sector, { count: number; borrowing: number }>();
  for (const e of active) {
    const s = sectorCounts.get(e.sector) ?? { count: 0, borrowing: 0 };
    s.count++;
    if (isBorrowing(e)) s.borrowing++;
    sectorCounts.set(e.sector, s);
  }

  const productCounts = new Map<ProductKey, { count: number; industries: Map<IndustryKey, number> }>();
  for (const e of active) {
    if (!isCapzyIndustry(e.sector)) continue;
    const product = industryOf(e.sector)?.leadProduct;
    if (!product) continue;
    const p = productCounts.get(product) ?? { count: 0, industries: new Map<IndustryKey, number>() };
    p.count++;
    p.industries.set(e.sector, (p.industries.get(e.sector) ?? 0) + 1);
    productCounts.set(product, p);
  }

  const weightSum = active.reduce((sum, e) => sum + e.weight, 0);
  const confidence = active.length > 0 ? weightSum / active.length : 0;
  const ages = active.map((e) => yearsBetween(e.company.incorporatedOn, asOf)).filter((a): a is number => a !== null);

  return {
    entries,
    active: active.length,
    links: {
      verified: active.filter((e) => e.link === 'verified').length,
      named: active.filter((e) => e.link === 'named').length,
      address: active.filter((e) => e.link === 'address').length,
    },
    fitBook: tally((e) => isCapzyIndustry(e.sector)),
    borrowing: tally(isBorrowing),
    borrowingOutsideProperty: active.filter((e) => isBorrowing(e) && e.sector !== 'property').length,
    newBusinesses: tally(isNew),
    sectors: [...sectorCounts].map(([sector, v]) => ({ sector, ...v })).sort((a, b) => b.count - a.count || a.sector.localeCompare(b.sector)),
    products: [...productCounts]
      .map(([product, v]) => ({
        product,
        count: v.count,
        industries: [...v.industries].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([key]) => key),
      }))
      .sort((a, b) => b.count - a.count || a.product.localeCompare(b.product)),
    medianAgeYears: median(ages),
    confidence,
    confidenceLevel: levelOf(confidence, model.confidence),
  };
}

function levelOf(confidence: number, bands: Model['confidence']): AttributionLevel {
  if (confidence >= bands.high) return 'high';
  return confidence >= bands.medium ? 'medium' : 'low';
}
