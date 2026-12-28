const dateFormat = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const monthFormat = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
const pluralRules = new Intl.PluralRules('en-GB');

/** "28 December 2026" from an ISO date. Absolute, because a snapshot date is a fact, not "3 days ago". */
export const formatDate = (iso: string): string => dateFormat.format(new Date(iso));
export const formatMonth = (iso: string): string => monthFormat.format(new Date(iso));
export const formatNumber = (value: number): string => value.toLocaleString('en-GB');
export const formatPercent = (share: number): string => `${Math.round(share * 100)}%`;

/** "1 company", "12 companies". */
export function count(value: number, one: string, other: string): string {
  return `${formatNumber(value)} ${pluralRules.select(value) === 'one' ? one : other}`;
}

/** Address lines as the register holds them (capitals), in readable case, postcode untouched. */
export function formatAddress(lines: readonly string[]): string {
  return lines.map((line, i) => (i === lines.length - 1 && /\d[A-Z]{2}$/.test(line) ? line : titleCase(line))).join(', ');
}

/** Capitals from the register in readable case: "KING'S LYNN" as "King's Lynn". */
export function titleCase(text: string): string {
  return text.toLowerCase().replace(/(^|[\s\-/(,])([a-z])/g, (_, lead: string, letter: string) => lead + letter.toUpperCase());
}

export const CONFIDENCE_LABEL = { high: 'High confidence', medium: 'Medium confidence', low: 'Low confidence' } as const;
export const LINK_LABEL = {
  verified: 'Owner verified by the practice',
  named: 'Care of the practice',
  address: 'Registered at its address',
} as const;
