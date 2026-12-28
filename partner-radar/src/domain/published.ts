import { z } from 'zod';
import { SECTOR_KEYS } from './sectors';

/**
 * The contract between the pipeline and the app. The pipeline writes these shapes
 * to JSON files; the app validates them on the way in, so a schema
 * drift fails loudly at the boundary instead of rendering something untrue.
 */

/** How a dossier says that the name the PSC register uses for a provider is one its company used to hold. The audit reads it back. */
export const FORMER_NAME_CLAUSE = (company: string, untilInWords: string): string => `That is the name ${company} held until ${untilInWords}.`;

/** How many spellings of a practice's name a dossier lists. */
export const CARE_OF_NAMES_SHOWN = 5;

export const SCHEMA_VERSION = 1;

const confidenceLevel = z.enum(['high', 'medium', 'low']);
const bookLink = z.enum(['verified', 'named', 'address']);

const scoreComponent = z.object({
  key: z.enum(['fitBook', 'borrowing', 'newBusinesses', 'practice']),
  label: z.string(),
  points: z.number(),
  max: z.number(),
  basis: z.string(),
});

const sector = z.enum(SECTOR_KEYS);
const sectorCount = z.object({ key: sector, label: z.string(), count: z.number(), borrowing: z.number() });

/** What the ranked list needs for one practice. */
const practiceSummary = z.object({
  slug: z.string(),
  /**
   * What identifies the practice from one run to the next: its company number, or its
   * slug when it has no company record. Team tracking is stored against this.
   */
  key: z.string(),
  rank: z.number().int().positive(),
  shortlisted: z.boolean(),
  /** As registered, or as companies write it after "c/o". */
  name: z.string(),
  /** Readable form for prose and drafted messages. */
  tradingName: z.string(),
  hasCompanyRecord: z.boolean(),
  supervisedBy: z.array(z.string()),
  /** Main city address lines, ending in the postcode. Empty when the register shows none. */
  address: z.array(z.string()),
  district: z.string().nullable(),
  score: z.number(),
  stability: z.number(),
  book: z.object({
    active: z.number(),
    links: z.object({ verified: z.number(), named: z.number(), address: z.number() }),
    fit: z.number(),
    borrowing: z.number(),
    newBusinesses: z.number(),
    confidenceLevel,
    /** Largest sectors first, for the composition strip. */
    sectors: z.array(sectorCount),
  }),
  leadProduct: z.object({ key: z.string(), label: z.string() }).nullable(),
  headline: z.string(),
});
export type PracticeSummary = z.infer<typeof practiceSummary>;

const registerEntry = z.object({
  number: z.string(),
  name: z.string(),
  statusText: z.string(),
  incorporatedOn: z.string().nullable(),
  accountsCategory: z.string(),
  accountsNextDue: z.string().nullable(),
  sic: z.array(z.object({ code: z.string(), label: z.string() })),
  registeredOffice: z.array(z.string()),
  /** Registered inside the city's districts. */
  inCity: z.boolean(),
  url: z.string(),
});
export type RegisterEntry = z.infer<typeof registerEntry>;

const bookCompany = z.object({
  number: z.string(),
  name: z.string(),
  sector,
  link: bookLink,
  /** Outstanding charges on the register. */
  charges: z.number(),
  incorporatedOn: z.string().nullable(),
});
export type BookCompany = z.infer<typeof bookCompany>;

const brief = z.object({
  headline: z.string(),
  reasons: z.array(z.string()),
  leadWith: z
    .object({
      product: z.string(),
      why: z.string(),
      /** Capzy's own line for the largest industry behind the product. */
      capzyLine: z.string().nullable(),
      /** A second product worth raising, when the borrowing on file points to it. */
      also: z.string().nullable(),
    })
    .nullable(),
  askFor: z.string(),
  opener: z.string(),
  email: z.object({ subject: z.string(), body: z.string() }),
  questions: z.array(z.string()),
  objections: z.array(z.object({ objection: z.string(), answer: z.string() })),
  caveats: z.array(z.string()),
  checks: z.array(z.object({ label: z.string(), url: z.string() })),
});
export type Brief = z.infer<typeof brief>;

/** Everything the dossier shows for one practice. */
export const practiceDetail = practiceSummary.extend({
  /** Why we treat this as an accountancy practice: each line a fact from the register. */
  evidence: z.array(z.string()),
  entity: registerEntry.nullable(),
  /**
   * An accountancy company registered elsewhere under the practice's name, when the practice
   * has no record of its own and nothing on the register ties the two together. A lead for
   * whoever checks; it is never shown as the practice's record and nobody is named from it.
   */
  namesake: z
    .object({ number: z.string(), name: z.string(), registeredOffice: z.array(z.string()), url: z.string() })
    .nullable()
    .default(null),
  /** Other accountancy entries under the same name or at the same address. */
  relatedEntries: z.array(z.object({ number: z.string(), name: z.string(), relation: z.enum(['same-name', 'same-address']), url: z.string() })),
  /** The practice as it appears on the PSC register as an identity-verification provider, largest first. */
  providers: z.array(
    z.object({
      name: z.string(),
      supervisoryBodies: z.array(z.string()),
      companiesInCity: z.number(),
      companiesNationally: z.number(),
    }),
  ),
  /** How companies write its name after "c/o": the commonest spellings, at most `CARE_OF_NAMES_SHOWN`. */
  careOfNames: z.array(z.object({ text: z.string(), count: z.number() })),
  /** What differs on the live register, for a practice the run compared with it. Null when it was not compared. */
  live: z
    .object({ checkedOn: z.string(), differences: z.array(z.string()) })
    .nullable()
    .default(null),
  people: z.array(
    z.object({
      name: z.string(),
      /** In the register's terms: what makes them a person with significant control. */
      control: z.string(),
      since: z.string().nullable(),
      entryNumber: z.string(),
      entryName: z.string(),
      isCompany: z.boolean(),
    }),
  ),
  sites: z.array(
    z.object({
      lines: z.array(z.string()),
      postcode: z.string(),
      confidence: confidenceLevel,
      reasons: z.array(z.string()),
      verified: z.number(),
      named: z.number(),
      address: z.number(),
    }),
  ),
  scoreComponents: z.array(scoreComponent),
  bookDetail: z.object({
    borrowingOutsideProperty: z.number(),
    medianAgeYears: z.number().nullable(),
    confidence: z.number(),
    products: z.array(z.object({ key: z.string(), label: z.string(), count: z.number(), industries: z.array(z.string()) })),
    companies: z.array(bookCompany),
  }),
  brief,
});
export type PracticeDetail = z.infer<typeof practiceDetail>;

