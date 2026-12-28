/** Upper-case, drop apostrophes, turn every other non-alphanumeric run into one space. */
export function normalise(text: string): string {
  return text
    .toUpperCase()
    .replace(/['’`]/g, '')
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

/** An ISO date in words, the way the register's own pages write it: "21 January 2026". */
export const longDate = (iso: string): string =>
  new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${iso.slice(0, 10)}T00:00:00Z`));

export const tokens = (text: string): string[] => {
  const n = normalise(text);
  return n ? n.split(' ') : [];
};

const SMALL_WORDS = new Set(['AND', 'OF', 'THE', 'FOR', 'IN', 'AT', 'BY', 'TO']);
const KEEP_UPPER = new Set(['LLP', 'UK', 'NW', 'PLC', 'CIC', 'GB', 'USA', 'HR', 'IT', 'PR', 'HQ', 'II', 'III']);
/** Three-letter-or-shorter tokens that are words or first names, not initials. */
const SHORT_WORDS = new Set([
  'CO',
  'LTD',
  'TAX',
  'PAY',
  'LAW',
  'NEW',
  'ONE',
  'TWO',
  'KEY',
  'SUN',
  'SKY',
  'RED',
  'BIG',
  'TOP',
  'PRO',
  'NET',
  'WEB',
  'ACE',
  'ALL',
  'ANY',
  'ART',
  'BAY',
  'BOX',
  'CAR',
  'DAY',
  'EYE',
  'FIT',
  'FOX',
  'GEM',
  'HUB',
  'INK',
  'JOY',
  'LAB',
  'MAP',
  'OAK',
  'OWL',
  'PEN',
  'SEA',
  'SIX',
  'TEN',
  'VAN',
  'WAY',
  'YES',
  'ZEN',
  'OLD',
  'AIR',
  'ICE',
  'EGG',
  'SUE',
  'JON',
  'IAN',
  'TOM',
  'BEN',
  'DAN',
  'JIM',
  'KEN',
  'RON',
  'ROY',
  'SAM',
  'TIM',
  'JOE',
  'LEE',
  'RAY',
  'ANN',
  'AMY',
  'EVE',
  'KIM',
  'PAT',
  'BOB',
  'MAX',
  'GUY',
  'LIZ',
  'MEL',
  'VAL',
  'JAN',
  'JEN',
  'JAY',
  'KAY',
  'LEO',
  'LES',
  'LOU',
  'NAT',
  'NED',
  'REG',
  'ROB',
  'ROD',
  'SID',
  'STU',
  'TED',
  'VIC',
  'WES',
  'ZOE',
  'ALI',
  'MO',
  'AL',
  'ED',
  'JO',
  'ST',
  'MC',
  'MAC',
  'DR',
  'MR',
  'MRS',
  'MS',
  'NO',
  'ON',
  'UP',
  'GO',
  'WE',
  'MY',
  'BE',
  'DO',
  'SO',
  'US',
  'AS',
  'IS',
  'OR',
  'AN',
  '1ST',
  '2ND',
  '3RD',
]);

function caseToken(token: string, index: number): string {
  const upper = token.toUpperCase();
  if (/\d/.test(upper) && !/^\d+(ST|ND|RD|TH)$/.test(upper)) return upper;
  if (KEEP_UPPER.has(upper)) return upper;
  if (index > 0 && SMALL_WORDS.has(upper)) return upper.toLowerCase();
  const lettersOnly = upper.replace(/[^A-Z]/g, '');
  // Scottish and Irish surnames: MCBAIN is McBain, not Mcbain.
  if (/^MC[A-Z]{3,}$/.test(upper)) return `Mc${upper.charAt(2)}${upper.slice(3).toLowerCase()}`;
  if (!SHORT_WORDS.has(upper) && !SMALL_WORDS.has(upper)) {
    const isInitials = lettersOnly.length > 0 && lettersOnly.length <= 3;
    const hasNoVowel = lettersOnly.length > 1 && !/[AEIOUY]/.test(lettersOnly);
    if (isInitials || hasNoVowel) return upper;
  }
  return upper.charAt(0) + upper.slice(1).toLowerCase();
}

/**
 * Readable casing for a name the register stores in capitals. Used only in drafted
 * messages; anywhere a name is shown as a fact, the registered spelling is used.
 * Short all-consonant or unrecognised three-letter tokens are treated as initials ("DSG", "BWM").
 */
export function readableName(registered: string): string {
  return registered
    .trim()
    .split(/\s+/)
    .map((word, i) =>
      word
        .split(/([-/&.'’()])/)
        .map((part) => (/^[-/&.'’()]?$/.test(part) ? part : caseToken(part, i)))
        .join(''),
    )
    .join(' ')
    .replace(/’S\b|'S\b/g, (m) => m.toLowerCase());
}

/** Readable trading-style name: registered name without its legal suffix. */
export function tradingName(registered: string): string {
  return readableName(registered.replace(/\s+(LIMITED|LTD\.?|LLP|PLC)\s*$/i, ''));
}

export function slugify(text: string): string {
  return normalise(text).toLowerCase().replace(/ /g, '-');
}
