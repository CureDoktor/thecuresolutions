import { createReadStream, createWriteStream, type WriteStream } from 'node:fs';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { accountancyEvidence } from '@/domain/accountancy';
import type { Company } from '@/domain/company';
import { parsePostcode } from '@/domain/postcode';
import { emptyStats, readCompanies, type SnapshotStats } from './sources/companies';

export interface Extract {
  /** Every company registered in one postcode area. Loaded on request, so a run over many cities holds one at a time. */
  area(area: string): Promise<Company[]>;
  /** Every company in the UK with accountancy evidence, for matching "c/o" text and providers to the register. */
  accountancy: Company[];
  stats: SnapshotStats;
}

/**
 * One pass over the national snapshot (about 5.7 million rows), writing one small file
 * per postcode area. The files are cached per snapshot: a second run, a tweak to the
 * scoring model, or another city in an area already scanned takes seconds. Asking for
 * an area that has not been scanned yet costs one more pass.
 */
export async function extractAreas(zipPath: string, cacheDir: string, areas: readonly string[]): Promise<Extract> {
  const areaFile = (area: string) => join(cacheDir, `area-${area}.ndjson`);
  const accountancyFile = join(cacheDir, 'accountancy-uk.ndjson');
  const statsFile = join(cacheDir, 'stats.json');

  const missing: string[] = [];
  for (const area of areas) if (!(await exists(areaFile(area)))) missing.push(area);
  const needsBasics = !(await exists(accountancyFile)) || !(await exists(statsFile));

  if (missing.length > 0 || needsBasics) {
    await mkdir(cacheDir, { recursive: true });
    const stats = emptyStats();
    const outputs = new Map<string, WriteStream>(missing.map((area) => [area, createWriteStream(`${areaFile(area)}.part`)]));
    const accountancyOut = createWriteStream(`${accountancyFile}.part`);
    for await (const company of readCompanies(zipPath, stats)) {
      const line = `${JSON.stringify(company)}\n`;
      const out = outputs.get(parsePostcode(company.address.postcode)?.area ?? '');
      if (out && !out.write(line)) await once(out, 'drain');
      if (accountancyEvidence(company) && !accountancyOut.write(line)) await once(accountancyOut, 'drain');
    }
    await Promise.all([...outputs.values(), accountancyOut].map(close));
    // A file gets its final name only when it is complete, so an interrupted scan is never mistaken for a finished one.
    for (const area of missing) await rename(`${areaFile(area)}.part`, areaFile(area));
    await rename(`${accountancyFile}.part`, accountancyFile);
    await writeFile(statsFile, JSON.stringify(stats));
  }

  return {
    area: (area) => readLines<Company>(areaFile(area)),
    accountancy: await readLines<Company>(accountancyFile),
    stats: JSON.parse(await readFile(statsFile, 'utf8')) as SnapshotStats,
  };
}

export const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

export function close(stream: NodeJS.WritableStream): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.once('error', reject);
    stream.end(resolve);
  });
}

export async function readLines<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
    if (line) items.push(JSON.parse(line) as T);
  }
  return items;
}
