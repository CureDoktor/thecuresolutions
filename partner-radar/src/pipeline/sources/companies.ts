import { parse } from 'csv-parse';
import { statusFromRegister, type Company } from '@/domain/company';
import { parsePostcode } from '@/domain/postcode';
import { openFirstEntry } from './zip';

/** Columns of the Companies House "Basic Company Data" product that the radar reads. */
const COLUMNS = {
  name: 'CompanyName',
  number: 'CompanyNumber',
  careOf: 'RegAddress.CareOf',
  line1: 'RegAddress.AddressLine1',
  line2: 'RegAddress.AddressLine2',
  town: 'RegAddress.PostTown',
  postcode: 'RegAddress.PostCode',
  category: 'CompanyCategory',
  status: 'CompanyStatus',
  incorporated: 'IncorporationDate',
  accountsNextDue: 'Accounts.NextDueDate',
  accountsLastMadeUp: 'Accounts.LastMadeUpDate',
  accountsCategory: 'Accounts.AccountCategory',
  charges: 'Mortgages.NumMortCharges',
  chargesOutstanding: 'Mortgages.NumMortOutstanding',
  sic: ['SICCode.SicText_1', 'SICCode.SicText_2', 'SICCode.SicText_3', 'SICCode.SicText_4'],
} as const;

/** The file carries up to ten earlier names for a company, each with the date of the change. */
const FORMER_NAMES = Array.from({ length: 10 }, (_, i) => ({ until: `PreviousName_${i + 1}.CONDATE`, name: `PreviousName_${i + 1}.CompanyName` }));

export interface SnapshotStats {
  rows: number;
  /** Rows the file itself gets wrong (a known handful with stray line breaks), skipped. */
  malformed: number;
  /** The register's own description of every SIC code seen, e.g. "69201" → "Accounting and auditing activities". */
  sicLabels: Record<string, string>;
}

export const emptyStats = (): SnapshotStats => ({ rows: 0, malformed: 0, sicLabels: {} });

/** The register writes dates as DD/MM/YYYY. */
function isoDate(value: string): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** "69201 - Accounting and auditing activities" → ["69201", "Accounting and auditing activities"]. "None Supplied" → null. */
const sicEntry = (text: string): [string, string] | null => {
  const m = /^(\d{5})\s*-\s*(.+)$/.exec(text.trim());
  return m ? [m[1] as string, (m[2] as string).trim()] : null;
};

/**
 * Streams every company in a Companies House snapshot zip. Nothing is held in memory:
 * the caller decides what to keep.
 */
export async function* readCompanies(zipPath: string, stats: SnapshotStats = emptyStats()): AsyncGenerator<Company> {
  const rows = (await openFirstEntry(zipPath)).pipe(parse({ bom: true, relax_quotes: true, relax_column_count: true, skip_empty_lines: true }));
  let index: Record<string, number> | null = null;
  let width = 0;
  for await (const row of rows as AsyncIterable<string[]>) {
    if (!index) {
      index = Object.fromEntries(row.map((header, i) => [header.trim(), i]));
      width = row.length;
      const read = [...Object.values(COLUMNS), ...FORMER_NAMES.flatMap((former) => [former.until, former.name])].flat();
      const missing = read.filter((column) => !(column in (index as Record<string, number>)));
      if (missing.length > 0) throw new Error(`Snapshot is missing columns: ${missing.join(', ')}`);
      continue;
    }
    stats.rows++;
    if (row.length !== width) {
      stats.malformed++;
      continue;
    }
    const cell = (column: string) => (row[(index as Record<string, number>)[column] as number] ?? '').trim();
    const sic = COLUMNS.sic.map((column) => sicEntry(cell(column))).filter((entry): entry is [string, string] => entry !== null);
    for (const [code, label] of sic) stats.sicLabels[code] ??= label;
    yield {
      number: cell(COLUMNS.number),
      name: cell(COLUMNS.name),
      status: statusFromRegister(cell(COLUMNS.status)),
      statusText: cell(COLUMNS.status),
      category: cell(COLUMNS.category),
      address: {
        careOf: cell(COLUMNS.careOf),
        line1: cell(COLUMNS.line1),
        line2: cell(COLUMNS.line2),
        town: cell(COLUMNS.town),
        postcode: parsePostcode(cell(COLUMNS.postcode))?.full ?? '',
      },
      incorporatedOn: isoDate(cell(COLUMNS.incorporated)),
      accounts: {
        category: cell(COLUMNS.accountsCategory),
        nextDue: isoDate(cell(COLUMNS.accountsNextDue)),
        lastMadeUp: isoDate(cell(COLUMNS.accountsLastMadeUp)),
      },
      charges: {
        total: Number(cell(COLUMNS.charges)) || 0,
        outstanding: Number(cell(COLUMNS.chargesOutstanding)) || 0,
      },
      sicCodes: sic.map(([code]) => code),
      formerNames: FORMER_NAMES.flatMap((former) => {
        const until = isoDate(cell(former.until));
        const name = cell(former.name);
        return until && name ? [{ name, until }] : [];
      }),
    };
  }
}
