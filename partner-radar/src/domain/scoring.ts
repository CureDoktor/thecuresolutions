import { MODEL, type Model } from '@/config/model';
import { legalForm, type LegalForm, whyNotRead } from './accountancy';
import { yearsBetween, type Company } from './company';
import type { Footprint } from './footprint';
import type { Practice } from './practices';
import { tokens } from './text';

export type ComponentKey = keyof typeof MODEL.weights;

export interface ScoreComponent {
  key: ComponentKey;
  label: string;
  points: number;
  max: number;
  /** The fact the points rest on, in words. */
  basis: string;
}

export interface Score {
  total: number;
  components: ScoreComponent[];
}

/** What the register lets us check about the practice itself. */
export interface PracticeStanding {
  /** Null when no company record was matched to the practice. */
  entity: Company | null;
  /**
   * With no record matched: the legal form the practice's own name ends with, if any. A
   * name with one belongs to a registered body whose entry the run did not find; a name
   * without one is how a partnership or sole practitioner is known.
   */
  unreadForm: LegalForm | null;
  ageYears: number | null;
  /** Accounts not overdue at the snapshot date. Null when there is no record or no due date. */
  accountsUpToDate: boolean | null;
  /** Accountancy bodies the PSC register records as supervising it, short form. */
  supervisedBy: string[];
  /** It appears on the PSC register as an identity-verification provider. */
  isProvider: boolean;
}

export function practiceStanding(practice: Practice, name: string, asOf: string): PracticeStanding {
  const entity = practice.entities[0]?.company ?? null;
  const due = entity?.accounts.nextDue ?? null;
  return {
    entity,
    unreadForm: entity ? null : legalForm(name),
    ageYears: entity ? yearsBetween(entity.incorporatedOn, asOf) : null,
    accountsUpToDate: entity && due ? due >= asOf : null,
    supervisedBy: [...new Set(practice.providers.flatMap((p) => p.bodies))].sort(),
    isProvider: practice.providers.length > 0,
  };
}

export type Weights = Record<ComponentKey, number>;

/** The count at which each book-based component earns full marks. */
export type FullMarks = Record<Exclude<ComponentKey, 'practice'>, number>;

/** The three weighted counts of a footprint that the scale is read from. */
export type WeightedCounts = { readonly [K in keyof FullMarks]: { readonly weighted: number } };

/** Reads the scale off the city: the Nth-highest weighted count on each measure. */
export function calibrate(footprints: readonly WeightedCounts[], rank: number = MODEL.fullMarksRank): FullMarks {
  const nth = (values: number[]) => Math.max(1, [...values].sort((a, b) => b - a)[rank - 1] ?? 1);
  return {
    fitBook: nth(footprints.map((f) => f.fitBook.weighted)),
    borrowing: nth(footprints.map((f) => f.borrowing.weighted)),
    newBusinesses: nth(footprints.map((f) => f.newBusinesses.weighted)),
  };
}

/** Points that rise with the logarithm of a count and reach `max` at `fullAt`. */
export function logPoints(count: number, fullAt: number, max: number): number {
  if (count <= 0) return 0;
  return max * Math.min(1, Math.log1p(count) / Math.log1p(fullAt));
}

/**
 * Share of the practice component earned, 0–1, with the reasons. A company record can
 * be checked for age and filing. Without one, standing rests on the body that supervises
 * the practice, and scores a little lower because less can be checked.
 */
