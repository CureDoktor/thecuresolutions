import { accountancyEvidence, brandOf, coreName, nameSaysAccountancy } from '../accountancy';
import { careOfParty } from '../address';
import { isActive, type Company } from '../company';
import { districtOf } from '../postcode';
import { claimSites } from './claims';
import { addTo, commonest, countTexts } from './collections';
import { Drafts, type Draft } from './drafts';
import { entityStrength } from './strength';
import { linkProviders } from './providers';
import { isSameBody, type NameMatch } from './register';
import { indexSites } from './sites';
import type { DiscoveryInput, Mention, Practice, PracticeDiscovery, PracticeEntity, PracticeSite, UnconfirmedHub } from './types';

/**
 * Finds the accountancy practices in a city and the companies tied to each.
 *
 * Three kinds of evidence make a practice, read in this order:
 *
 * 1. register entries that declare accountancy;
 * 2. identity-verification providers supervised by an accountancy body, named on the
 *    PSC register against the owners they verified;
 * 3. companies that write a practice's name into their own registered address
 *    ("c/o Stuart McBain Ltd Accountants").
 *
 * The last two find partnerships that have no company record at all, and practices whose
 * own record declares no accountancy code (no limited liability partnership files one);
 * those are tied to their record by its exact registered name.
 */
export function discoverPractices(input: DiscoveryInput): PracticeDiscovery {
  const { cityName, asOf, companies } = input;
  const { sites, siteKeyOf } = indexSites(companies);
  const byNumber = new Map(companies.map((c) => [c.number, c]));
  const drafts = new Drafts();

  // 1. Entries that declare accountancy. Each starts, or joins, the practice with its brand.
  const entities: PracticeEntity[] = [];
  for (const company of companies) {
    const evidence = accountancyEvidence(company);
    if (!evidence) continue;
    drafts.isPractice(company);
    if (!isActive(company)) continue;
    const entity: PracticeEntity = { company, evidence, brand: brandOf(company.name, { cityName }), inCity: true };
    entities.push(entity);
    drafts.attach(drafts.findOrCreate(entity.brand, districtOf(company.address.postcode)), entity);
  }
  for (const d of drafts.all()) for (const e of d.entities) drafts.knownAs(coreName(e.company.name), d);

  // 2. Providers.
  const unplacedProviders = linkProviders({ input, drafts, byNumber, siteKeyOf });

  // 3. "c/o" mentions.
  const { careOfSomeone, unconfirmedHubs } = readCareOf({ input, drafts, siteKeyOf });

  const practiceSites = claimSites({ drafts: drafts.all(), sites, siteKeyOf, isClient: drafts.isClient, careOfSomeone, byNumber, input });

  const strength = (e: PracticeEntity) => entityStrength(e, asOf, input.leadEntry);
  const practices: Practice[] = [];
  for (const d of drafts.all()) {
    // A register entry that is a practice is nobody's client, whichever link would have tied it.
    const mentions = d.mentions.filter((m) => drafts.isClient(m.company));
    const verified = [...d.verified]
      .sort()
      .flatMap((n) => byNumber.get(n) ?? [])
      .filter(drafts.isClient);
    const ownSites = practiceSites.get(d.key) ?? [];
    if (ownSites.length === 0 && mentions.length === 0 && verified.length === 0) continue;
    // The entry the register names as the provider is the practice itself, whatever else shares its brand.
    const providerNames = new Set(d.providers.map((p) => coreName(p.provider)));
    // Between two such entries, the one registered in the city is the one to show for this city.
    const rank = (e: PracticeEntity) =>
      strength(e) + (providerNames.has(coreName(e.company.name)) ? input.leadEntry.namedAsProvider : 0) + (e.inCity ? input.leadEntry.inCity : 0);
    practices.push({
      key: d.key,
      brand: d.brand,
      entities: [...d.entities].sort((a, b) => rank(b) - rank(a) || a.company.number.localeCompare(b.company.number)),
      careOfNames: countTexts(mentions.map((m) => m.party)),
      providers: [...d.providers].sort((a, b) => b.companiesInCity - a.companiesInCity || a.provider.localeCompare(b.provider)),
      confirmation: d.confirmation,
      namesake: d.entities.length === 0 ? d.namesake : null,
      sites: ownSites.sort((a, b) => bookSize(b) - bookSize(a) || a.site.key.localeCompare(b.site.key)),
      named: mentions.map((m) => m.company),
      verified,
    });
  }
  practices.sort((a, b) => a.key.localeCompare(b.key));

  return { practices, entities, unconfirmedHubs, unplacedProviders };
}

const bookSize = (s: PracticeSite) => s.named.length + s.verified.length + s.colocated.length;

/**
 * Reads every "c/o" line in the city. A mention joins a practice only when the register,
 * the wording or a recorded human check says the named party is an accountant; a party
 * many companies use that nothing shows to be one is reported, not ranked.
 */
