import { LEGAL_SUFFIX } from '../accountancy';
import type { Company } from '../company';
import { tokens } from '../text';
import { pushTo } from './collections';
import type { Confirmation, Mention, PracticeEntity, ProviderLink } from './types';

/** A practice being assembled from the evidence. */
export interface Draft {
  key: string;
  brand: string;
  entities: PracticeEntity[];
  mentions: Mention[];
  providers: ProviderLink[];
  /** Company numbers with a current owner one of `providers` verified. */
  verified: Set<string>;
  confirmation: Confirmation | null;
  /** An accountancy company of the same name that nothing on the register ties to this practice. */
  namesake: Company | null;
}

/**
 * The practices under assembly. It owns three rules that the evidence passes would
 * otherwise each have to remember:
 *
 * - how practices are keyed: by brand, and for a one-word brand (a common word or a
 *   surname) by brand and postcode district;
 * - a register entry belongs to one practice at most, and this is the only place it is
 *   given to one;
 * - a register entry that is, or is part of, a practice is nobody's client.
 */
export class Drafts {
  private readonly byKey = new Map<string, Draft>();
  private readonly byBrand = new Map<string, Draft[]>();
  private readonly byCore = new Map<string, Draft>();
  private readonly holders = new Map<string, Draft>();
  private readonly practiceEntries = new Set<string>();

  /** The key two pieces of evidence must share to be about one practice. */
  static keyOf(brand: string, district: string): string {
    return brand.includes(' ') ? brand : `${brand}@${district}`;
  }

  all(): Draft[] {
    return [...this.byKey.values()];
  }

  /** The practice with this brand in this postcode district, if there is one. */
  at(brand: string, district: string): Draft | undefined {
    return this.byKey.get(Drafts.keyOf(brand, district));
  }

  withBrand(brand: string): Draft[] {
    return this.byBrand.get(brand) ?? [];
  }

  /** The practice known by a name without its legal form or brackets. */
  withCoreName(core: string): Draft | undefined {
    return this.byCore.get(core);
  }

  knownAs(core: string, draft: Draft): void {
    this.byCore.set(core, draft);
  }

  /**
   * The practice known by the name a line of text starts with: its longest opening run of
   * words, at least two, without any legal form ("EBS Accountants Ltd, 360 Edge Lane").
   */
  knownBy(text: string): Draft | undefined {
    const words = tokens(text).filter((word) => !LEGAL_SUFFIX.has(word));
    for (let length = Math.min(words.length, 7); length >= 2; length--) {
      const draft = this.byCore.get(words.slice(0, length).join(' '));
      if (draft) return draft;
    }
    return undefined;
  }

  /** The practice a register entry belongs to. */
  holderOf(company: Company): Draft | undefined {
    return this.holders.get(company.number);
  }

  findOrCreate(brand: string, district: string): Draft {
    return this.at(brand, district) ?? this.create(Drafts.keyOf(brand, district), brand);
  }

  /**
   * A practice of its own, even where another has the same brand and district: a registered
   * body that nothing on the register ties to its namesake.
   */
  createApart(brand: string, district: string, registeredAs: string): Draft {
    const key = Drafts.keyOf(brand, district);
    return this.create(this.byKey.has(key) ? `${key} / ${registeredAs}` : key, brand);
  }

  private create(key: string, brand: string): Draft {
    const draft: Draft = { key, brand, entities: [], mentions: [], providers: [], verified: new Set(), confirmation: null, namesake: null };
    this.byKey.set(key, draft);
    pushTo(this.byBrand, brand, draft);
    return draft;
  }

  /** Gives a practice a register entry. Refused, and false, when another practice already holds it. */
  attach(draft: Draft, entity: PracticeEntity): boolean {
    const holder = this.holders.get(entity.company.number);
    if (holder) return holder === draft;
    draft.entities.push(entity);
    this.holders.set(entity.company.number, draft);
    this.practiceEntries.add(entity.company.number);
    return true;
  }

  /** An accountancy entry is a practice, whether or not it is active or ends up ranked. */
  isPractice(company: Company): void {
    this.practiceEntries.add(company.number);
  }

  /** True for a company that can be counted in a practice's book. */
  isClient = (company: Company): boolean => !this.practiceEntries.has(company.number);
}
