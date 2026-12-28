import { MODEL, type Model } from '@/config/model';
import { heldUntil, nameSaysAccountancy, registeredName } from './accountancy';
import { filingBaseline, siteAssessor } from './attribution';
import { inCity, resolveCity, type CityDefinition, type ResolvedCity } from './city';
import type { Company } from './company';
import type { Owner, Verifier } from './ownership';
import { buildFootprint, type Footprint } from './footprint';
import { discoverPractices, scannedRegister, type Practice, type UnconfirmedHub, type UnplacedProvider } from './practices';
import { calibrate, nationalNetwork, practiceStanding, rankStability, scorePractice, type FullMarks, type PracticeStanding, type Score } from './scoring';

export interface Candidate {
  practice: Practice;
  /** The name to show: the lead register entry's name, or the name companies write after "c/o". */
  name: string;
  footprint: Footprint;
  standing: PracticeStanding;
  score: Score;
  /** Share of re-weighted runs in which this practice still makes the shortlist, 0–1. */
  stability: number;
  /** 1-based position among ranked candidates. */
  rank: number;
}

/** A national firm with a presence in the city: a real prospect, but not a local owner's decision. */
export interface SetAside {
  name: string;
  network: string;
  activeBook: number;
  /** Where its city book is registered, when the register shows one address. */
  address: string[];
}

export interface RadarResult {
  /** The rules this result was ranked under, so that whatever lays it out or audits it reads the same ones. */
  model: Model;
  city: ResolvedCity;
  asOf: string;
  /** The counts that earn full marks in this city. */
  fullMarksAt: FullMarks;
  funnel: {
    /** Companies registered in the postcode areas scanned. */
    areaCompanies: number;
    /** Of those, companies in the city's districts. */
    cityCompanies: number;
    /** Active register entries in the city with accountancy evidence. */
    accountancyEntries: number;
    /** Distinct practices after sister companies are folded together. */
    practices: number;
    /** Practices with at least one company tied to them. */
    practicesWithBook: number;
    /** City companies with a current owner whose identity was verified through a provider. */
    companiesWithVerifiedOwner: number;
    /** Of those, companies whose owner was verified by an accountancy practice found here. */
    companiesVerifiedByPractices: number;
  };
  ranked: Candidate[];
  setAside: SetAside[];
  unconfirmedHubs: UnconfirmedHub[];
  unplacedProviders: UnplacedProvider[];
}

export interface RadarInput {
  city: CityDefinition;
  /** Snapshot date (ISO). */
  asOf: string;
  /** Every company registered in the city's postcode areas. */
  areaCompanies: readonly Company[];
  /**
   * Entries read wherever in the UK they are registered: those with accountancy evidence,
   * and every limited liability partnership (which files no SIC code). A practice or a
   * provider registered outside the city is matched against these.
   */
  nationalEntries: readonly Company[];
  /** PSC records for the area's companies and for the national entries. */
  owners: readonly Owner[];
  /** Identity-verification providers across the UK. */
  verifiers: readonly Verifier[];
}

type Unscored = Omit<Candidate, 'score' | 'stability' | 'rank'>;

