import { accountancyEvidence, type AccountancyEvidence, brandOf, coreName, legalForm, nameSaysAccountancy, registeredName } from './accountancy';
import { careOfParty, groupPremises, placeLines, premisesOf, type Premises, type PremisesKind } from './address';
import { isActive, yearsBetween, type Company } from './company';
import { accountancyBodies, isCurrent, type Owner, type Verifier } from './ownership';
import { districtOf } from './postcode';
import { normalise, tokens } from './text';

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
  sites: Map<string, Site>;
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
  /** Accountancy entries anywhere in the UK, keyed by `coreName`, for matching "c/o" text. */
  nationalAccountancy: ReadonlyMap<string, Company>;
  /** Every active company scanned, by `registeredName`: finds the entry that holds a practice's exact name. See `indexRegisteredNames`. */
  registeredEntries: ReadonlyMap<string, Company>;
  /** PSC records for the city's companies. */
  owners: readonly Owner[];
  /** Every identity-verification provider in the UK, by name. */
  verifiers: ReadonlyMap<string, Verifier>;
  /** A provider with no company record in the city counts as local when this share of its verified companies is in the city. */
  localShare: number;
  /** Verified companies at one address, and the share of all provider-verified companies there, that make it the practice's hub. */
  hub: { min: number; share: number };
  /** "c/o" names a person has confirmed to be accountancy practices. */
  confirmations?: readonly Confirmation[];
  /** Minimum "c/o" count for a non-lead practice at a site to stand on its own. */
  namedMin: number;
  assess: SiteAssessor;
}

interface Draft {
  key: string;
  brand: string;
  entities: PracticeEntity[];
  mentions: Mention[];
  providers: ProviderLink[];
  /** Company numbers with a current owner one of `providers` verified. */
  verified: Set<string>;
  confirmation: Confirmation | null;
}

/** What a practice has at one site: its register entries there, and the companies tied to it. */
interface Presence {
  entities: PracticeEntity[];
  named: Company[];
  verified: Company[];
}

/**
 * Finds the accountancy practices in a city and the companies tied to each.
 *
 * Three kinds of evidence make a practice: register entries that declare accountancy;
 * identity-verification providers supervised by an accountancy body, named on the PSC
 * register against the owners they verified; and companies that write a practice's
 * name into their own registered address ("c/o Stuart McBain Ltd Accountants"). The
 * last two find partnerships that have no company record at all, and practices whose
 * own record declares no accountancy code (no limited liability partnership files one);
 * those are tied to their record by its exact registered name.
 */
