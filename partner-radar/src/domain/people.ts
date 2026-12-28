import { describeControl, isCurrent, type Owner } from './ownership';
import type { Practice } from './practices';
import { readableName } from './text';

/** Someone the register names as owning or controlling the practice. */
export interface Person {
  /** Name as registered, without the honorific. Companies keep their registered capitals. */
  name: string;
  /** First name, for a greeting. Null for a corporate owner. */
  firstName: string | null;
  control: string;
  since: string | null;
  entryNumber: string;
  entryName: string;
  isCompany: boolean;
}

const HONORIFIC = /^(mr|mrs|ms|miss|mx|dr|prof|professor|sir|dame|lord|lady|rev)\.?\s+/i;

/**
 * The people to ask for: current persons with significant control of the practice's own
 * register entries, individuals first. The PSC register is the one free, bulk source of
 * who owns a company; it lists owners, not every director or partner.
 */
export function peopleOf(practice: Practice, ownersByCompany: ReadonlyMap<string, readonly Owner[]>): Person[] {
  const seen = new Set<string>();
  const people: Person[] = [];
  for (const { company } of practice.entities) {
    for (const owner of ownersByCompany.get(company.number) ?? []) {
      if (!isCurrent(owner) || owner.kind === 'other') continue;
      const isCompany = owner.kind === 'corporate';
      const name = isCompany ? owner.name.toUpperCase() : readableName(owner.name.replace(HONORIFIC, ''));
      if (seen.has(name.toUpperCase())) continue;
      seen.add(name.toUpperCase());
      people.push({
        name,
        firstName: isCompany ? null : (name.split(/\s+/)[0] ?? null),
        control: describeControl(owner.naturesOfControl),
        since: owner.notifiedOn,
        entryNumber: company.number,
        entryName: company.name,
        isCompany,
      });
    }
  }
  return people.sort((a, b) => Number(a.isCompany) - Number(b.isCompany));
}

export function indexOwners(owners: readonly Owner[]): Map<string, Owner[]> {
  const byCompany = new Map<string, Owner[]>();
  for (const owner of owners) {
    const list = byCompany.get(owner.companyNumber);
    if (list) list.push(owner);
    else byCompany.set(owner.companyNumber, [owner]);
  }
  return byCompany;
}
