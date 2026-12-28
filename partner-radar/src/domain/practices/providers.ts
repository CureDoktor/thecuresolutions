import { accountancyEvidence, brandOf, coreName, legalForm, nameSaysAccountancy, registeredName } from '../accountancy';
import type { Company } from '../company';
import { accountancyBodies, isCurrent, type Owner } from '../ownership';
import { districtOf } from '../postcode';
import { normalise } from '../text';
import { addTo, countTexts } from './collections';
import type { Draft, Drafts } from './drafts';
import { isSameBody, type NameMatch } from './register';
import type { DiscoveryInput, ProviderLink, UnplacedProvider } from './types';

/**
 * Ties identity-verification providers to practices.
 *
 * The register names a provider one of two ways, and they are read differently:
 *
 * - as a registered body ("Harbour Tax Ltd"). It is the entry of exactly that name, or
 *   the one that held that name before it was renamed. It joins the practice that holds
 *   that entry; failing that, the practice of its brand where it is registered, as any
 *   accountancy entry in the city does; failing that, a practice of its brand that the
 *   register ties it to (the same door, a shared owner, one owning the other). A shared
 *   word alone never makes two bodies one firm, and an entry of a different name is
 *   never shown as it.
 * - by a trading name ("Harbour & Co"). It joins the practice known by that name, or the
 *   one practice with its brand if the provider is local. A company of that name
 *   registered somewhere else is only a namesake, unless the provider verified that
 *   company's own owners: firms do that for themselves, not for a stranger.
 *
 * A provider that joins no practice becomes one only when it is an accountancy firm and
 * is plainly local: most of the companies it verified are in the city, or several share
 * one city address (a regional firm's local office). Everything else is reported, not ranked.
 */
