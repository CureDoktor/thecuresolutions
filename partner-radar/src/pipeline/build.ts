import { PRODUCTS } from '@/config/capzy';
import { MODEL } from '@/config/model';
import { ACCOUNTANCY_SIC, legalForm, nameSaysAccountancy } from '@/domain/accountancy';
import { composeBrief } from '@/domain/brief';
import { reviewFor } from '@/domain/city';
import { companiesHouseUrl, isActive, type Company } from '@/domain/company';
import type { Owner } from '@/domain/ownership';
import { indexOwners, peopleOf } from '@/domain/people';
import { districtOf } from '@/domain/postcode';
import type { PracticeEntity } from '@/domain/practices';
import { SCHEMA_VERSION, type PracticeDetail, type PracticeSummary, type RegisterEntry, type RunSummary } from '@/domain/published';
import { addressOf, type Candidate, type RadarResult } from '@/domain/radar';
import { SECTOR_LABELS } from '@/domain/sectors';
import { slugify, tradingName } from '@/domain/text';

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

const CH = 'https://find-and-update.company-information.service.gov.uk';

/** Turns the model's result into the published shapes: the facts, laid out for people. */
export function buildRun(result: RadarResult, context: BuildContext): BuiltRun {
  const ownersByCompany = indexOwners(context.owners);
  const kept = result.ranked.slice(0, MODEL.shortlist + MODEL.bench);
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
        shortlist: MODEL.shortlist,
        weights: MODEL.weights,
        fullMarksAt: result.fullMarksAt,
        fullMarksRank: MODEL.fullMarksRank,
        newBusinessMonths: MODEL.newBusinessMonths,
        addressWeights: MODEL.attribution.factor,
        stability: { runs: MODEL.stability.runs, wobble: MODEL.stability.wobble },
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
  const shortlisted = candidate.rank <= MODEL.shortlist;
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

  const checks = [
    ...(lead ? [{ label: 'Companies House record', url: companiesHouseUrl(lead.company.number) }] : []),
    ...(lead ? [{ label: 'Its owners on the PSC register', url: `${companiesHouseUrl(lead.company.number)}/persons-with-significant-control` }] : []),
    ...(mainSite
      ? [
          {
            label: `Active companies registered at ${mainSite.site.postcode}`,
            url: `${CH}/advanced-search/get-results?registeredOfficeAddress=${encodeURIComponent(mainSite.site.postcode)}&status=active`,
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
    registeredSince: lead?.company.incorporatedOn ? Number(lead.company.incorporatedOn.slice(0, 4)) : null,
    registeredOutside: lead && !lead.inCity ? lead.company.address.postcode : null,
    sharesAddressWith: sameAddress.map((e) => e.company.name),
    shortlist: MODEL.shortlist,
    shortlisted,
    stability: candidate.stability,
    newBusinessMonths: MODEL.newBusinessMonths,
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
    relatedEntries,
    providers: practice.providers.map((p) => ({
      name: p.provider,
      supervisoryBodies: p.supervisoryBodies,
      companiesInCity: p.companiesInCity,
      companiesNationally: p.companiesNationally,
    })),
    live: null,
    careOfNames: practice.careOfNames.slice(0, 5),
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
    lines.push(`Its register entry holds exactly the name it is known by below, and no two entries on the register share a name; ${declares}.`);
  }
  for (const provider of practice.providers.slice(0, 2)) {
    const named = provider.supervisoryBodies.map((body) => (body === 'HMRC' ? body : `the ${body}`));
    const bodies = named.length > 0 ? `, supervised for anti-money-laundering by ${named.join(' and ')}` : '';
    lines.push(`Named on the PSC register as “${provider.provider}”, an identity-verification provider${bodies}.`);
  }
  const careOf = practice.careOfNames[0];
  if (careOf) lines.push(`${practice.named.length} companies write its name into their registered address, most often as “c/o ${careOf.text}”.`);
  if (practice.confirmation) lines.push(`Confirmed as an accountancy practice at ${practice.confirmation.source} on ${practice.confirmation.checkedOn}.`);
  return lines;
}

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
    registeredOffice: [c.address.line1, c.address.line2, c.address.town, c.address.postcode].filter(Boolean),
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