/** The whole model, from register rows to a ranked list. Pure: same input, same output. */
export function runRadar(input: RadarInput, model: Model = MODEL): RadarResult {
  const city = resolveCity(input.city, input.areaCompanies, model.city);
  const companies = input.areaCompanies.filter((c) => inCity(city, c));
  const baseline = filingBaseline(companies);
  const cityNumbers = new Set(companies.map((c) => c.number));
  const companiesWithVerifiedOwner = new Set(
    input.owners.filter((o) => o.verification && o.ceasedOn === null && cityNumbers.has(o.companyNumber)).map((o) => o.companyNumber),
  ).size;

  const discovery = discoverPractices({
    cityName: input.city.name,
    asOf: input.asOf,
    companies,
    register: scannedRegister(input.areaCompanies, input.nationalEntries),
    owners: input.owners,
    verifiers: new Map(input.verifiers.map((v) => [v.provider, v])),
    rules: model.attribution,
    leadEntry: model.leadEntry,
    confirmations: input.city.confirmedAccountants,
    assess: siteAssessor(baseline, input.asOf, companiesWithVerifiedOwner / Math.max(1, companies.length), model.attribution),
  });

  const setAside: SetAside[] = [];
  const unscored: Unscored[] = [];
  for (const practice of discovery.practices) {
    const name = displayName(practice);
    const footprint = buildFootprint(practice, input.asOf, model);
    // A practice bought by a national firm keeps its old name on the PSC register for a while; its company's new name gives it away.
    const lead = practice.entities[0]?.company.name;
    const network = nationalNetwork(name, model.nationalNetworks) ?? (lead ? nationalNetwork(lead, model.nationalNetworks) : null);
    if (network) setAside.push({ name, network, activeBook: footprint.active, address: addressOf(practice) });
    else unscored.push({ practice, name, footprint, standing: practiceStanding(practice, name, input.asOf) });
  }
  // National firms often have no SIC code (they are LLPs), so they surface as "c/o" hubs instead.
  const unconfirmedHubs: UnconfirmedHub[] = [];
  for (const hub of discovery.unconfirmedHubs) {
    const network = nationalNetwork(hub.party, model.nationalNetworks);
    if (network) setAside.push({ name: hub.party.toUpperCase(), network, activeBook: hub.companies, address: [hub.postcode] });
    else unconfirmedHubs.push(hub);
  }

  const fullMarksAt = calibrate(
    unscored.map((c) => c.footprint),
    model.fullMarksRank,
  );
  const pool = unscored
    .map((c) => ({ ...c, score: scorePractice(c.footprint, c.standing, fullMarksAt, model.weights, model) }))
    .sort((a, b) => b.score.total - a.score.total || a.name.localeCompare(b.name));
  const stability = rankStability(pool, (c, weights) => scorePractice(c.footprint, c.standing, fullMarksAt, weights, model).total, model.shortlist, model);

  return {
    model,
    city,
    asOf: input.asOf,
    fullMarksAt,
    funnel: {
      areaCompanies: input.areaCompanies.length,
      cityCompanies: companies.length,
      accountancyEntries: discovery.entities.length,
      practices: discovery.practices.length,
      practicesWithBook: pool.filter((c) => c.footprint.active > 0).length + setAside.filter((s) => s.activeBook > 0).length,
      companiesWithVerifiedOwner,
      companiesVerifiedByPractices: new Set(discovery.practices.flatMap((p) => p.verified.map((c) => c.number))).size,
    },
    ranked: pool.map((c, i) => ({ ...c, stability: stability.get(c) ?? 0, rank: i + 1 })),
    setAside: setAside.sort((a, b) => b.activeBook - a.activeBook || a.name.localeCompare(b.name)),
    unconfirmedHubs,
    unplacedProviders: discovery.unplacedProviders,
  };
}

/** The practice's main city address: its largest site, as companies there write it. */
export function addressOf(practice: Practice): string[] {
  const site = practice.sites[0]?.site;
  return site ? [...site.lines, site.postcode] : [];
}

/**
 * The name the PSC register lists a practice under, when that is a name its company has
 * since given up and no provider is listed under the new one. A renamed company is often
 * still known, and still found by its clients, under the old name; the dossier gives both.
 */
function listedUnderFormerName(practice: Practice, company: Company): string | null {
  const listed = practice.providers.map((p) => p.provider);
  if (listed.some((name) => registeredName(name) === registeredName(company.name))) return null;
  return listed.find((name) => heldUntil(company, name) !== null)?.toUpperCase() ?? null;
}

function displayName(practice: Practice): string {
  const entry = practice.entities[0];
  if (entry) return listedUnderFormerName(practice, entry.company) ?? entry.company.name;
  const provider = practice.providers[0];
  if (provider) return provider.provider.toUpperCase();
  const written = practice.careOfNames;
  return (written.find((n) => nameSaysAccountancy(n.text)) ?? written[0])?.text.toUpperCase() ?? practice.brand;
}