const auditCheck = z.object({
  name: z.string(),
  detail: z.string(),
  checked: z.number(),
  failures: z.number(),
  /** Up to three of the things that failed, to start the investigation. */
  examples: z.array(z.string()),
});
export type AuditCheck = z.infer<typeof auditCheck>;

/** One run of the radar for one city, without the per-practice detail. */
export const runSummary = z.object({
  schemaVersion: z.literal(SCHEMA_VERSION),
  generatedAt: z.string(),
  city: z.object({
    slug: z.string(),
    name: z.string(),
    postTown: z.string(),
    districts: z.array(z.string()),
    neighbours: z.array(z.object({ district: z.string(), postTown: z.string() })),
    /** What was compared with the live register for this snapshot, outside the pipeline. Null when nothing was. */
    review: z.object({ checkedOn: z.string(), places: z.number() }).nullable(),
  }),
  sources: z.object({
    companies: z.object({ snapshotDate: z.string(), url: z.string(), rows: z.number(), malformedRows: z.number() }),
    ownership: z.object({ snapshotDate: z.string(), url: z.string(), records: z.number() }),
    capzy: z.object({ url: z.string(), readOn: z.string() }),
  }),
  model: z.object({
    shortlist: z.number(),
    weights: z.record(z.string(), z.number()),
    fullMarksAt: z.record(z.string(), z.number()),
    fullMarksRank: z.number(),
    newBusinessMonths: z.number(),
    addressWeights: z.object({ high: z.number(), medium: z.number(), low: z.number() }),
    /** `closeCallBelow`: a shortlisted practice that makes the list in a smaller share of the re-weighted runs is a close call. */
    stability: z.object({ runs: z.number(), wobble: z.number(), closeCallBelow: z.number().default(0.75) }),
  }),
  funnel: z.object({
    areaCompanies: z.number(),
    cityCompanies: z.number(),
    accountancyEntries: z.number(),
    practices: z.number(),
    practicesWithBook: z.number(),
    /** City companies with a current owner whose identity was verified through a provider. */
    companiesWithVerifiedOwner: z.number(),
    /** Of those, companies whose owner was verified by an accountancy practice found in this run. */
    companiesVerifiedByPractices: z.number(),
  }),
  practices: z.array(practiceSummary),
  setAside: z.array(z.object({ name: z.string(), network: z.string(), activeBook: z.number(), address: z.array(z.string()) })),
  unconfirmedHubs: z.array(z.object({ party: z.string(), companies: z.number(), postcode: z.string() })),
  unplacedProviders: z.array(
    z.object({
      provider: z.string(),
      supervisoryBodies: z.array(z.string()),
      companiesInCity: z.number(),
      companiesNationally: z.number(),
      reason: z.enum(['mostly-elsewhere', 'not-accountancy']),
    }),
  ),
  audit: z.object({ passed: z.boolean(), checks: z.array(auditCheck) }),
  /**
   * What the run found when it compared its shortlist with the live register through the
   * Companies House API. Null when it did not: no API key, or the comparison could not be finished.
   */
  liveCheck: z
    .object({
      checkedOn: z.string(),
      /** Practices on the shortlist when the comparison ran. */
      places: z.number(),
      /** Of those, practices with a company record on which nothing differs. */
      matched: z.number(),
      /** Practices with no company record, so with nothing to compare. */
      noRecord: z.number(),
      differences: z.array(z.object({ slug: z.string(), name: z.string(), what: z.array(z.string()) })),
    })
    .nullable()
    .default(null),
});
export type RunSummary = z.infer<typeof runSummary>;

/** The cities that have a published run, for the city picker and the front page. */
export const cityIndex = z.array(
  z.object({
    slug: z.string(),
    name: z.string(),
    snapshotDate: z.string(),
    generatedAt: z.string(),
    shortlisted: z.number(),
    /** Companies registered in the city. */
    companies: z.number(),
    /** Accountancy practices found. */
    practices: z.number(),
    /** The practice ranked first. */
    first: z.string().nullable(),
    /** Places, from the top, compared with the live register: by the run itself through the register's API, or separately and recorded in the city file. 0 when none were. */
    reviewedPlaces: z.number(),
    /** Of those places, practices with no company record: there was nothing to compare. */
    reviewedNoRecord: z.number().default(0),
  }),
);
export type CityIndex = z.infer<typeof cityIndex>;
