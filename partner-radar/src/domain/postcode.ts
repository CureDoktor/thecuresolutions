const POSTCODE = /^([A-Z]{1,2})(\d[A-Z\d]?)\s*(\d[A-Z]{2})$/;

export interface Postcode {
  /** "L15 5AF" */
  full: string;
  /** Postcode area: "L" */
  area: string;
  /** Postcode district (outward code): "L15" */
  district: string;
}

/** Only central London districts end in a letter (EC1A, W1T, SW1P). Elsewhere it is a typo, usually O for 0. */
const AREAS_WITH_LETTERED_DISTRICTS = new Set(['E', 'EC', 'N', 'NW', 'SE', 'SW', 'W', 'WC']);

/** Parses a UK postcode. Returns null for blanks and for anything that is not a real postcode shape. */
export function parsePostcode(raw: string): Postcode | null {
  const m = POSTCODE.exec(raw.trim().toUpperCase());
  if (!m) return null;
  const [, area, rest, inward] = m as unknown as [string, string, string, string];
  if (/[A-Z]$/.test(rest) && !AREAS_WITH_LETTERED_DISTRICTS.has(area)) return null;
  const district = area + rest;
  return { full: `${district} ${inward}`, area, district };
}

export const districtOf = (postcode: string): string => postcode.split(' ')[0] ?? '';

/** Natural order for districts: L1, L2, … L10, L11. */
export function compareDistricts(a: string, b: string): number {
  return a.localeCompare(b, 'en-GB', { numeric: true });
}
