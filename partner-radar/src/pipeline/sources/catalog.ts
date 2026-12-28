/**
 * Companies House publishes its bulk products as dated files behind two index pages.
 * This module reads those pages to find the current files, so a run always uses the
 * latest snapshot without anyone editing a date.
 */
const DEFAULT_BASE = 'https://download.companieshouse.gov.uk/';

/** Override with RADAR_CH_BULK_URL when the official host is not reachable from your network. */
export const bulkBaseUrl = (): string => {
  const base = process.env.RADAR_CH_BULK_URL ?? DEFAULT_BASE;
  return base.endsWith('/') ? base : `${base}/`;
};

export interface BulkFile {
  url: string;
  fileName: string;
  /** Date in the file name: the day the snapshot was taken (ISO). */
  snapshotDate: string;
}

async function indexPage(page: string): Promise<string> {
  const url = bulkBaseUrl() + page;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Companies House index page ${url} returned ${response.status}`);
  return response.text();
}

function filesMatching(html: string, pattern: RegExp): BulkFile[] {
  const seen = new Map<string, BulkFile>();
  for (const match of html.matchAll(pattern)) {
    const [fileName, snapshotDate] = [match[0], match[1]];
    if (snapshotDate) seen.set(fileName, { url: bulkBaseUrl() + fileName, fileName, snapshotDate });
  }
  return [...seen.values()];
}

/** The single-file snapshot of every live company. */
export async function latestCompaniesSnapshot(): Promise<BulkFile> {
  const files = filesMatching(await indexPage('en_output.html'), /BasicCompanyDataAsOneFile-(\d{4}-\d{2}-\d{2})\.zip/g);
  const latest = files.sort((a, b) => b.snapshotDate.localeCompare(a.snapshotDate))[0];
  if (!latest) throw new Error('No company snapshot listed on the Companies House download page');
  return latest;
}

/** The parts of the persons-with-significant-control snapshot, in order. */
export async function latestOwnershipSnapshot(): Promise<BulkFile[]> {
  const files = filesMatching(await indexPage('en_pscdata.html'), /psc-snapshot-(\d{4}-\d{2}-\d{2})_\d+of\d+\.zip/g);
  const latestDate = files
    .map((f) => f.snapshotDate)
    .sort()
    .at(-1);
  if (!latestDate) throw new Error('No ownership snapshot listed on the Companies House download page');
  const part = (f: BulkFile) => Number(/_(\d+)of/.exec(f.fileName)?.[1] ?? 0);
  return files.filter((f) => f.snapshotDate === latestDate).sort((a, b) => part(a) - part(b));
}