export function linkProviders(args: {
  input: DiscoveryInput;
  drafts: Drafts;
  byNumber: ReadonlyMap<string, Company>;
  siteKeyOf: (c: Company) => string | null;
}): UnplacedProvider[] {
  const { input, drafts, byNumber, siteKeyOf } = args;
  const { cityName, register, rules } = input;
  const sameFirm = registerTies(input.owners, siteKeyOf);

  // Per provider, the city companies with an owner it verified; per company, the providers that verified its owners.
  const clients = new Map<string, Set<string>>();
  const verifiersOf = new Map<string, Set<string>>();
  for (const owner of input.owners) {
    if (!owner.verification || !isCurrent(owner)) continue;
    addTo(verifiersOf, owner.companyNumber, owner.verification.provider);
    if (byNumber.has(owner.companyNumber)) addTo(clients, owner.verification.provider, owner.companyNumber);
  }

  const unplaced: UnplacedProvider[] = [];
  for (const [provider, numbers] of [...clients].sort((a, b) => a[0].localeCompare(b[0]))) {
    const verifier = input.verifiers.get(provider);
    const companiesNationally = Math.max(verifier?.companiesNationally ?? 0, numbers.size);
    const supervisoryBodies = verifier?.supervisoryBodies ?? [];
    const bodies = accountancyBodies(supervisoryBodies);
    const link: ProviderLink = { provider, bodies, supervisoryBodies, companiesNationally, companiesInCity: numbers.size };
    const brand = brandOf(provider, { cityName });
    const inCity = [...numbers].flatMap((n) => byNumber.get(n) ?? []);

    // Local means most of what it verified is in the city, or several of them share one city address.
    const busiestDoor = countTexts(inCity.flatMap((company) => siteKeyOf(company) ?? []))[0]?.count ?? 0;
    const local = numbers.size / companiesNationally >= rules.localProviderShare || busiestDoor >= rules.verifiedMin;

    const isBody = legalForm(provider) !== null;
    const match = register.named(provider);
    const own = isSameBody(match) ? match : null;
    const saysAccountancy = bodies.length > 0 || nameSaysAccountancy(provider) !== null;

    let draft = isBody ? practiceOfBody(own, brand) : practiceOfTradingName(provider, brand, local);
    if (!draft) {
      const isAccountancy = saysAccountancy || (match !== null && accountancyEvidence(match.entry) !== null);
      if (!local || !isAccountancy) {
        if (numbers.size >= rules.verifiedMin) {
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
      const home = own ? districtOf(own.entry.address.postcode) : (countTexts(inCity.map((c) => districtOf(c.address.postcode)))[0]?.text ?? '');
      draft = isBody ? drafts.createApart(brand, home, provider) : drafts.findOrCreate(brand, home);
      drafts.knownAs(coreName(provider), draft);
      if (match && !own && draft.entities.length === 0) {
        if (verifiersOf.get(match.entry.number)?.has(provider)) attach(draft, match, bodies);
        else draft.namesake ??= match.entry;
      }
    }
    // The register lists a provider under its registered name, so the entry with that name
    // is the provider itself. A practice that already has a record takes a second only on
    // accountancy grounds, so that a namesake in another profession does not displace it.
    if (own && (draft.entities.length === 0 || saysAccountancy)) attach(draft, own, bodies);
    draft.providers.push(link);
    for (const n of numbers) draft.verified.add(n);
  }
  return unplaced.sort((a, b) => b.companiesInCity - a.companiesInCity || a.provider.localeCompare(b.provider));

  /** The practice a registered body belongs to, by the three rules above. Undefined when its entry was not read or nothing ties it to one. */
  function practiceOfBody(own: NameMatch | null, brand: string): Draft | undefined {
    if (!own) return undefined;
    const holder = drafts.holderOf(own.entry);
    if (holder) return holder;
    const neighbour = byNumber.has(own.entry.number) ? drafts.at(brand, districtOf(own.entry.address.postcode)) : undefined;
    if (neighbour) return neighbour;
    const kin = drafts.withBrand(brand).filter((d) => d.entities.some((e) => sameFirm(own.entry, e.company)));
    return kin.length === 1 ? kin[0] : undefined;
  }

  /**
   * The practice a trading name belongs to. A namesake that works mostly elsewhere is somebody
   * else's firm, and a one-word brand can belong to two firms in different districts, so a
   * brand alone joins only a local provider to the only practice that has it.
   */
  function practiceOfTradingName(provider: string, brand: string, local: boolean): Draft | undefined {
    const known = drafts.withCoreName(coreName(provider));
    if (known) return known;
    const sameBrand = drafts.withBrand(brand);
    return local && sameBrand.length === 1 ? sameBrand[0] : undefined;
  }

  function attach(draft: Draft, match: NameMatch, bodies: string[]): void {
    const evidence = accountancyEvidence(match.entry) ?? { kind: 'own-name' as const, bodies };
    drafts.attach(draft, { company: match.entry, evidence, brand: draft.brand, inCity: byNumber.has(match.entry.number) });
  }
}

/**
 * Whether the register ties two entries together as one firm: the same door, a current
 * owner in common, or one owning the other.
 */
function registerTies(owners: readonly Owner[], siteKeyOf: (c: Company) => string | null): (a: Company, b: Company) => boolean {
  // Current owners of each company: a person's name as written, a corporate owner's in its registered spelling.
  const ownersOf = new Map<string, Set<string>>();
  for (const owner of owners) if (isCurrent(owner)) addTo(ownersOf, owner.companyNumber, registeredName(owner.name) ?? normalise(owner.name));
  const none = new Set<string>();
  return (a, b) => {
    const door = siteKeyOf(a);
    if (door !== null && door === siteKeyOf(b)) return true;
    const ownersA = ownersOf.get(a.number) ?? none;
    const ownersB = ownersOf.get(b.number) ?? none;
    if ([...ownersA].some((name) => ownersB.has(name))) return true;
    return ownersA.has(registeredName(b.name) ?? '') || ownersB.has(registeredName(a.name) ?? '');
  };
}
