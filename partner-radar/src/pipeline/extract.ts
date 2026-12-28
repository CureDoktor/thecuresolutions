import { createReadStream, createWriteStream } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';
import { once } from 'node:events';
import { accountancyEvidence } from '@/domain/accountancy';
import type { Company } from '@/domain/company';
import { parsePostcode } from '@/domain/postcode';
import { emptyStats, readCompanies, type SnapshotStats } from './sources/companies';

export interface Extract {
  /** Every company registered in the requested postcode areas. */
  areaCompanies: Company[];
  /** Every company in the UK with accountancy evidence, for matching "c/o" text to the register. */
  accountancy: Company[];
  stats: SnapshotStats;
}

/**
 * One pass over the national snapshot (about 5.7 million rows), keeping two small
 * slices. The slices are cached per snapshot, so a second run, or a tweak to the
 * scoring model, takes seconds instead of a minute.
 */
export async function extractAreas(zipPath: string, cacheDir: string, areas: readonly string[]): Promise<Extract> {
  const areaFile = join(cacheDir, `areas-${[...areas].sort().join('-')}.ndjson`);
  const accountancyFile = join(cacheDir, 'accountancy-uk.ndjson');
  const statsFile = join(cacheDir, `areas-${[...areas].sort().join('-')}.stats.ndjson`);

  if (!(await exists(areaFile)) || !(await exists(accountancyFile)) || !(await exists(statsFile))) {
    await mkdir(cacheDir, { recursive: true });
    const wanted = new Set(areas);
    const stats = emptyStats();
    const areaOut = createWriteStream(`${areaFile}.part`);
    const accountancyOut = createWriteStream(`${accountancyFile}.part`);
    for await (const company of readCompanies(zipPath, stats)) {
      const line = `${JSON.stringify(company)}\n`;
      const area = parsePostcode(company.address.postcode)?.area;
      if (area && wanted.has(area) && !areaOut.write(line)) await once(areaOut, 'drain');
      if (accountancyEvidence(company) && !accountancyOut.write(line)) await once(accountancyOut, 'drain');
    }
    await Promise.all([close(areaOut), close(accountancyOut)]);
    await writeLines(statsFile, [stats]);
    await rename(`${areaFile}.part`, areaFile);
    await rename(`${accountancyFile}.part`, accountancyFile);
  }

  const [areaCompanies, accountancy, stats] = await Promise.all([
    readLines<Company>(areaFile),
    readLines<Company>(accountancyFile),
    readLines<SnapshotStats>(statsFile),
  ]);
  return { areaCompanies, accountancy, stats: stats[0] ?? emptyStats() };
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );

function close(stream: NodeJS.WritableStream): Promise<void> {
  return new Promise((resolve, reject) => {
    stream.once('error', reject);
    stream.end(resolve);
  });
}

async function writeLines(path: string, items: unknown[]): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  const out = createWriteStream(path);
  for (const item of items) out.write(`${JSON.stringify(item)}\n`);
  await close(out);
}

export async function readLines<T>(path: string): Promise<T[]> {
  const items: T[] = [];
  for await (const line of createInterface({ input: createReadStream(path), crlfDelay: Infinity })) {
    if (line) items.push(JSON.parse(line) as T);
  }
  return items;
}
