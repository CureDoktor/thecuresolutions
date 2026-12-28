import { PRODUCTS } from '@/config/capzy';
import { ACCOUNTANCY_SIC, heldUntil, legalForm, nameSaysAccountancy } from '@/domain/accountancy';
import { composeBrief } from '@/domain/brief';
import { reviewFor } from '@/domain/city';
import { COMPANIES_HOUSE, companiesHouseUrl, isActive, type Company } from '@/domain/company';
import type { Owner } from '@/domain/ownership';
import { indexOwners, peopleOf } from '@/domain/people';
import { districtOf } from '@/domain/postcode';
import type { PracticeEntity } from '@/domain/practices';
import {
  CARE_OF_NAMES_SHOWN,
  FORMER_NAME_CLAUSE,
  SCHEMA_VERSION,
  type PracticeDetail,
  type PracticeSummary,
  type RegisterEntry,
  type RunSummary,
} from '@/domain/published';
import { addressOf, type Candidate, type RadarResult } from '@/domain/radar';
import { SECTOR_LABELS } from '@/domain/sectors';
import { longDate, slugify, tradingName } from '@/domain/text';

export interface BuildContext {
  owners: readonly Owner[];
  sicLabels: Readonly<Record<string, string>>;
  sources: RunSummary['sources'];
  generatedAt: string;
}

export interface BuiltRun {
  summary: Omit<RunSummary, 'audit'>;
  details: PracticeDetail[];
}

/** Turns the model's result into the published shapes: the facts, laid out for people. */
export function buildRun(result: RadarResult, context: BuildContext): BuiltRun {
  const ownersByCompany = indexOwners(context.owners);
  const { model } = result;
  const kept = result.ranked.slice(0, model.shortlist + model.bench);
  const slugs = uniqueSlugs(kept.map((c) => tradingName(c.name)));

  const details = kept.map((candidate, i) => buildPractice(candidate, slugs[i] as string, result, context, ownersByCompany));
  const review = reviewFor(result.city.definition, context.sources.companies.snapshotDate);

  return {
    details,
    summary: {
      schemaVersion: SCHEMA_VERSION,
      generatedAt: context.generatedAt,
      city: {
        slug: result.city.definition.slug,
        name: result.city.definition.name,
        postTown: result.city.definition.postTown,
        districts: result.city.districts,
        neighbours: result.city.neighbours,
        review: review ? { checkedOn: review.checkedOn, places: review.places } : null,
      },
      liveCheck: null,
      sources: context.sources,
      model: {
        shortlist: model.shortlist,
        weights: model.weights,
        fullMarksAt: result.fullMarksAt,
        fullMarksRank: model.fullMarksRank,
        newBusinessMonths: model.newBusinessMonths,
        addressWeights: model.attribution.factor,
        stability: { runs: model.stability.runs, wobble: model.stability.wobble, closeCallBelow: model.stability.closeCallBelow },
      },
      funnel: result.funnel,
      practices: details.map(summarise),
      setAside: result.setAside,
      unconfirmedHubs: result.unconfirmedHubs.slice(0, 25),
      unplacedProviders: result.unplacedProviders.slice(0, 40),
    },
  };
}