function readCareOf(args: { input: DiscoveryInput; drafts: Drafts; siteKeyOf: (c: Company) => string | null }): {
  careOfSomeone: Set<string>;
  unconfirmedHubs: UnconfirmedHub[];
} {
  const { input, drafts, siteKeyOf } = args;
  const { cityName, register } = input;
  const inCity = new Set(input.companies.map((c) => c.number));

  const draftsAtSite = new Map<string, Set<Draft>>();
  for (const d of drafts.all()) {
    for (const e of d.entities) {
      const siteKey = siteKeyOf(e.company);
      if (siteKey) addTo(draftsAtSite, siteKey, d);
    }
  }

  // Mentions of a practice already known go straight to it; the rest wait, grouped the way practices are keyed.
  const careOfSomeone = new Set<string>();
  const loose = new Map<string, { brand: string; district: string; mentions: Mention[] }>();
  for (const company of input.companies) {
    if (!drafts.isClient(company)) continue;
    const party = careOfParty(company.address);
    if (!party) continue;
    const brand = brandOf(party, { cityName, party: true });
    if (!brand) continue;
    careOfSomeone.add(company.number);
    const mention: Mention = { company, party, brand, siteKey: siteKeyOf(company) };
    const district = districtOf(company.address.postcode);
    const known = drafts.at(brand, district);
    if (known) {
      known.mentions.push(mention);
      if (mention.siteKey) addTo(draftsAtSite, mention.siteKey, known);
      continue;
    }
    const group = loose.get(Drafts.keyOf(brand, district)) ?? { brand, district, mentions: [] };
    group.mentions.push(mention);
    loose.set(Drafts.keyOf(brand, district), group);
  }

  const confirmed = new Map((input.confirmations ?? []).map((c) => [brandOf(c.careOf, { cityName, party: true }), c]));
  const unconfirmedHubs: UnconfirmedHub[] = [];
  for (const { brand, district, mentions } of loose.values()) {
    // "DSG CASTLE CHAMBERS" at a site where DSG is already established is DSG.
    const siteKey = commonest(mentions.map((m) => m.siteKey ?? ''));
    const neighbour = [...(draftsAtSite.get(siteKey) ?? [])].find((d) => brand.startsWith(`${d.brand} `));
    if (neighbour) {
      neighbour.mentions.push(...mentions);
      continue;
    }

    // A practice already known by the name most of them write: a provider's, or a register entry's.
    const known = mostOften(mentions.flatMap((m) => drafts.knownBy(m.party) ?? []));
    if (known) {
      known.mentions.push(...mentions);
      continue;
    }

    // What the register makes of the name most of them write.
    const match = mostWritten(mentions, (text) => register.writtenAs(text));
    const own = isSameBody(match) ? match : null;
    const holder = own && drafts.holderOf(own.entry);
    if (holder) {
      holder.mentions.push(...mentions);
      continue;
    }

    // An accountancy entry of that name is reason to read the name as an accountant's, wherever that entry is registered.
    const evidence = match && isActive(match.entry) ? accountancyEvidence(match.entry) : null;
    const confirmation = confirmed.get(brand) ?? null;
    if (evidence || confirmation || mentions.some((m) => nameSaysAccountancy(m.party))) {
      const draft = drafts.findOrCreate(brand, district);
      draft.mentions.push(...mentions);
      draft.confirmation = evidence ? null : confirmation;
      // Text that states a legal form names that body, whatever code it declares. Anything looser is only a company of the same name.
      if (own) {
        drafts.attach(draft, {
          company: own.entry,
          evidence: evidence ?? { kind: 'own-name', bodies: [] },
          brand: draft.brand,
          inCity: inCity.has(own.entry.number),
        });
      } else if (match) draft.namesake ??= match.entry;
    } else if (mentions.length >= input.rules.namedMin) {
      const first = mentions[0] as Mention;
      unconfirmedHubs.push({ party: commonest(mentions.map((m) => m.party)), companies: mentions.length, postcode: first.company.address.postcode });
    }
  }
  unconfirmedHubs.sort((a, b) => b.companies - a.companies || a.party.localeCompare(b.party));
  return { careOfSomeone, unconfirmedHubs };
}

/** The one that comes up most often; the first to appear wins a tie. */
function mostOften<T>(items: readonly T[]): T | undefined {
  const counts = new Map<T, number>();
  for (const item of items) counts.set(item, (counts.get(item) ?? 0) + 1);
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** The entry the largest number of mentions name. */
function mostWritten(mentions: readonly Mention[], resolve: (text: string) => NameMatch | null): NameMatch | null {
  const tally = new Map<string, { match: NameMatch; count: number }>();
  for (const mention of mentions) {
    const match = resolve(mention.party);
    if (!match) continue;
    const entry = tally.get(match.entry.number) ?? { match, count: 0 };
    entry.count++;
    tally.set(match.entry.number, entry);
  }
  const best = [...tally.values()].sort((a, b) => b.count - a.count || a.match.entry.number.localeCompare(b.match.entry.number))[0];
  return best ? best.match : null;
}
