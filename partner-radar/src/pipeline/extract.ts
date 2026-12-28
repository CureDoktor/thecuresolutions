import { createWriteStream, type WriteStream } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { once } from 'node:events';
import { accountancyEvidence } from '@/domain/accountancy';
import type { Company } from '@/domain/company';
import { parsePostcode } from '@/domain/postcode';
import { close, exists, readLines } from './files';
import { emptyStats, readCompanies, type SnapshotStats } from './sources/companies';

export interface Extract {
  /** Every company registered in one postcode area. Loaded on request, so a run over many cities holds one at a time. */
  area(area: string): Promise<Company[]>;
  /**
   * Entries kept wherever in the UK they are registered, for matching "c/o" text and
   * provider names to the register: every entry with accountancy evidence, and every
   * limited liability partnership. No partnership files a SIC code, so its activity
   * cannot be read from the register and its name is the only way to find it.
   */
  national: Company[];
  stats: SnapshotStats;
}

/**
 * One pass over the national snapshot (about 5.7 million rows), writing one small file
 * per postcode area. The files are cached per snapshot: a second run, a tweak to the
 * scoring model, or another city in an area already scanned takes seconds. Asking for
 * an area that has not been scanned yet costs one more pass.
 */
export async function extractAreas(zipPath: string, cacheDir: string, areas: readonly string[]): Promise<Extract> {
  const areaFile = (area: string) => join(cacheDir, `area-${area}.v${ROWS_VERSION}.ndjson`);
  const nationalFile = join(cacheDir, `national-uk.v${ROWS_VERSION}.ndjson`);
  const statsFile = join(cacheDir, 'stats.json');

  const missing: string[] = [];
  for (const area of areas) if (!(await exists(areaFile(area)))) missing.push(area);
  const needsBasics = !(await exists(nationalFile)) || !(await exists(statsFile));

  if (missing.length > 0 || needsBasics) {
    await mkdir(cacheDir, { recursive: true });
    const stats = emptyStats();
    const outputs = new Map<string, WriteStream>(missing.map((area) => [area, createWriteStream(`${areaFile(area)}.part`)]));
    const nationalOut = createWriteStream(`${nationalFile}.part`);
    for await (const company of readCompanies(zipPath, stats)) {
      const line = `${JSON.stringify(company)}\n`;
      const out = outputs.get(parsePostcode(company.address.postcode)?.area ?? '');
      if (out && !out.write(line)) await once(out, 'drain');
      if (keptNationally(company) && !nationalOut.write(line)) await once(nationalOut, 'drain');
    }
    await Promise.all([...outputs.values(), nationalOut].map(close));
    // A file gets its final name only when it is complete, so an interrupted scan is never mistaken for a finished one.
    for (const area of missing) await rename(`${areaFile(area)}.part`, areaFile(area));
    await rename(`${nationalFile}.part`, nationalFile);
    await writeFile(statsFile, JSON.stringify(stats));
  }

  return {
    area: (area) => readLines<Company>(areaFile(area)),
    national: await readLines<Company>(nationalFile),
    stats: JSON.parse(await readFile(statsFile, 'utf8')) as SnapshotStats,
  };
}

/**
 * The version of what an extract keeps: which rows, and the shape of each. It is part of
 * every cached file's name, so a change to either is never read back from an older file.
 * Raise it whenever `Company`, `Owner` or the choice of rows kept changes.
 */
export const ROWS_VERSION = 3;

/** An entry the run keeps whatever its postcode. */
export const keptNationally = (company: Company): boolean => accountancyEvidence(company) !== null || company.category === 'Limited Liability Partnership';
