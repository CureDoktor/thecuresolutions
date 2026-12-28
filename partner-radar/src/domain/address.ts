import type { RegisteredAddress } from './company';
import { normalise } from './text';

/**
 * How precisely an address line pins down one occupier.
 * - `unit`: names a suite, floor, unit or office — one tenant's door.
 * - `street`: starts with a street number — usually one small building.
 * - `building`: a building name only — may hold many unrelated tenants.
 */
export type PremisesKind = 'unit' | 'street' | 'building';

export interface Premises {
  /** Postcode plus normalised premises line; equal keys mean the same door. */
  key: string;
  postcode: string;
  /** Normalised first address line that describes the place (never a "c/o" line). */
  line: string;
  /** Normalised second line, used to recognise two spellings of one building. */
  altLine: string;
  kind: PremisesKind;
}

const CARE_OF = /^\s*(?:C\s*\/\s*O\b\.?|C\.O\.|CARE\s+OF\b)\s*:?\s*/i;
const UNIT_WORDS = /\b(SUITES?|UNITS?|OFFICES?|ROOMS?|FLOORS?|LEVEL|STUDIOS?|FLAT|APARTMENT)\b/;

export interface CareOf {
  /** The party named, as written, without the "c/o" marker and without anything after a comma. */
  party: string;
  /** Which field carried it. */
  source: 'careOf' | 'line1' | 'line2';
}

/** Finds the party a company's registered address is "care of", if it names one. */
export function careOfParty(address: RegisteredAddress): CareOf | null {
  const fromField = address.careOf.replace(CARE_OF, '').trim();
  if (fromField) return { party: firstSegment(fromField), source: 'careOf' };
  for (const source of ['line1', 'line2'] as const) {
    const line = address[source];
    if (CARE_OF.test(line)) {
      const party = firstSegment(line.replace(CARE_OF, ''));
      if (party) return { party, source };
    }
  }
  return null;
}

const firstSegment = (text: string): string => (text.split(',')[0] ?? '').trim();

/**
 * The door a company is registered at. "c/o" lines name a person or firm rather than
 * a place, so the next line is used instead.
 */
export function premisesOf(address: RegisteredAddress): Premises | null {
  if (!address.postcode) return null;
  const lines = placeLines(address);
  const line = normalise(lines[0] ?? '');
  if (!line) return null;
  const altLine = normalise(lines[1] ?? '');
  return { key: `${address.postcode}|${line}`, postcode: address.postcode, line, altLine, kind: premisesKind(line) };
}

/** The address lines that describe a place, as written, leaving out any "c/o" line. */
export function placeLines(address: RegisteredAddress): string[] {
  return [address.line1, address.line2].map((l) => l.trim()).filter((l) => l && !CARE_OF.test(l));
}

export function premisesKind(normalisedLine: string): PremisesKind {
  if (UNIT_WORDS.test(normalisedLine)) return 'unit';
  if (/^\d+[A-Z]?\b/.test(normalisedLine)) return 'street';
  return 'building';
}

/**
 * Groups spellings of the same place. Within one postcode, "PENNY LANE BUSINESS CENTRE /
 * 374 SMITHDOWN ROAD" and "374 SMITHDOWN ROAD" are one building. Two guards keep the
 * groups honest: a line that names a unit is never merged ("11TH FLOOR, THE PLAZA" must
 * not swallow the tower), and only a numbered street line joins spellings (a bare
 * "OLD HALL STREET" would join every building on the street).
 */
export function groupPremises(all: readonly Premises[]): Map<string, string> {
  const parent = new Map<string, string>();
  for (const p of all) parent.set(p.key, p.key);

  const find = (k: string): string => {
    let root = k;
    for (let next = parent.get(root); next !== undefined && next !== root; next = parent.get(root)) root = next;
    parent.set(k, root);
    return root;
  };

  for (const p of all) {
    if (p.kind === 'unit' || !p.altLine || premisesKind(p.altLine) !== 'street') continue;
    const other = `${p.postcode}|${p.altLine}`;
    if (!parent.has(other)) continue;
    const [a, b] = [find(p.key), find(other)];
    // The lexically smaller key becomes the group's name, so the result does not depend on input order.
    if (a !== b) parent.set(a < b ? b : a, a < b ? a : b);
  }

  const groupOf = new Map<string, string>();
  for (const key of parent.keys()) groupOf.set(key, find(key));
  return groupOf;
}