export function discoverPractices(input: DiscoveryInput): PracticeDiscovery {
  const { cityName, asOf, companies, namedMin } = input;

  const { sites, siteKeyOf } = indexSites(companies);

  const accountancyNumbers = new Set<string>();
  const entities: PracticeEntity[] = [];
  for (const company of companies) {
    const evidence = accountancyEvidence(company);
    if (!evidence) continue;
    accountancyNumbers.add(company.number);
    if (isActive(company)) entities.push({ company, evidence, brand: brandOf(company.name, { cityName }), inCity: true });
  }

  // Practices start as brands. One-word brands are common words or surnames, so they
  // only join up within a postcode district.
  const practiceKey = (brand: string, postcode: string) => (brand.includes(' ') ? brand : `${brand}@${districtOf(postcode)}`);
  const drafts = new Map<string, Draft>();
  const draftFor = (key: string, brand: string): Draft => {
    let d = drafts.get(key);
    if (!d) drafts.set(key, (d = { key, brand, entities: [], mentions: [], providers: [], verified: new Set(), confirmation: null }));
    return d;
  };
  for (const e of entities) draftFor(practiceKey(e.brand, e.company.address.postcode), e.brand).entities.push(e);

  const byNumber = new Map(companies.map((c) => [c.number, c]));

  /**
   * Gives a practice the register entry that holds exactly this name, if one was scanned
   * and no practice has it yet. Names are unique on the register, so the entry is the
   * body the name refers to. It then stops counting as anybody's client.
   */
  const attachOwnEntry = (draft: Draft, name: string, bodies: string[]): boolean => {
    const key = registeredName(name);
    const own = key ? input.registeredEntries.get(key) : undefined;
    if (!own) return false;
    for (const d of drafts.values()) if (d.entities.some((e) => e.company.number === own.number)) return d === draft;
    draft.entities.push({
      company: own,
      evidence: accountancyEvidence(own) ?? { kind: 'own-name', bodies },
      brand: draft.brand,
      inCity: byNumber.has(own.number),
    });
    accountancyNumbers.add(own.number);
    return true;
  };

  const unplacedProviders = linkProviders({ input, drafts, draftFor, practiceKey, byNumber, siteKeyOf, attachOwnEntry });

  // "c/o" mentions join a practice only when the register, the wording or a recorded
  // human check says the named party is an accountant.
  const loose = new Map<string, Mention[]>();
  const careOfSomeone = new Set<string>();
  const draftsAtSite = new Map<string, Set<Draft>>();
  for (const d of drafts.values()) {
    for (const e of d.entities) {
      const siteKey = siteKeyOf(e.company);
      if (siteKey) addTo(draftsAtSite, siteKey, d);
    }
  }
  for (const company of companies) {
    if (accountancyNumbers.has(company.number)) continue;
    const careOf = careOfParty(company.address);
    if (!careOf) continue;
    const brand = brandOf(careOf.party, { cityName, party: true });
    if (!brand) continue;
    careOfSomeone.add(company.number);
    const mention: Mention = { company, party: careOf.party, brand, siteKey: siteKeyOf(company) };
    const known = drafts.get(practiceKey(brand, company.address.postcode));
    if (!known) {
      pushTo(loose, practiceKey(brand, company.address.postcode), mention);
      continue;
    }
    known.mentions.push(mention);
    if (mention.siteKey) addTo(draftsAtSite, mention.siteKey, known);
  }

  const confirmed = new Map((input.confirmations ?? []).map((c) => [brandOf(c.careOf, { cityName, party: true }), c]));
  const unconfirmedHubs: UnconfirmedHub[] = [];
  for (const [key, mentions] of loose) {
    const first = mentions[0];
    if (!first) continue;
    // "DSG CASTLE CHAMBERS" at a site where DSG is already established is DSG.
    const siteKey = commonest(mentions.map((m) => m.siteKey ?? ''));
    const neighbour = [...(draftsAtSite.get(siteKey) ?? [])].find((d) => first.brand.startsWith(`${d.brand} `));
    if (neighbour) {
      neighbour.mentions.push(...mentions);
      continue;
    }
    const national = matchNational(mentions, input.nationalAccountancy);
    const confirmation = confirmed.get(first.brand) ?? null;
    if (national || confirmation || mentions.some((m) => nameSaysAccountancy(m.party))) {
      const draft = draftFor(key, first.brand);
      draft.mentions.push(...mentions);
      draft.confirmation = national ? null : confirmation;
      const evidence = national && accountancyEvidence(national);
      if (national && evidence) draft.entities.push({ company: national, evidence, brand: first.brand, inCity: false });
      // "c/o Smith Accountants Ltd" names a registered body outright, whatever code that body declares.
      else if (draft.entities.length === 0) countTexts(mentions.map((m) => m.party)).some(({ text }) => attachOwnEntry(draft, text, []));
    } else if (mentions.length >= namedMin) {
      unconfirmedHubs.push({ party: commonest(mentions.map((m) => m.party)), companies: mentions.length, postcode: first.company.address.postcode });
    }
  }

  const practiceSites = claimSites({ drafts, sites, siteKeyOf, accountancyNumbers, careOfSomeone, byNumber, input });

  const strength = (e: PracticeEntity) => entityStrength(e, asOf);
  const practices: Practice[] = [];
  for (const d of drafts.values()) {
    const ownSites = practiceSites.get(d.key) ?? [];
    if (ownSites.length === 0 && d.mentions.length === 0 && d.verified.size === 0) continue;
    // The entry the register names as the provider is the practice itself, whatever else shares its brand.
    const providerNames = new Set(d.providers.map((p) => coreName(p.provider)));
    // Between two such entries, the one registered in the city is the one to show for this city.
    const rank = (e: PracticeEntity) => strength(e) + (providerNames.has(coreName(e.company.name)) ? 100 : 0) + (e.inCity ? 20 : 0);
    practices.push({
      key: d.key,
      brand: d.brand,
      entities: [...d.entities].sort((a, b) => rank(b) - rank(a) || a.company.number.localeCompare(b.company.number)),
      careOfNames: countTexts(d.mentions.map((m) => m.party)),
      providers: [...d.providers].sort((a, b) => b.companiesInCity - a.companiesInCity || a.provider.localeCompare(b.provider)),
      confirmation: d.confirmation,
      sites: ownSites.sort((a, b) => bookSize(b) - bookSize(a) || a.site.key.localeCompare(b.site.key)),
      named: d.mentions.map((m) => m.company),
      verified: [...d.verified].sort().flatMap((n) => byNumber.get(n) ?? []),
    });
  }
  practices.sort((a, b) => a.key.localeCompare(b.key));
  unconfirmedHubs.sort((a, b) => b.companies - a.companies || a.party.localeCompare(b.party));

  return { practices, sites, entities, unconfirmedHubs, unplacedProviders };
}

