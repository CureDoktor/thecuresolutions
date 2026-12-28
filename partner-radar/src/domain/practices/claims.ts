import { nameSaysAccountancy } from '../accountancy';
import type { Company } from '../company';
import { isCurrent } from '../ownership';
import { pushTo } from './collections';
import type { Draft } from './drafts';
import { entityStrength } from './strength';
import type { DiscoveryInput, PracticeEntity, PracticeSite, Site } from './types';

/** What a practice has at one site: its register entries there, and the companies tied to it. */
interface Presence {
  entities: PracticeEntity[];
  named: Company[];
  verified: Company[];
}

/**
 * Decides who each site belongs to. The practice with the strongest claim leads it and,
 * if the site can be attributed at all, takes the other companies there as its book.
 */
export function claimSites(args: {
  drafts: readonly Draft[];
  sites: ReadonlyMap<string, Site>;
  siteKeyOf: (c: Company) => string | null;
  /** False for a register entry that is itself a practice: it is in nobody's book. */
  isClient: (c: Company) => boolean;
  /** Companies whose address is "care of" anyone at all. */
  careOfSomeone: Set<string>;
  byNumber: ReadonlyMap<string, Company>;
  input: DiscoveryInput;
}): Map<string, PracticeSite[]> {
  const { drafts, sites, siteKeyOf, isClient, careOfSomeone, byNumber, input } = args;
  const draftByKey = new Map(drafts.map((d) => [d.key, d]));
  const { rules } = input;
  const strength = (e: PracticeEntity) => entityStrength(e, input.asOf, input.leadEntry);

  /** Company number → the practice it names, or whose provider verified its owner. */
  const tiedTo = new Map<string, string>();
  const hasAnyProvider = new Set<string>();
  for (const owner of input.owners) if (owner.verification && isCurrent(owner)) hasAnyProvider.add(owner.companyNumber);
  const clientsAt = (site: Site) => site.companies.filter(isClient);
  const verifiedAt = (site: Site) => clientsAt(site).filter((c) => hasAnyProvider.has(c.number)).length;

  const presence = new Map<string, Map<string, Presence>>();
  const presenceAt = (siteKey: string, practice: string): Presence => {
    const atSite = presence.get(siteKey) ?? new Map<string, Presence>();
    presence.set(siteKey, atSite);
    let p = atSite.get(practice);
    if (!p) atSite.set(practice, (p = { entities: [], named: [], verified: [] }));
    return p;
  };
  for (const d of drafts) {
    for (const e of d.entities) {
      const siteKey = e.inCity ? siteKeyOf(e.company) : null;
      if (siteKey) presenceAt(siteKey, d.key).entities.push(e);
    }
    for (const m of d.mentions) {
      if (!isClient(m.company)) continue;
      tiedTo.set(m.company.number, d.key);
      if (m.siteKey) presenceAt(m.siteKey, d.key).named.push(m.company);
    }
    // Verified companies mostly sit at their own addresses. An address is the practice's
    // hub only if it is established there, or it verified most of the owners verified there.
    const verifiedBySite = new Map<string, Company[]>();
    for (const number of d.verified) {
      const company = byNumber.get(number);
      if (!company || !isClient(company)) continue;
      if (!tiedTo.has(number)) tiedTo.set(number, d.key);
      const siteKey = siteKeyOf(company);
      if (siteKey) pushTo(verifiedBySite, siteKey, company);
    }
    for (const [siteKey, here] of verifiedBySite) {
      const site = sites.get(siteKey);
      if (!site) continue;
      const established = presence.get(siteKey)?.has(d.key) ?? false;
      const dominant = here.length >= rules.verifiedMin && here.length / verifiedAt(site) >= rules.verifiedShare;
      if (established || dominant) presenceAt(siteKey, d.key).verified.push(...here);
    }
  }

  const practiceSites = new Map<string, PracticeSite[]>();
  for (const [siteKey, atSite] of presence) {
    const site = sites.get(siteKey);
    if (!site) continue;
    // A company that names a practice, or whose owner it verified, outweighs any register entry.
    const tied = (p: Presence) => new Set([...p.named, ...p.verified].map((c) => c.number)).size;
    const claim = (p: Presence) => tied(p) * rules.claimPerTiedCompany + Math.max(0, ...p.entities.map(strength));
    const ranked = [...atSite.entries()].sort((a, b) => claim(b[1]) - claim(a[1]) || a[0].localeCompare(b[0]));
    const first = ranked[0];
    if (!first) continue;
    const [leadKey, lead] = first;
    const leadName = lead.entities[0]?.company.name ?? draftByKey.get(leadKey)?.brand ?? leadKey;
    const credible =
      tied(lead) >= rules.namedMin ||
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
      isProvider: (draftByKey.get(leadKey)?.providers.length ?? 0) > 0,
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
      if (!isLead && attributable && tied(here) < rules.namedMin) continue;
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
