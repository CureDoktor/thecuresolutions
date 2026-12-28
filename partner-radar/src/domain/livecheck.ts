import type { PracticeDetail, RunSummary } from './published';
import { normalise } from './text';

/**
 * A run is built from a downloaded copy of the register. This compares what it says about
 * each practice with what Companies House answers today: is the company still there,
 * under that name, active, at that postcode, and does it still name the same owners?
 *
 * A difference is not always an error: a practice can have moved since the copy was
 * taken. It is reported, in words, so that nobody is rung on stale facts.
 */

/** What the live register says about a company. */
export interface LiveCompany {
  name: string;
  status: string;
  postcode: string | null;
}

export interface LiveOwner {
  name: string;
  ceased: boolean;
}

/** Where the live facts come from. Null means Companies House has no such company. */
export interface LiveRegister {
  company(number: string): Promise<LiveCompany | null>;
  owners(number: string): Promise<LiveOwner[] | null>;
}

/** The parts of a published practice that the comparison reads. */
export interface Compared {
  slug: string;
  tradingName: string;
  entity: Pick<NonNullable<PracticeDetail['entity']>, 'number' | 'name' | 'registeredOffice'> | null;
  people: readonly Pick<PracticeDetail['people'][number], 'name' | 'entryNumber' | 'entryName'>[];
}

const squash = (text: string): string => normalise(text).replace(/ /g, '');

/** The register writes "Mr Gary Andrew Harris"; the list drops the title. */
function sameOwner(live: string, listed: string): boolean {
  const a = normalise(live);
  const b = normalise(listed);
  return a === b || a.endsWith(` ${b}`);
}

/** What differs between a practice as published and the live register. Empty when nothing does. */
export function differences(practice: Compared, company: LiveCompany | null, owners: ReadonlyMap<string, LiveOwner[] | null>): string[] {
  const entity = practice.entity;
  if (!entity) return [];
  if (!company) return [`Companies House no longer lists company ${entity.number}.`];

  const found: string[] = [];
  if (normalise(company.name) !== normalise(entity.name)) found.push(`It is now registered as “${company.name}”.`);
  if (company.status !== 'active') found.push(`Its status on the register is now “${company.status.replace(/-/g, ' ')}”.`);
  const listed = entity.registeredOffice.at(-1) ?? '';
  if (!company.postcode) found.push('The register now shows no postcode for its registered office.');
  else if (squash(company.postcode) !== squash(listed))
    found.push(`Its registered office is now at ${company.postcode.toUpperCase()}; the list has ${listed}.`);

  for (const person of practice.people) {
    const current = (owners.get(person.entryNumber) ?? []).filter((owner) => !owner.ceased);
    if (!current.some((owner) => sameOwner(owner.name, person.name)))
      found.push(`The register no longer names ${person.name} as an owner of ${person.entryName}.`);
  }
  return found;
}

export interface LiveComparison {
  summary: NonNullable<RunSummary['liveCheck']>;
  /** Practice slug → what differs. Only practices that were compared. */
  bySlug: Map<string, string[]>;
}

/**
 * Compares each practice with the live register. Any answer that cannot be read stops the
 * whole comparison with an error, so a run never claims a check it did not finish.
 */
export async function compareWithLive(practices: readonly Compared[], register: LiveRegister, checkedOn: string): Promise<LiveComparison> {
  const bySlug = new Map<string, string[]>();
  let noRecord = 0;
  for (const practice of practices) {
    if (!practice.entity) {
      noRecord++;
      continue;
    }
    const company = await register.company(practice.entity.number);
    const owners = new Map<string, LiveOwner[] | null>();
    for (const entry of new Set(practice.people.map((p) => p.entryNumber))) owners.set(entry, await register.owners(entry));
    bySlug.set(practice.slug, differences(practice, company, owners));
  }
  const differing = practices.flatMap((p) => {
    const what = bySlug.get(p.slug) ?? [];
    return what.length > 0 ? [{ slug: p.slug, name: p.tradingName, what }] : [];
  });
  return {
    summary: { checkedOn, places: practices.length, matched: bySlug.size - differing.length, noRecord, differences: differing },
    bySlug,
  };
}