const bookSize = (s: PracticeSite) => s.named.length + s.verified.length + s.colocated.length;

/**
 * Ties identity-verification providers to practices. A provider joins an existing
 * practice by registered name or brand. A provider with no company record in the city
 * becomes a practice of its own only when it is an accountancy firm and is plainly
 * local: most of the companies it verified are in the city, or several of them share
 * one city address (a regional firm's local office). Everything else is reported, not ranked.
 */
function linkProviders(args: {
  input: DiscoveryInput;
  drafts: Map<string, Draft>;
  draftFor: (key: string, brand: string) => Draft;
  practiceKey: (brand: string, postcode: string) => string;
  byNumber: Map<string, Company>;
  siteKeyOf: (c: Company) => string | null;
  attachOwnEntry: (draft: Draft, name: string, bodies: string[]) => boolean;
}): UnplacedProvider[] {
  const { input, drafts, draftFor, practiceKey, byNumber, siteKeyOf, attachOwnEntry } = args;
  const { cityName } = input;

  const clients = new Map<string, Set<string>>();
  for (const owner of input.owners) {
    if (!owner.verification || !isCurrent(owner) || !byNumber.has(owner.companyNumber)) continue;
    addTo(clients, owner.verification.provider, owner.companyNumber);
  }

  // Current owners of each company: a person's name as written, a corporate owner's in its registered spelling.
  const ownersOf = new Map<string, Set<string>>();
  for (const owner of input.owners) if (isCurrent(owner)) addTo(ownersOf, owner.companyNumber, registeredName(owner.name) ?? normalise(owner.name));
  const sameFirm = (a: Company, b: Company): boolean => {
    const door = siteKeyOf(a);
    if (door !== null && door === siteKeyOf(b)) return true;
    const ownersA = ownersOf.get(a.number) ?? new Set<string>();
    const ownersB = ownersOf.get(b.number) ?? new Set<string>();
    if ([...ownersA].some((name) => ownersB.has(name))) return true;
    return ownersA.has(registeredName(b.name) ?? '') || ownersB.has(registeredName(a.name) ?? '');
  };

  const byCoreName = new Map<string, Draft>();
  const byBrand = new Map<string, Draft[]>();
  for (const d of drafts.values()) {
    pushTo(byBrand, d.brand, d);
    for (const e of d.entities) byCoreName.set(coreName(e.company.name), d);
  }

  const unplaced: UnplacedProvider[] = [];
  for (const [provider, numbers] of [...clients].sort((a, b) => a[0].localeCompare(b[0]))) {
    const verifier = input.verifiers.get(provider);
    const companiesNationally = Math.max(verifier?.companiesNationally ?? 0, numbers.size);
    const supervisoryBodies = verifier?.supervisoryBodies ?? [];
    const bodies = accountancyBodies(supervisoryBodies);
    const link: ProviderLink = { provider, bodies, supervisoryBodies, companiesNationally, companiesInCity: numbers.size };
    const brand = brandOf(provider, { cityName });

    // Local means most of what it verified is in the city, or several of them share one city address.
    const atSites = countTexts(
      [...numbers].flatMap((n) => {
        const company = byNumber.get(n);
        return (company && siteKeyOf(company)) || [];
      }),
    );
    const local = numbers.size / companiesNationally >= input.localShare || (atSites[0]?.count ?? 0) >= input.hub.min;

    let draft = byCoreName.get(coreName(provider));
    if (!draft) {
      const sameBrand = byBrand.get(brand) ?? [];
      if (legalForm(provider) === null) {
        // A provider known by a trading name ("Harbour & Co") joins the one practice with its brand,
        // if it is local: a namesake that works mostly elsewhere is somebody else's firm.
        // A one-word brand can belong to two firms in different districts; only an unambiguous match joins.
        if (local && sameBrand.length === 1) draft = sameBrand[0];
      } else {
        // One named as a registered body ("Harbour Tax Ltd") is a different entry from any the
        // practice holds, and a shared word does not make two bodies one firm. It joins only
        // where the register ties them: the same door, a shared owner, or one owning the other.
        const own = input.registeredEntries.get(registeredName(provider) ?? '');
        const kin = own ? sameBrand.filter((d) => d.entities.some((e) => sameFirm(own, e.company))) : [];
        if (kin.length === 1) draft = kin[0];
      }
    }
    if (!draft) {
      const national = input.nationalAccountancy.get(coreName(provider));
      const isAccountancy = bodies.length > 0 || nameSaysAccountancy(provider) !== null || national !== undefined;
      if (!local || !isAccountancy) {
        if (numbers.size >= input.hub.min) {
          unplaced.push({
            provider,
            supervisoryBodies,
            companiesInCity: numbers.size,
            companiesNationally,
            reason: local ? 'not-accountancy' : 'mostly-elsewhere',
          });
        }
        continue;
      }
      // Its home is where its own entry is registered; failing that, where most of the companies it verified are.
      const own = input.registeredEntries.get(registeredName(provider) ?? '');
      const districts = countTexts([...numbers].map((n) => districtOf(byNumber.get(n)?.address.postcode ?? '')));
      draft = draftFor(practiceKey(brand, own?.address.postcode ?? `${districts[0]?.text ?? ''} 0AA`), brand);
      const evidence = national && isActive(national) ? accountancyEvidence(national) : null;
      if (national && evidence && draft.entities.length === 0) draft.entities.push({ company: national, evidence, brand, inCity: false });
      pushTo(byBrand, brand, draft);
      byCoreName.set(coreName(provider), draft);
    }
    // The register lists a provider under its registered name, so the entry with that name
    // is the provider itself. A practice that already has a record takes a second only on
    // accountancy grounds, so that a namesake in another profession does not displace it.
    if (draft.entities.length === 0 || bodies.length > 0 || nameSaysAccountancy(provider) !== null) attachOwnEntry(draft, provider, bodies);
    draft.providers.push(link);
    for (const n of numbers) draft.verified.add(n);
  }
  return unplaced.sort((a, b) => b.companiesInCity - a.companiesInCity || a.provider.localeCompare(b.provider));
}