function buildPractice(
  candidate: Candidate,
  slug: string,
  result: RadarResult,
  context: BuildContext,
  ownersByCompany: ReadonlyMap<string, readonly Owner[]>,
): PracticeDetail {
  const { practice, footprint: f, standing, score } = candidate;
  const cityName = result.city.definition.name;
  const lead = practice.entities[0];
  const mainSite = practice.sites[0];
  const address = addressOf(practice);
  const people = peopleOf(practice, ownersByCompany);
  const { model } = result;
  const shortlisted = candidate.rank <= model.shortlist;
  const trading = tradingName(candidate.name);
  const product = f.products[0];

  const sameAddress = (mainSite?.alsoHere ?? []).filter((e) => !practice.entities.includes(e));
  const relatedEntries = [
    ...practice.entities
      .slice(1)
      .map((e) => ({ number: e.company.number, name: e.company.name, relation: 'same-name' as const, url: companiesHouseUrl(e.company.number) })),
    ...sameAddress.map((e) => ({
      number: e.company.number,
      name: e.company.name,
      relation: 'same-address' as const,
      url: companiesHouseUrl(e.company.number),
    })),
  ];

  const namesake = practice.namesake;
  const checks = [
    ...(lead ? [{ label: 'Companies House record', url: companiesHouseUrl(lead.company.number) }] : []),
    ...(namesake ? [{ label: `The company of the same name, ${namesake.name}`, url: companiesHouseUrl(namesake.number) }] : []),
    ...(lead ? [{ label: 'Its owners on the PSC register', url: `${companiesHouseUrl(lead.company.number)}/persons-with-significant-control` }] : []),
    ...(mainSite
      ? [
          {
            label: `Active companies registered at ${mainSite.site.postcode}`,
            url: `${COMPANIES_HOUSE}/advanced-search/get-results?registeredOfficeAddress=${encodeURIComponent(mainSite.site.postcode)}&status=active`,
          },
        ]
      : []),
    ...(standing.supervisedBy.includes('ICAEW') ? [{ label: 'ICAEW firm directory', url: 'https://find.icaew.com/' }] : []),
    ...(standing.supervisedBy.includes('ACCA')
      ? [{ label: 'ACCA firm directory', url: 'https://www.accaglobal.com/gb/en/member/find-an-accountant.html' }]
      : []),
    {
      label: 'Search the web for the practice',
      url: `https://www.google.com/search?q=${encodeURIComponent(`${trading}${nameSaysAccountancy(trading) ? '' : ' accountants'} ${cityName}`)}`,
    },
  ];

  const brief = composeBrief({
    cityName,
    tradingName: trading,
    footprint: f,
    people,
    supervisedBy: standing.supervisedBy,
    hasCompanyRecord: lead !== undefined,
    unreadForm: standing.unreadForm,
    namesake: namesake ? { name: namesake.name, where: [namesake.address.town, namesake.address.postcode].filter(Boolean).join(' ') } : null,
    renamedTo: lead && lead.company.name !== candidate.name ? lead.company.name : null,
    registeredOutside: lead && !lead.inCity ? lead.company.address.postcode : null,
    sharesAddressWith: sameAddress.map((e) => e.company.name),
    shortlist: model.shortlist,
    shortlisted,
    stability: candidate.stability,
    closeCall: shortlisted && candidate.stability < model.stability.closeCallBelow,
    newBusinessMonths: model.newBusinessMonths,
    checks,
  });

  return {
    slug,
    key: lead?.company.number ?? slug,
    rank: candidate.rank,
    shortlisted,
    name: candidate.name,
    tradingName: trading,
    hasCompanyRecord: lead !== undefined,
    supervisedBy: standing.supervisedBy,
    address,
    district: mainSite ? districtOf(mainSite.site.postcode) : null,
    score: round(score.total, 1),
    stability: round(candidate.stability, 3),
    book: {
      active: f.active,
      links: f.links,
      fit: f.fitBook.count,
      borrowing: f.borrowing.count,
      newBusinesses: f.newBusinesses.count,
      confidenceLevel: f.confidenceLevel,
      sectors: f.sectors.map((s) => ({ key: s.sector, label: SECTOR_LABELS[s.sector], count: s.count, borrowing: s.borrowing })),
    },
    leadProduct: product ? { key: product.product, label: PRODUCTS[product.product].label } : null,
    headline: brief.headline,
    evidence: evidenceFor(candidate, context.sicLabels),
    entity: lead ? registerEntry(lead, context.sicLabels) : null,
    namesake: namesake ? { number: namesake.number, name: namesake.name, registeredOffice: officeOf(namesake), url: companiesHouseUrl(namesake.number) } : null,
    relatedEntries,
    providers: practice.providers.map((p) => ({
      name: p.provider,
      supervisoryBodies: p.supervisoryBodies,
      companiesInCity: p.companiesInCity,
      companiesNationally: p.companiesNationally,
    })),
    live: null,
    careOfNames: practice.careOfNames.slice(0, CARE_OF_NAMES_SHOWN),
    people: people.map(({ firstName: _firstName, ...person }) => person),
    sites: practice.sites
      .filter((s) => s.verified.length + s.named.length + s.colocated.length > 0 || s === mainSite)
      .slice(0, 6)
      .map((s) => ({
        lines: s.site.lines,
        postcode: s.site.postcode,
        confidence: s.assessment.level,
        reasons: s.assessment.reasons,
        verified: s.verified.filter(isActive).length,
        named: s.named.filter(isActive).length,
        address: s.colocated.filter(isActive).length,
      })),
    scoreComponents: score.components.map((c) => ({ ...c, points: round(c.points, 1) })),
    bookDetail: {
      borrowingOutsideProperty: f.borrowingOutsideProperty,
      medianAgeYears: f.medianAgeYears === null ? null : round(f.medianAgeYears, 1),
      confidence: round(f.confidence, 3),
      products: f.products.map((p) => ({
        key: p.product,
        label: PRODUCTS[p.product].label,
        count: p.count,
        industries: p.industries.map((k) => SECTOR_LABELS[k]),
      })),
      companies: f.entries
        .filter((e) => isActive(e.company))
        .map((e) => ({
          number: e.company.number,
          name: e.company.name,
          sector: e.sector,
          link: e.link,
          charges: e.company.charges.outstanding,
          incorporatedOn: e.company.incorporatedOn,
        })),
    },
    brief,
  };
}

