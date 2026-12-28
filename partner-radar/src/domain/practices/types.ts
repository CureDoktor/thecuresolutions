import type { Model } from '@/config/model';
import type { AccountancyEvidence } from '../accountancy';
import type { PremisesKind } from '../address';
import type { Company } from '../company';
import type { Owner, Verifier } from '../ownership';
import type { ScannedRegister } from './register';

/** A register entry we treat as (part of) an accountancy practice, and why. */
export interface PracticeEntity {
  company: Company;
  evidence: AccountancyEvidence;
  brand: string;
  /** False when the entry is registered outside the city and was found through "c/o" text. */
  inCity: boolean;
}

/** One door: every company in the city registered at the same premises. */
export interface Site {
  key: string;
  postcode: string;
  /** The address as most companies here write it. */
  lines: string[];
  kind: PremisesKind;
  companies: Company[];
  /** Distinct suites, floors or units other companies register inside this building. */
  unitsInBuilding: number;
}

/** A company whose registered address is "care of" a named party. */
export interface Mention {
  company: Company;
  /** The party as the company wrote it. */
  party: string;
  brand: string;
  siteKey: string | null;
}

export type AttributionLevel = 'high' | 'medium' | 'low';

/** How far the companies at a site can be read as the lead practice's clients, and why. */
export interface SiteAssessment {
  level: AttributionLevel;
  /** Plain-English reasons, each a statement of fact about the address. */
  reasons: string[];
}

export interface SiteLead {
  /** The lead is plainly an accountancy practice: accountancy is its main SIC code, its name says so, or companies name it. */
  credible: boolean;
  /** The lead is registered at this address, or companies here name it. Verified clients alone do not make an address the practice's own. */
  established: boolean;
  /** The lead verifies identities itself. Only then does "verified by someone else" count against it. */
  isProvider: boolean;
  /** Companies at the site with an owner whose identity the lead verified. */
  verifiedByLead: number;
  /** Companies at the site with an owner verified through any provider. */
  verifiedByAnyone: number;
  /** Companies registered at the site, accountancy entries aside. */
  siteCompanies: number;
  /** Companies here whose address is "care of" somebody other than the lead. */
  careOfOthers: number;
  /** How the lead's own register entry here files its accounts ("MICRO ENTITY"). Null when it has no entry here. */
  ownAccounts: string | null;
}

export type SiteAssessor = (site: Site, clients: Company[], named: Company[], lead: SiteLead) => SiteAssessment;

export interface PracticeSite {
  site: Site;
  /** Companies at this site whose address names the practice. */
  named: Company[];
  /** Companies at this site with an owner whose identity the practice verified. */
  verified: Company[];
  /** Other companies at this site, attributed to the practice. Empty when the site cannot be attributed. */
  colocated: Company[];
  /** Other accountancy entries registered at this site under a different name. */
  alsoHere: PracticeEntity[];
  assessment: SiteAssessment;
}

/** A human check that a "c/o" name the register cannot classify is an accountancy practice. */
export interface Confirmation {
  /** The name as companies write it after "c/o". */
  careOf: string;
  /** Where it was checked, and when. */
  source: string;
  checkedOn: string;
}

/** The practice as an identity-verification provider on the PSC register. */
export interface ProviderLink {
  /** Provider name as registered. */
  provider: string;
  /** Accountancy bodies that supervise it, short form: ["ICAEW"]. Empty when HMRC or another body supervises it. */
  bodies: string[];
  supervisoryBodies: string[];
  /** Companies anywhere in the UK with an owner it verified. */
  companiesNationally: number;
  /** Of those, companies registered in the city. */
  companiesInCity: number;
}

export interface Practice {
  key: string;
  brand: string;
  /** Register entries for the practice, strongest first. Empty for a practice with no company record. */
  entities: PracticeEntity[];
  /** How companies write the practice's name in "c/o" lines, most common first. */
  careOfNames: { text: string; count: number }[];
  providers: ProviderLink[];
  /** Set when the only proof that this is an accountancy practice is a recorded human check. */
  confirmation: Confirmation | null;
  sites: PracticeSite[];
  /**
   * An accountancy company registered elsewhere under the practice's name, where nothing on
   * the register ties the two together. A lead for whoever checks, never shown as its record.
   */
  namesake: Company | null;
  /** Every company in the city whose address names the practice. */
  named: Company[];
  /** Every company in the city with a current owner whose identity the practice verified. */
  verified: Company[];
}

/** An identity-verification provider active in the city that could not be shown to be an accountancy practice there. */
export interface UnplacedProvider {
  provider: string;
  supervisoryBodies: string[];
  companiesInCity: number;
  companiesNationally: number;
  reason: 'mostly-elsewhere' | 'not-accountancy';
}

/** A "c/o" party many companies use that the register does not show to be an accountant. */
export interface UnconfirmedHub {
  party: string;
  companies: number;
  postcode: string;
}

export interface PracticeDiscovery {
  practices: Practice[];
  /** Every active accountancy entry in the city, including ones folded into another practice. */
  entities: PracticeEntity[];
  unconfirmedHubs: UnconfirmedHub[];
  unplacedProviders: UnplacedProvider[];
}

export interface DiscoveryInput {
  cityName: string;
  /** Date of the register snapshot (ISO). Ages are measured to this date, so a run is reproducible. */
  asOf: string;
  /** Every company registered in the city's districts. */
  companies: readonly Company[];
  /** Answers which register entry a name means, over every row the run read. */
  register: ScannedRegister;
  /** PSC records for the city's companies. */
  owners: readonly Owner[];
  /** Every identity-verification provider in the UK, by name. */
  verifiers: ReadonlyMap<string, Verifier>;
  /** The attribution rules: what makes a provider local, an address a practice's hub, a "c/o" link explicit. */
  rules: Model['attribution'];
  /** How to tell which of a practice's entries is the practice itself. */
  leadEntry: Model['leadEntry'];
  /** "c/o" names a person has confirmed to be accountancy practices. */
  confirmations?: readonly Confirmation[];
  assess: SiteAssessor;
}
