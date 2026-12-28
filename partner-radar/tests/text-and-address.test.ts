import { describe, expect, it } from 'vitest';
import { accountancyEvidence, brandOf, coreName } from '@/domain/accountancy';
import { careOfParty, groupPremises, premisesOf } from '@/domain/address';
import { resolveCity } from '@/domain/city';
import { parsePostcode } from '@/domain/postcode';
import { readableName, tradingName } from '@/domain/text';
import { company, times } from './helpers';

describe('postcodes', () => {
  it('normalises spacing and case', () => {
    expect(parsePostcode('l155af')).toEqual({ full: 'L15 5AF', area: 'L', district: 'L15' });
  });
  it('rejects things that only look like postcodes', () => {
    // A real typo from the register: the letter O where a zero belongs.
    expect(parsePostcode('L2O 4AB')).toBeNull();
    expect(parsePostcode('EC1A 1BB')?.district).toBe('EC1A');
    expect(parsePostcode('')).toBeNull();
  });
});

describe('readable names', () => {
  it('keeps initials in capitals and words in title case', () => {
    expect(readableName('BWM ACCOUNTANTS LIMITED')).toBe('BWM Accountants Limited');
    expect(readableName('SUE MATTHEWS & CO LTD')).toBe('Sue Matthews & Co Ltd');
    expect(readableName("IP'S ASSOCIATES LIMITED")).toBe("IP's Associates Limited");
    expect(readableName('STUART MCBAIN LTD')).toBe('Stuart McBain Ltd');
    expect(readableName('MANEELY MC CANN LIMITED')).toBe('Maneely Mc Cann Limited');
    expect(readableName('THE WATERFRONT PRACTICE LTD')).toBe('The Waterfront Practice Ltd');
  });
  it('drops the legal suffix for a trading name', () => {
    expect(tradingName('CORBETT & CO ACCOUNTANTS LIMITED')).toBe('Corbett & Co Accountants');
    expect(tradingName('MONETTA LLP')).toBe('Monetta');
  });
});

describe('brands', () => {
  it('ends a brand where the description of the firm begins', () => {
    expect(brandOf('STUART MCBAIN LTD ACCOUNTANTS')).toBe('STUART MCBAIN');
    expect(brandOf('BIBBY & CO (NORTH WEST) LTD')).toBe('BIBBY');
    expect(brandOf('ADAMS ACCOUNTANTS LIVERPOOL LLP', { cityName: 'Liverpool' })).toBe('ADAMS');
  });
  it('stops a "c/o" party where its address starts', () => {
    expect(brandOf('LONSDALE & MARSH 509 - 510 COTTON EXCHANGE', { party: true })).toBe('LONSDALE MARSH');
    expect(brandOf('LANGTONS 11TH FLOOR', { party: true })).toBe('LANGTONS');
  });
  it('keeps every word of a name made only of descriptions', () => {
    expect(brandOf('THE ACCOUNTANCY PRACTICE LTD')).toBe('THE ACCOUNTANCY PRACTICE');
  });
  it('strips brackets and the legal suffix for register matching', () => {
    expect(coreName('WILLIAMSON CROFT (LIVERPOOL) LIMITED')).toBe('WILLIAMSON CROFT');
  });
});

describe('accountancy evidence', () => {
  it('reads SIC codes, noting whether accountancy comes first', () => {
    expect(accountancyEvidence(company({ sicCodes: ['69201', '70229'] }))).toEqual({ kind: 'sic', primary: true, codes: ['69201'] });
    expect(accountancyEvidence(company({ sicCodes: ['62090', '69203'] }))).toEqual({ kind: 'sic', primary: false, codes: ['69203'] });
  });
  it('falls back to the name only when no SIC code is filed, as with an LLP', () => {
    expect(accountancyEvidence(company({ name: 'ADAMS ACCOUNTANTS LLP', sicCodes: [] }))).toEqual({ kind: 'name', word: 'ACCOUNTANTS' });
    expect(accountancyEvidence(company({ name: 'ACCOUNTANTS ARMS PUB LTD', sicCodes: ['56302'] }))).toBeNull();
  });
});

describe('registered addresses', () => {
  it('finds the party an address is care of, in the field or in a line', () => {
    expect(careOfParty(company({ address: { careOf: 'SINCLAIR' } }).address)).toEqual({ party: 'SINCLAIR', source: 'careOf' });
    expect(careOfParty(company({ address: { line1: 'C/O DSG, Castle Chambers' } }).address)).toEqual({ party: 'DSG', source: 'line1' });
    expect(careOfParty(company().address)).toBeNull();
  });
  it('uses the line after a "c/o" line as the place', () => {
    const p = premisesOf(company({ address: { line1: 'C/O STUART MCBAIN LTD ACCOUNTANTS', line2: '7 De Havilland Drive', postcode: 'L24 8RN' } }).address);
    expect(p).toMatchObject({ line: '7 DE HAVILLAND DRIVE', kind: 'street' });
  });
  it('treats two spellings of one building as one place', () => {
    const named = premisesOf(company({ address: { line1: 'Penny Lane Business Centre', line2: '374 Smithdown Road' } }).address);
    const numbered = premisesOf(company({ address: { line1: '374 Smithdown Road' } }).address);
    const groups = groupPremises([named, numbered].flatMap((p) => p ?? []));
    expect(groups.get(named?.key ?? '')).toBe(groups.get(numbered?.key ?? ''));
  });
  it('never merges a suite into its building, or buildings through a bare street name', () => {
    const suite = premisesOf(company({ address: { line1: '11th Floor, The Plaza', line2: '100 Old Hall Street' } }).address);
    const tower = premisesOf(company({ address: { line1: '100 Old Hall Street' } }).address);
    const a = premisesOf(company({ address: { line1: 'Cotton Exchange', line2: 'Old Hall Street' } }).address);
    const b = premisesOf(company({ address: { line1: 'Old Hall Street' } }).address);
    const groups = groupPremises([suite, tower, a, b].flatMap((p) => p ?? []));
    expect(groups.get(suite?.key ?? '')).not.toBe(groups.get(tower?.key ?? ''));
    expect(groups.get(a?.key ?? '')).not.toBe(groups.get(b?.key ?? ''));
  });
});

describe('city boundaries', () => {
  it('keeps the districts whose companies mostly name the city as their post town', () => {
    const companies = [
      ...times(60, () => company({ address: { postcode: 'L1 1AA', town: 'LIVERPOOL' } })),
      ...times(60, (i) => company({ address: { postcode: 'L20 7EP', town: i < 45 ? 'BOOTLE' : 'LIVERPOOL' } })),
      ...times(10, () => company({ address: { postcode: 'L70 1AB', town: 'LIVERPOOL' } })),
    ];
    const city = resolveCity({ slug: 'liverpool', name: 'Liverpool', postTown: 'LIVERPOOL', postcodeAreas: ['L'] }, companies);
    expect(city.districts).toEqual(['L1']);
    expect(city.neighbours).toEqual([{ district: 'L20', postTown: 'BOOTLE' }]);
  });
});
