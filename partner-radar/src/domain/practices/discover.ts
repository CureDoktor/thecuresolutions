import { accountancyEvidence, brandOf, coreName, nameSaysAccountancy, registeredName } from '../accountancy';
import { careOfParty } from '../address';
import { isActive } from '../company';
import { districtOf } from '../postcode';
import { claimSites } from './claims';
import { addTo, commonest, countTexts, pushTo } from './collections';
import { entityStrength, matchNational } from './names';
import { linkProviders } from './providers';
import { indexSites } from './sites';
import type { Draft, DiscoveryInput, Mention, Practice, PracticeDiscovery, PracticeEntity, PracticeSite, UnconfirmedHub } from './types';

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
