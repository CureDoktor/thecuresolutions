import type { Company } from './company';
import type { Confirmation } from './practices';
import { compareDistricts, districtOf, parsePostcode } from './postcode';
import { normalise } from './text';

/** Everything needed to run the radar for a city. Lives in `cities/<slug>.json`. */
export interface CityDefinition {
  slug: string;
  name: string;
  /** Royal Mail post town as companies write it, e.g. "LIVERPOOL". */
  postTown: string;
  /** Postcode areas scanned for candidates, e.g. ["L"]. Keeps the national scan cheap. */
  postcodeAreas: string[];
  /** Optional manual corrections to the resolved district list. */
  includeDistricts?: string[];
  excludeDistricts?: string[];
  /**
   * "c/o" names that a person has checked are accountancy practices. Partnerships have
   * no company record, so the register alone cannot classify them; each entry records
   * where it was checked.
   */
  confirmedAccountants?: Confirmation[];
}

export interface ResolvedCity {
  definition: CityDefinition;
  /** Postcode districts treated as "in the city", in natural order. */
  districts: string[];
  /** Districts in the scanned areas that belong to a different post town, with that town. */
  neighbours: { district: string; postTown: string }[];
}

/** Districts with fewer registered companies than this are PO-box or large-user codes, not places. */
const MIN_COMPANIES_PER_DISTRICT = 50;

/**
 * Decides which postcode districts make up the city, from the register itself:
 * a district belongs to the city when most companies registered there give the
 * city as their post town. Liverpool keeps L1–L19 and L21–L38 and drops Bootle (L20, L30),
 * Prescot (L34, L35) and Ormskirk (L39, L40) without anyone maintaining a list by hand.
 */
export function resolveCity(definition: CityDefinition, areaCompanies: Iterable<Company>): ResolvedCity {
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
    if (total < MIN_COMPANIES_PER_DISTRICT) continue;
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
