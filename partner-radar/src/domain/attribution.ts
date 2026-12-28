import { MODEL, type Model } from '@/config/model';
import { isActive, yearsBetween, type Company } from './company';
import type { Site, SiteAssessment, SiteAssessor } from './practices';

/** Accounts categories that mean "nothing to compare": no accounts yet, or dormant. */
const NOT_A_FILING_STYLE = new Set(['', 'NO ACCOUNTS FILED', 'DORMANT']);
const hasFiledAccounts = (c: Company): boolean => !NOT_A_FILING_STYLE.has(c.accounts.category);

/** City-wide share of each accounts category among active companies that have filed. */
export type FilingBaseline = ReadonlyMap<string, number>;

export function filingBaseline(companies: Iterable<Company>): FilingBaseline {
  const counts = new Map<string, number>();
  let total = 0;
  for (const c of companies) {
    if (!isActive(c) || !hasFiledAccounts(c)) continue;
    counts.set(c.accounts.category, (counts.get(c.accounts.category) ?? 0) + 1);
    total++;
  }
  return new Map([...counts].map(([category, n]) => [category, n / total]));
}

export interface HouseStyle {
  category: string;
  share: number;
  cityShare: number;
  filers: number;
}

/** The most common accounts category among companies that have filed, with its share. */
function dominantFiling(companies: readonly Company[], baseline: FilingBaseline): HouseStyle | null {
  const filers = companies.filter((c) => isActive(c) && hasFiledAccounts(c));
  if (filers.length === 0) return null;
  const counts = new Map<string, number>();
  for (const c of filers) counts.set(c.accounts.category, (counts.get(c.accounts.category) ?? 0) + 1);
  const [category, n] = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] as [string, number];
  return { category, share: n / filers.length, cityShare: baseline.get(category) ?? 0, filers: filers.length };
}

export const median = (values: number[]): number | null => {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
};

const pct = (share: number) => `${Math.round(share * 100)}%`;

/** Filing types that say how a small company's accounts were prepared, and so can be compared with its neighbours'. */
const OWN_STYLES = new Set(['MICRO ENTITY', 'TOTAL EXEMPTION FULL', 'UNAUDITED ABRIDGED', 'DORMANT', 'NO ACCOUNTS FILED']);

/**
 * Decides how far "registered at the same address" can be read as "client of this practice".
 * The register never states that relationship, so the answer is a confidence level with
 * the facts behind it — never a claim.
 */