function practiceShare(standing: PracticeStanding, { practice: rules }: Model): { share: number; basis: string } {
  if (!standing.entity) {
    const none = standing.unreadForm
      ? `Its own register entry was not read (${whyNotRead(standing.unreadForm)})`
      : 'No company record matched (its name has no “Ltd” or “LLP”, as with a partnership or sole practitioner)';
    const { supervisedByAccountancyBody, providerOnly, namedOnly } = rules.withoutRecord;
    if (standing.supervisedBy.length > 0) return { share: supervisedByAccountancyBody, basis: `${none}; supervised by ${standing.supervisedBy.join(' and ')}` };
    if (standing.isProvider) return { share: providerOnly, basis: `${none}; an identity-verification provider supervised by HMRC` };
    return { share: namedOnly, basis: `${none}; known from the companies that name it in their address` };
  }
  const parts: string[] = [];
  let share = 0;
  const age = standing.ageYears;
  if (age !== null && age >= rules.establishedYears) {
    share += rules.share.established;
    parts.push(`on the register for ${Math.floor(age)} years`);
  } else if (age !== null && age >= rules.youngYears) {
    share += rules.share.young;
    parts.push(`on the register for ${Math.floor(age)} years (under ${rules.establishedYears})`);
  } else {
    parts.push(`on the register for under ${rules.youngYears === 2 ? 'two' : rules.youngYears} years`);
  }
  if (standing.accountsUpToDate) {
    share += rules.share.accountsUpToDate;
    parts.push('own accounts up to date');
  } else if (standing.accountsUpToDate === false) {
    parts.push('own accounts overdue');
  }
  return { share, basis: capitalise(parts.join('; ')) };
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Scores a practice out of 100. Three components read the book (companies at its
 * address), scaled by how confident we are that the book is the practice's; one reads
 * the practice's own register entry.
 */
export function scorePractice(
  footprint: Footprint,
  standing: PracticeStanding,
  fullMarksAt: FullMarks,
  weights: Weights = MODEL.weights,
  model: Model = MODEL,
): Score {
  const practice = practiceShare(standing, model);
  const components: ScoreComponent[] = [
    {
      key: 'fitBook',
      label: 'Clients in Capzy’s industries',
      max: weights.fitBook,
      points: logPoints(footprint.fitBook.weighted, fullMarksAt.fitBook, weights.fitBook),
      basis: `${footprint.fitBook.count} of its ${footprint.active} active companies trade in an industry Capzy publishes`,
    },
    {
      key: 'borrowing',
      label: 'Clients already borrowing',
      max: weights.borrowing,
      points: logPoints(footprint.borrowing.weighted, fullMarksAt.borrowing, weights.borrowing),
      basis: `${footprint.borrowing.count} have a charge outstanding at Companies House`,
    },
    {
      key: 'newBusinesses',
      label: 'New businesses',
      max: weights.newBusinesses,
      points: logPoints(footprint.newBusinesses.weighted, fullMarksAt.newBusinesses, weights.newBusinesses),
      basis: `${footprint.newBusinesses.count} were incorporated in the last ${model.newBusinessMonths} months`,
    },
    { key: 'practice', label: 'The practice itself', max: weights.practice, points: practice.share * weights.practice, basis: practice.basis },
  ];
  return { total: components.reduce((sum, c) => sum + c.points, 0), components };
}

/** Small deterministic generator (mulberry32) so the stress test gives the same answer every run. */
function seededRandom(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Stress-tests the ranking. The weights are a judgement, so each is redrawn at random
 * within ±`wobble` many times; the result is the share of those runs in which each
 * candidate still makes the top `shortlist`. A practice at 100% is on the list however
 * you weigh the evidence; one at 55% is there because of how we chose to weigh it.
 */
export function rankStability<T>(
  candidates: readonly T[],
  score: (candidate: T, weights: Weights) => number,
  shortlist: number,
  model: Model = MODEL,
): Map<T, number> {
  const random = seededRandom(model.stability.seed);
  const keys = Object.keys(model.weights) as ComponentKey[];
  const appearances = new Map<T, number>(candidates.map((c) => [c, 0]));
  for (let run = 0; run < model.stability.runs; run++) {
    const drawn = keys.map((k) => model.weights[k] * (1 + (random() * 2 - 1) * model.stability.wobble));
    const sum = drawn.reduce((a, b) => a + b, 0);
    const weights = Object.fromEntries(keys.map((k, i) => [k, ((drawn[i] as number) / sum) * 100])) as Weights;
    const top = [...candidates]
      .map((c, index) => ({ c, index, s: score(c, weights) }))
      .sort((a, b) => b.s - a.s || a.index - b.index)
      .slice(0, shortlist);
    for (const { c } of top) appearances.set(c, (appearances.get(c) ?? 0) + 1);
  }
  return new Map([...appearances].map(([c, n]) => [c, n / model.stability.runs]));
}

/** The national network a name starts with, from the list in the model, or null. */
export function nationalNetwork(name: string, networks: readonly string[] = MODEL.nationalNetworks): string | null {
  const words = tokens(name);
  for (const network of networks) {
    const prefix = network.split(' ');
    if (prefix.every((word, i) => words[i] === word)) return network;
  }
  return null;
}
