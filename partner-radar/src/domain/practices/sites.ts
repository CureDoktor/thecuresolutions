import { groupPremises, placeLines, premisesOf, type Premises } from '../address';
import type { Company } from '../company';
import { addTo, commonest, pushTo } from './collections';
import type { Site } from './types';

/** Groups every company by the door it is registered at. */
export function indexSites(companies: readonly Company[]): { sites: Map<string, Site>; siteKeyOf: (c: Company) => string | null } {
  const premisesByCompany = new Map<string, Premises>();
  for (const c of companies) {
    const p = premisesOf(c.address);
    if (p) premisesByCompany.set(c.number, p);
  }
  const groupOf = groupPremises([...premisesByCompany.values()]);
  const siteKeyOf = (c: Company): string | null => {
    const p = premisesByCompany.get(c.number);
    return p ? (groupOf.get(p.key) ?? p.key) : null;
  };

  const sites = new Map<string, Site>();
  const spellings = new Map<string, string[]>();
  const units = new Map<string, Set<string>>();
  for (const company of companies) {
    const premises = premisesByCompany.get(company.number);
    const key = siteKeyOf(company);
    if (!premises || !key) continue;
    let site = sites.get(key);
    if (!site) sites.set(key, (site = { key, postcode: premises.postcode, lines: [], kind: premises.kind, companies: [], unitsInBuilding: 0 }));
    site.companies.push(company);
    // A site that any company describes down to the unit is that unit; a numbered street beats a bare name.
    if (premises.kind === 'unit') site.kind = 'unit';
    else if (premises.kind === 'street' && site.kind === 'building') site.kind = 'street';
    pushTo(spellings, key, placeLines(company.address).join('\n'));
    // "UNIT A310, LIVERPOOL BUSINESS CENTRE / 25 GOODLASS ROAD" shows that 25 Goodlass Road has units.
    if (premises.kind === 'unit' && premises.altLine) {
      const building = groupOf.get(`${premises.postcode}|${premises.altLine}`);
      if (building && building !== key) addTo(units, building, premises.line);
    }
  }
  for (const [key, site] of sites) {
    site.lines = commonest(spellings.get(key) ?? [])
      .split('\n')
      .filter(Boolean);
    site.unitsInBuilding = units.get(key)?.size ?? 0;
  }
  return { sites, siteKeyOf };
}