export function siteAssessor(baseline: FilingBaseline, asOf: string, cityVerifiedRate: number, model: Model['attribution'] = MODEL.attribution): SiteAssessor {
  return (site: Site, clients: Company[], named: Company[], lead): SiteAssessment => {
    const active = clients.filter(isActive);
    const reasons: string[] = [];

    const ages = active.map((c) => yearsBetween(c.incorporatedOn, asOf)).filter((a): a is number => a !== null);
    const medianAge = median(ages);
    const unfiled = active.filter((c) => c.accounts.category === 'NO ACCOUNTS FILED').length;
    if (
      active.length >= model.formationMinCompanies &&
      medianAge !== null &&
      medianAge < model.formationMedianAgeYears &&
      unfiled / active.length >= model.formationUnfiledShare
    ) {
      return {
        level: 'low',
        reasons: [
          `Half the companies here are under ${medianAge.toFixed(1)} years old and ${pct(unfiled / active.length)} have never filed accounts, the pattern of a formation or shared-workspace address; only companies tied to the practice by name or verification are counted`,
        ],
      };
    }

    if (lead.isProvider && lead.verifiedByAnyone >= model.verifiedMin && lead.verifiedByLead / lead.verifiedByAnyone < model.verifiedElsewhereShare) {
      return {
        level: 'low',
        reasons: [
          `Owners of ${lead.verifiedByAnyone} companies here had their identity verified through a provider, and only ${lead.verifiedByLead} through this practice, so the address is shared; only companies tied to the practice by name or verification are counted`,
        ],
      };
    }
    // How much of this address the practice verified, against how much of the city any provider verified.
    const coverage = lead.verifiedByLead / Math.max(1, lead.siteCompanies);
    const coverageFloor = cityVerifiedRate * model.verifiedCoverage;
    if (lead.verifiedByLead >= model.verifiedMin && lead.verifiedByLead / lead.verifiedByAnyone >= model.verifiedShare && coverage >= coverageFloor) {
      reasons.push(
        `Of the ${lead.verifiedByAnyone} companies here whose owners verified their identity through a provider, ${lead.verifiedByLead} did so through this practice`,
      );
    }
    if (named.length >= model.namedMin && named.length / Math.max(1, clients.length) >= model.namedShare) {
      reasons.push(`${named.length} of the ${clients.length} companies here write the practice's name into their registered address`);
    }
    // No company here states a link to the practice, and there are too many to wave through.
    const unlinked = lead.verifiedByLead === 0 && named.length === 0 && lead.siteCompanies >= model.unlinkedBusyMin;
    const style = dominantFiling(clients, baseline);
    // One filing type points to one preparer. With no stated link, it points to this practice only if the practice
    // files its own accounts the same way; a practice that files none, or is dormant, prepares nobody's.
    const styleIsNotOwn = unlinked && style !== null && lead.ownAccounts !== null && OWN_STYLES.has(lead.ownAccounts) && lead.ownAccounts !== style.category;
    if (
      style &&
      !styleIsNotOwn &&
      style.filers >= model.houseStyleMinFilers &&
      style.share >= model.houseStyleShare &&
      style.share - style.cityShare >= model.houseStyleLiftOverCity
    ) {
      reasons.push(
        `${pct(style.share)} of the accounts filed from this address are of one type (“${style.category.toLowerCase()}”, against ${pct(style.cityShare)} city-wide), which points to one firm preparing them`,
      );
    }
    if (reasons.length > 0) return { level: 'high', reasons };

    if (lead.isProvider && lead.siteCompanies >= model.verifiedCoverageMinCompanies && coverage < coverageFloor) {
      return {
        level: 'low',
        reasons: [
          `This practice verifies owners’ identities, yet did so for only ${lead.verifiedByLead} of the ${lead.siteCompanies} companies registered here (${pct(coverage)}, against ${pct(cityVerifiedRate)} city-wide through any provider), so most of them are probably not its clients; only companies tied to the practice by name or verification are counted`,
        ],
      };
    }

    const namedOnly = 'only companies tied to the practice by name or verification are counted';
    if (!lead.established) {
      return { level: 'low', reasons: [`The practice is not registered at this address and no company here names it, so ${namedOnly}`] };
    }
    if (!lead.credible) {
      return { level: 'low', reasons: [`The accountancy link to this address is a company that lists accountancy as a side activity, so ${namedOnly}`] };
    }
    if (site.unitsInBuilding >= model.multiTenantUnits) {
      return {
        level: 'low',
        reasons: [
          `Other companies register at ${site.unitsInBuilding} different suites or units inside this building, so it has several tenants; ${namedOnly}`,
        ],
      };
    }
    if (unlinked && (lead.careOfOthers > 0 || site.kind !== 'unit')) {
      const none = `${lead.siteCompanies} companies are registered here and none states a link to this practice: no owner verified their identity through it, and none writes its name`;
      const why =
        lead.careOfOthers > 0
          ? `${lead.careOfOthers} ${lead.careOfOthers === 1 ? 'gives its' : 'give their'} address as care of somebody else, so another firm works from it`
          : styleIsNotOwn && style
            ? `most file “${style.category.toLowerCase()}” accounts while the practice files its own as “${(lead.ownAccounts ?? '').toLowerCase()}”, so nothing shows it prepares them`
            : 'nothing on the register says which firm they belong to';
      return { level: 'low', reasons: [`${none}. ${why.charAt(0).toUpperCase()}${why.slice(1)}; ${namedOnly}`] };
    }
    if (site.kind === 'unit') return { level: 'medium', reasons: ['The address names a specific suite, floor or unit, which one occupier normally holds'] };
    if (site.kind === 'street') return { level: 'medium', reasons: ['A street-numbered address with no sign of other tenants on the register'] };
    return {
      level: 'low',
      reasons: [`A named building that can house unrelated tenants, with nothing on the register tying the other companies to this practice; ${namedOnly}`],
    };
  };
}