/** Groups every company by the door it is registered at. */
function indexSites(companies: readonly Company[]): { sites: Map<string, Site>; siteKeyOf: (c: Company) => string | null } {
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

/**
 * Decides who each site belongs to. The practice with the strongest claim leads it and,
 * if the site can be attributed at all, takes the other companies there as its book.
 */
function claimSites(args: {
  drafts: Map<string, Draft>;
  sites: Map<string, Site>;
  siteKeyOf: (c: Company) => string | null;
  accountancyNumbers: Set<string>;
  /** Companies whose address is "care of" anyone at all. */
  careOfSomeone: Set<string>;
  byNumber: Map<string, Company>;
  input: DiscoveryInput;
}): Map<string, PracticeSite[]> {
  const { drafts, sites, siteKeyOf, accountancyNumbers, careOfSomeone, byNumber, input } = args;
  const strength = (e: PracticeEntity) => entityStrength(e, input.asOf);

  /** Company number → the practice it names, or whose provider verified its owner. */
  const tiedTo = new Map<string, string>();
  const hasAnyProvider = new Set<string>();
  for (const owner of input.owners) if (owner.verification && isCurrent(owner)) hasAnyProvider.add(owner.companyNumber);
  const clientsAt = (site: Site) => site.companies.filter((c) => !accountancyNumbers.has(c.number));
  const verifiedAt = (site: Site) => clientsAt(site).filter((c) => hasAnyProvider.has(c.number)).length;

  const presence = new Map<string, Map<string, Presence>>();
  const presenceAt = (siteKey: string, practice: string): Presence => {
    const atSite = presence.get(siteKey) ?? new Map<string, Presence>();
    presence.set(siteKey, atSite);
    let p = atSite.get(practice);
    if (!p) atSite.set(practice, (p = { entities: [], named: [], verified: [] }));
    return p;
  };
  for (const d of drafts.values()) {
    for (const e of d.entities) {
      const siteKey = e.inCity ? siteKeyOf(e.company) : null;
      if (siteKey) presenceAt(siteKey, d.key).entities.push(e);
    }
    for (const m of d.mentions) {
      tiedTo.set(m.company.number, d.key);
      if (m.siteKey) presenceAt(m.siteKey, d.key).named.push(m.company);
    }
    // Verified companies mostly sit at their own addresses. An address is the practice's
    // hub only if it is established there, or it verified most of the owners verified there.
    const verifiedBySite = new Map<string, Company[]>();
    for (const number of d.verified) {
      const company = byNumber.get(number);
      if (!company || accountancyNumbers.has(number)) continue;
      if (!tiedTo.has(number)) tiedTo.set(number, d.key);
      const siteKey = siteKeyOf(company);
      if (siteKey) pushTo(verifiedBySite, siteKey, company);
    }
    for (const [siteKey, here] of verifiedBySite) {
      const site = sites.get(siteKey);
      if (!site) continue;
      const established = presence.get(siteKey)?.has(d.key) ?? false;
      const dominant = here.length >= input.hub.min && here.length / verifiedAt(site) >= input.hub.share;
      if (established || dominant) presenceAt(siteKey, d.key).verified.push(...here);
    }
  }

  const practiceSites = new Map<string, PracticeSite[]>();
  for (const [siteKey, atSite] of presence) {
    const site = sites.get(siteKey);
    if (!site) continue;
    // A company that names a practice, or whose owner it verified, outweighs any register entry: ten points each.
    const tied = (p: Presence) => new Set([...p.named, ...p.verified].map((c) => c.number)).size;
    const claim = (p: Presence) => tied(p) * 10 + Math.max(0, ...p.entities.map(strength));
    const ranked = [...atSite.entries()].sort((a, b) => claim(b[1]) - claim(a[1]) || a[0].localeCompare(b[0]));
    const first = ranked[0];
    if (!first) continue;
    const [leadKey, lead] = first;
    const leadName = lead.entities[0]?.company.name ?? drafts.get(leadKey)?.brand ?? leadKey;
    const credible =
      tied(lead) >= input.namedMin ||
      lead.entities.some(
        (e) =>
          (e.evidence.kind === 'sic' && e.evidence.primary) ||
          (e.evidence.kind === 'own-name' && e.evidence.bodies.length > 0) ||
          nameSaysAccountancy(e.company.name) !== null,
      );
    // A company tied to another practice is that practice's, wherever it is registered, and
    // one that is "care of" somebody else is hosted by them, not by the accountant next door.
    const others = clientsAt(site).filter((c) => {
      const owner = tiedTo.get(c.number);
      return owner ? owner === leadKey && !lead.named.includes(c) : !careOfSomeone.has(c.number);
    });
    const assessment = input.assess(site, [...others, ...lead.named], lead.named, {
      credible,
      established: lead.entities.length > 0 || lead.named.length > 0,
      isProvider: (drafts.get(leadKey)?.providers.length ?? 0) > 0,
      verifiedByLead: lead.verified.length,
      verifiedByAnyone: verifiedAt(site),
      siteCompanies: clientsAt(site).length,
      careOfOthers: clientsAt(site).filter((c) => careOfSomeone.has(c.number) && !lead.named.includes(c)).length,
      ownAccounts: [...lead.entities].sort((a, b) => strength(b) - strength(a))[0]?.company.accounts.category ?? null,
    });
    const attributable = assessment.level !== 'low';

    for (const [key, here] of ranked) {
      const isLead = key === leadKey;
      // On an attributable site, other accountancy entries are most likely the lead's
      // sister companies; they only stand alone if companies are tied to them explicitly.
      if (!isLead && attributable && tied(here) < input.namedMin) continue;
      pushTo(practiceSites, key, {
        site,
        named: here.named,
        verified: here.verified,
        colocated: isLead && attributable ? others : [],
        alsoHere: ranked.filter(([k]) => k !== key).flatMap(([, other]) => other.entities),
        assessment: isLead
          ? assessment
          : { level: 'low', reasons: [`${leadName} has the stronger claim to this address, so only companies that name this practice are counted here`] },
      });
    }
  }
  return practiceSites;
}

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
 */
export function entityStrength(e: PracticeEntity, asOf: string): number {
  const { company, evidence } = e;
  let score = evidence.kind === 'sic' ? (evidence.primary ? 3 : 1) : 2;
  if (nameSaysAccountancy(company.name)) score += 2;
  if (FULL_ACCOUNTS.has(company.accounts.category)) score += 3;
  else if (company.accounts.category === 'MICRO ENTITY') score += 2;
  return score + Math.min(4, (yearsBetween(company.incorporatedOn, asOf) ?? 0) / 5);
}

const LEGAL_SUFFIX = new Set(['LTD', 'LIMITED', 'LLP', 'PLC']);

/**
 * Every active company by its registered name in one spelling (see `registeredName`).
 * A name that two entries hold is left out: it cannot say which of them is meant.
 */
export function indexRegisteredNames(companies: Iterable<Company>): Map<string, Company> {
  const seen = new Map<string, Company | null>();
  for (const company of companies) {
    if (!isActive(company)) continue;
    const key = registeredName(company.name);
    if (!key) continue;
    const held = seen.get(key);
    if (held === undefined) seen.set(key, company);
    else if (held && held.number !== company.number) seen.set(key, null);
  }
  const index = new Map<string, Company>();
  for (const [key, company] of seen) if (company) index.set(key, company);
  return index;
}

/**
 * Matches "c/o" text to an accountancy entry anywhere on the register, by the entry's
 * full name: "WILLIAMSON CROFT LIVERPOOL LIMITED 1 OLD HALL STREET" starts with the
 * registered name "WILLIAMSON CROFT (LIVERPOOL) LIMITED". At least two words must match.
 */
function matchNational(mentions: Mention[], national: ReadonlyMap<string, Company>): Company | null {
  const tally = new Map<string, { company: Company; count: number }>();
  for (const m of mentions) {
    const words = tokens(m.party).filter((w) => !LEGAL_SUFFIX.has(w));
    for (let length = Math.min(words.length, 7); length >= 2; length--) {
      const company = national.get(words.slice(0, length).join(' '));
      if (company && isActive(company)) {
        const entry = tally.get(company.number) ?? { company, count: 0 };
        entry.count++;
        tally.set(company.number, entry);
        break;
      }
    }
  }
  const best = [...tally.values()].sort((a, b) => b.count - a.count || a.company.number.localeCompare(b.company.number))[0];
  return best ? best.company : null;
}

/**
 * Builds the lookup that matches "c/o" text and provider names to the register:
 * registered name, without its legal suffix, → entry.
 *
 * A name also answers to its form without brackets ("WILLIAMSON CROFT (LIVERPOOL)" →
 * "WILLIAMSON CROFT"), but only when that short form belongs to one company. A group
 * with "BK PLUS LIMITED" and "BK PLUS (BIRMINGHAM) LIMITED" must never have one
 * mistaken for the other.
 */
export function indexNationalAccountancy(companies: Iterable<Company>): Map<string, Company> {
  const exact = new Map<string, Company>();
  const short = new Map<string, Company[]>();
  for (const company of companies) {
    const full = normalise(company.name)
      .split(' ')
      .filter((w) => !LEGAL_SUFFIX.has(w))
      .join(' ');
    const existing = exact.get(full);
    // Two entries can share a name ("X LTD", "X LLP"); keep the older so the result is stable.
    if (!existing || (company.incorporatedOn ?? '9') < (existing.incorporatedOn ?? '9')) exact.set(full, company);
    const withoutBrackets = coreName(company.name);
    if (withoutBrackets !== full) pushTo(short, withoutBrackets, company);
  }
  const index = new Map(exact);
  for (const [key, candidates] of short) {
    const only = candidates[0];
    if (candidates.length === 1 && only && !index.has(key)) index.set(key, only);
  }
  return index;
}

function countTexts(texts: string[]): { text: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of texts) counts.set(t, (counts.get(t) ?? 0) + 1);
  return [...counts.entries()].map(([text, count]) => ({ text, count })).sort((a, b) => b.count - a.count || a.text.localeCompare(b.text));
}

const commonest = (texts: string[]): string => countTexts(texts)[0]?.text ?? '';

function pushTo<K, V>(map: Map<K, V[]>, key: K, value: V): void {
  const list = map.get(key);
  if (list) list.push(value);
  else map.set(key, [value]);
}

function addTo<K, V>(map: Map<K, Set<V>>, key: K, value: V): void {
  const set = map.get(key);
  if (set) set.add(value);
  else map.set(key, new Set([value]));
}
