import { accountancyEvidence, brandOf, coreName, legalForm, nameSaysAccountancy, registeredName } from '../accountancy';
import { isActive, type Company } from '../company';
import { accountancyBodies, isCurrent } from '../ownership';
import { districtOf } from '../postcode';
import { normalise } from '../text';
import { addTo, countTexts, pushTo } from './collections';
import type { Draft, DiscoveryInput, ProviderLink, UnplacedProvider } from './types';

/**
 * Ties identity-verification providers to practices. A provider joins an existing
 * practice by registered name or brand. A provider with no company record in the city
 * becomes a practice of its own only when it is an accountancy firm and is plainly
 * local: most of the companies it verified are in the city, or several of them share
 * one city address (a regional firm's local office). Everything else is reported, not ranked.
 */
export function linkProviders(args: {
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
