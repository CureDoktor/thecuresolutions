import { z } from 'zod';
import { MODEL, type Model } from '@/config/model';
import type { Company } from './company';
import { compareDistricts, districtOf, parsePostcode } from './postcode';
import { normalise } from './text';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'a date as YYYY-MM-DD');
const district = z.string().regex(/^[A-Z]{1,2}\d[A-Z\d]?$/, 'a postcode district such as L15');

/**
 * What has been compared with the live register, outside the pipeline and beyond the
 * automatic checks every run must pass. A new city has none until somebody does it. It
 * counts only for the register snapshot it was made against: run the city on newer
 * data and the list is unreviewed again.
 */
const cityReview = z.strictObject({
  /** Register snapshot the review was made against. */
  snapshot: isoDate,
  /** Day the comparison was made. */
  checkedOn: isoDate,
  /** How many places, from the top, were compared with the live Companies House site: name, status, postcode and owners. */
  places: z.number().int().positive(),
});
export type CityReview = z.infer<typeof cityReview>;

/**
 * Everything needed to run the radar for a city: the shape of `cities/<slug>.json`.
 * This one definition is what the pipeline, the app and the tests all read a city file
 * with. A key it does not know is refused, so a misspelt setting cannot be silently ignored.
 */
export const cityDefinition = z.strictObject({
  /** Also the file's name and the city's address on the site, so it is kept to letters, digits and hyphens. */
  slug: z.string().regex(/^[a-z0-9-]+$/, 'lower-case letters, digits and hyphens'),
  name: z.string().min(1),
  /** Royal Mail post town as companies write it, e.g. "LIVERPOOL". */
  postTown: z.string().regex(/^[A-Z][A-Z .'-]*$/, 'a post town in capitals'),
  /** Postcode areas scanned for candidates, e.g. ["L"]. Keeps the national scan cheap. */
  postcodeAreas: z.array(z.string().regex(/^[A-Z]{1,2}$/, 'a postcode area such as L or LE')).min(1),
  /** Optional manual corrections to the resolved district list. */
  includeDistricts: z.array(district).optional(),
  excludeDistricts: z.array(district).optional(),
  /**
   * "c/o" names that a person has checked are accountancy practices. Partnerships have
   * no company record, so the register alone cannot classify them; each entry records
   * where it was checked.
   */
  confirmedAccountants: z.array(z.strictObject({ careOf: z.string().min(1), source: z.string().min(1), checkedOn: isoDate })).optional(),
  review: cityReview.optional(),
});
export type CityDefinition = z.infer<typeof cityDefinition>;

/** Reads a city file's contents. Throws, naming the file and what is wrong with it, if it is not a city. */
export function parseCity(json: unknown, file: string): CityDefinition {
  const parsed = cityDefinition.safeParse(json);
  if (!parsed.success) throw new Error(`${file} is not a city the radar can run: ${z.prettifyError(parsed.error)}`);
  if (`${parsed.data.slug}.json` !== file.split('/').at(-1)) throw new Error(`${file} must be named after its slug, “${parsed.data.slug}”.`);
  return parsed.data;
}

/** The review that applies to a run on this snapshot, if any. */
export function reviewFor(definition: CityDefinition, snapshotDate: string): CityReview | null {
  return definition.review && definition.review.snapshot === snapshotDate ? definition.review : null;
}

export interface ResolvedCity {
  definition: CityDefinition;
  /** Postcode districts treated as "in the city", in natural order. */
  districts: string[];
  /** Districts in the scanned areas that belong to a different post town, with that town. */
  neighbours: { district: string; postTown: string }[];
}

/**
 * Decides which postcode districts make up the city, from the register itself:
 * a district belongs to the city when most companies registered there give the
 * city as their post town. Liverpool keeps L1–L19 and L21–L38 and drops Bootle (L20, L30),
 * Prescot (L34, L35) and Ormskirk (L39, L40) without anyone maintaining a list by hand.
 */
export function resolveCity(definition: CityDefinition, areaCompanies: Iterable<Company>, rules: Model['city'] = MODEL.city): ResolvedCity {
  const tally = new Map<string, Map<string, number>>();
  for (const company of areaCompanies) {
    const postcode = parsePostcode(company.address.postcode);
    if (!postcode || !definition.postcodeAreas.includes(postcode.area)) continue;
    const town = normalise(company.address.town);
    if (!town) continue;
    const towns = tally.get(postcode.district) ?? new Map<string, number>();
    towns.set(town, (towns.get(town) ?? 0) + 1);
    tally.set(postcode.district, towns);
  }

  const wanted = normalise(definition.postTown);
  const districts = new Set<string>(definition.includeDistricts ?? []);
  const neighbours: ResolvedCity['neighbours'] = [];
  for (const [district, towns] of tally) {
    const total = [...towns.values()].reduce((a, b) => a + b, 0);
    if (total < rules.minCompaniesPerDistrict) continue;
    const [topTown] = [...towns.entries()].sort((a, b) => b[1] - a[1])[0] ?? [''];
    if (topTown === wanted) districts.add(district);
    else neighbours.push({ district, postTown: topTown });
  }
  for (const d of definition.excludeDistricts ?? []) districts.delete(d);

  return {
    definition,
    districts: [...districts].sort(compareDistricts),
    neighbours: neighbours.sort((a, b) => compareDistricts(a.district, b.district)),
  };
}

export function inCity(city: ResolvedCity, company: Company): boolean {
  return city.districts.includes(districtOf(company.address.postcode));
}
