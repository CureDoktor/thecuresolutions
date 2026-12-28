/**
 * Every judgement call the radar makes, in one place. Nothing in here is a fact about a
 * firm: these are the rules we chose, written down so the team can read and change them.
 */
export const MODEL = {
  /** How many practices make the shortlist, and how many more are kept as a bench. */
  shortlist: 20,
  bench: 30,

  /** Points available per component. They sum to 100. */
  weights: {
    fitBook: 35,
    borrowing: 30,
    newBusinesses: 15,
    practice: 20,
  },

  /**
   * A book-based component earns full marks at the level of the city's Nth-strongest
   * practice on that measure, so the scale fits Leeds as well as it fits Liverpool.
   * Below that, points rise with the logarithm of the count: going from 5 to 20
   * companies matters more than going from 205 to 220.
   */
  fullMarksRank: 3,

  /** A company counts as a new business for this many months after incorporation. */
  newBusinessMonths: 24,

  /** How far we trust "registered at the same address" as a sign of a client relationship. */
  attribution: {
    /** Share of book-derived points kept at each confidence level. */
    factor: { high: 1, medium: 0.75, low: 0 },
    /**
     * Identity verification: with at least `verifiedMin` verified owners at an address,
     * the practice having verified `verifiedShare` of them ties the address to it, and
     * under `verifiedElsewhereShare` shows the address is someone else's or shared.
     */
    verifiedMin: 5,
    verifiedShare: 0.5,
    verifiedElsewhereShare: 0.2,
    /**
     * A practice that verifies identities should have verified a fair share of the
     * companies at its own address: at least this fraction of the city-wide rate. A
     * practice that verified 60 of the 950 companies on its floor is a tenant of a
     * serviced office, not the accountant of everyone in it.
     */
    verifiedCoverage: 0.5,
    verifiedCoverageMinCompanies: 20,
    /**
     * An address this busy where no company states a link to the practice (none verified
     * through it, none writes its name) is read as the practice's only on evidence that
     * points at this practice in particular. A small accountancy company registered at a
     * larger firm's office would otherwise be handed the whole building.
     */
    unlinkedBusyMin: 30,
    /** A provider with no company record in the city is local when this share of the companies it verified is in the city. */
    localProviderShare: 0.5,
    /** A "c/o" naming this many companies, and this share of the address, makes the link explicit. */
    namedMin: 5,
    namedShare: 0.2,
    /** One filing type this dominant among filed accounts suggests one preparer for the address. */
    houseStyleShare: 0.8,
    houseStyleMinFilers: 25,
    houseStyleLiftOverCity: 0.15,
    /** This many distinct suites or units registered inside a building marks it as multi-tenant. */
    multiTenantUnits: 3,
    /** Mostly new, mostly never-filed companies: a formation or virtual-office address. From this many active companies up. */
    formationMedianAgeYears: 3,
    formationUnfiledShare: 0.4,
    formationMinCompanies: 10,
    /**
     * Who leads an address two practices are at. Each company that names a practice, or
     * whose owner it verified, counts for this much; its strongest register entry there
     * counts for its `leadEntry` points, twelve at most. So two stated links outweigh any entry.
     */
    claimPerTiedCompany: 10,
  },

  /**
   * How sure the whole book is, from the average weight of its companies: a book that is
   * nearly all verified or named is `high`; one resting mostly on a shared address is not.
   */
  confidence: { high: 0.95, medium: 0.7 },

  /** A postcode district with fewer registered companies than this is a PO-box or large-user code, not a place. */
  city: { minCompaniesPerDistrict: 50 },

  /**
   * The share of the "practice itself" points a practice earns. With a register entry:
   * for its age and for accounts that are not overdue. Without one there is less to
   * check, so it is scored on who supervises it, and lower.
   */
  practice: {
    establishedYears: 5,
    youngYears: 2,
    share: { established: 0.6, young: 0.3, accountsUpToDate: 0.4 },
    withoutRecord: { supervisedByAccountancyBody: 0.7, providerOnly: 0.4, namedOnly: 0.3 },
  },

  /**
   * Which of a practice's register entries is the practice itself rather than a side
   * company: points for accountancy as its main activity, a name that says so, accounts
   * of some substance, and age (one point per `yearsPerPoint`, up to `maxAgePoints`). The
   * entry the PSC register names as the provider wins outright, and between two such
   * entries the one registered in the city is the one to show for the city.
   */
  leadEntry: {
    sicPrimary: 3,
    sicSecondary: 1,
    otherEvidence: 2,
    nameSaysAccountancy: 2,
    fullAccounts: 3,
    microAccounts: 2,
    yearsPerPoint: 5,
    maxAgePoints: 4,
    namedAsProvider: 100,
    inCity: 20,
  },

  /**
   * How rankings are stress-tested: each weight is redrawn within ±`wobble`, `runs` times.
   * A shortlisted practice that makes the list in fewer than `closeCallBelow` of them is
   * marked a close call.
   */
  stability: { runs: 400, wobble: 0.5, seed: 20261228, closeCallBelow: 0.75 },

  /**
   * Firms with their own corporate-finance teams. They are real accountants, but the
   * conversation is with a national partnerships desk, not a local owner, so they are
   * listed separately rather than ranked. Matched on the first words of the name.
   */
  nationalNetworks: [
    'BDO',
    'RSM',
    'KPMG',
    'DELOITTE',
    'PRICEWATERHOUSECOOPERS',
    'PWC',
    'ERNST YOUNG',
    'EY',
    'GRANT THORNTON',
    'AZETS',
    'CROWE',
    'MAZARS',
    'FORVIS MAZARS',
    'MHA',
    'HAINES WATTS',
    'UHY',
    'PKF',
    'MOORE KINGSTON SMITH',
    'BEGBIES TRAYNOR',
    'BTG BEGBIES TRAYNOR',
    'XEINADIN',
    'EVELYN PARTNERS',
    'SMITH WILLIAMSON',
  ],
} as const;

type Widen<T> = T extends string
  ? string
  : T extends number
    ? number
    : T extends boolean
      ? boolean
      : T extends readonly (infer Item)[]
        ? readonly Widen<Item>[]
        : { readonly [Key in keyof T]: Widen<T[Key]> };

/**
 * The shape of the model: `MODEL` with its numbers free to vary. Everything that reads a
 * rule takes one of these, so a test (or a what-if) can run the radar under other rules.
 */
export type Model = Widen<typeof MODEL>;