/** Why we call this an accountancy practice. Each line restates something on the register. */
function evidenceFor(candidate: Candidate, sicLabels: Readonly<Record<string, string>>): string[] {
  const { practice } = candidate;
  const lines: string[] = [];
  const lead = practice.entities[0];
  if (lead?.evidence.kind === 'sic') {
    const code = lead.evidence.codes[0] as string;
    lines.push(
      `Declares SIC ${code} (${sicLabels[code] ?? ACCOUNTANCY_SIC[code]}) as ${lead.evidence.primary ? 'its main activity' : 'one of its activities'} at Companies House.`,
    );
  } else if (lead?.evidence.kind === 'name') {
    lines.push(`Files no SIC code (limited liability partnerships do not), and its registered name says “${lead.evidence.word.toLowerCase()}”.`);
  } else if (lead?.evidence.kind === 'own-name') {
    const code = lead.company.sicCodes[0];
    const label = code ? sicLabels[code] : undefined;
    const declares = code
      ? `it declares SIC ${code}${label ? ` (${label})` : ''}, which is not an accountancy code`
      : `it files no SIC code${legalForm(lead.company.name) === 'limited liability partnership' ? ' (limited liability partnerships do not)' : ''}`;
    const known = practice.providers[0]?.provider ?? practice.careOfNames[0]?.text ?? '';
    const once = heldUntil(lead.company, known);
    lines.push(
      once
        ? `Its register entry held the name it is known by below until ${longDate(once)}, and no two entries on the register share a name; ${declares}.`
        : `Its register entry holds exactly the name it is known by below, and no two entries on the register share a name; ${declares}.`,
    );
  }
  for (const provider of practice.providers.slice(0, 2)) {
    const named = provider.supervisoryBodies.map((body) => (body === 'HMRC' ? body : `the ${body}`));
    const bodies = named.length > 0 ? `, supervised for anti-money-laundering by ${named.join(' and ')}` : '';
    // A provider is listed under the name it was approved in, which its company may since have changed.
    const renamed = practice.entities.flatMap((e) => {
      const until = heldUntil(e.company, provider.provider);
      return until ? [` ${FORMER_NAME_CLAUSE(e.company.name, longDate(until))}`] : [];
    })[0];
    lines.push(`Named on the PSC register as “${provider.provider}”, an identity-verification provider${bodies}.${renamed ?? ''}`);
  }
  const careOf = practice.careOfNames[0];
  if (careOf) {
    // Every company that writes the name, against the ones the book counts under "care of".
    const all = practice.named.length;
    const counted = candidate.footprint.links.named;
    const rest =
      counted === all
        ? ''
        : ` The book counts ${counted.toLocaleString('en-GB')} of them as “care of”: the others are not active, or are already counted as verified.`;
    lines.push(
      `${all.toLocaleString('en-GB')} ${all === 1 ? 'company writes its name into its' : 'companies write its name into their'} registered address, most often as “c/o ${careOf.text}”.${rest}`,
    );
  }
  if (practice.confirmation) lines.push(`Confirmed as an accountancy practice at ${practice.confirmation.source} on ${practice.confirmation.checkedOn}.`);
  if (practice.namesake) {
    const { name, number, address } = practice.namesake;
    lines.push(
      `An accountancy company of the same name, ${name} (${number}), is registered in ${address.town || address.postcode}. Nothing on the register ties it to this practice, so it is not shown as its record.`,
    );
  }
  return lines;
}

const officeOf = (c: Company): string[] => [c.address.line1, c.address.line2, c.address.town, c.address.postcode].filter(Boolean);

function registerEntry(entity: PracticeEntity, sicLabels: Readonly<Record<string, string>>): RegisterEntry {
  const c: Company = entity.company;
  return {
    number: c.number,
    name: c.name,
    statusText: c.statusText,
    incorporatedOn: c.incorporatedOn,
    accountsCategory: c.accounts.category,
    accountsNextDue: c.accounts.nextDue,
    sic: c.sicCodes.map((code) => ({ code, label: sicLabels[code] ?? ACCOUNTANCY_SIC[code] ?? '' })),
    registeredOffice: officeOf(c),
    inCity: entity.inCity,
    url: companiesHouseUrl(c.number),
  };
}

function summarise(detail: PracticeDetail): PracticeSummary {
  const { slug, key, rank, shortlisted, name, tradingName, hasCompanyRecord, supervisedBy, address, district, score, stability, book, leadProduct, headline } =
    detail;
  return { slug, key, rank, shortlisted, name, tradingName, hasCompanyRecord, supervisedBy, address, district, score, stability, book, leadProduct, headline };
}

function uniqueSlugs(names: string[]): string[] {
  const used = new Map<string, number>();
  return names.map((name) => {
    const base = slugify(name) || 'practice';
    const count = (used.get(base) ?? 0) + 1;
    used.set(base, count);
    return count === 1 ? base : `${base}-${count}`;
  });
}

const round = (value: number, places: number) => Number(value.toFixed(places));
