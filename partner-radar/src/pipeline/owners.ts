import { createWriteStream, type WriteStream } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { once } from 'node:events';
import type { Company } from '@/domain/company';
import type { Owner, Verifier } from '@/domain/ownership';
import { ROWS_VERSION } from './extract';
import { close, exists, readLines } from './files';
import type { BulkFile } from './sources/catalog';
import { downloadOnce } from './sources/download';
import { readOwnershipPart } from './sources/ownership';

export interface OwnershipExtract {
  /** PSC records of the companies registered in one postcode area. */
  area(area: string): Promise<Owner[]>;
  /** PSC records of the entries kept nationally (see `Extract.national`). */
  national: Owner[];
  /** Every identity-verification provider in the UK, with how many companies' owners it verified. */
  verifiers: Verifier[];
  records: number;
}

export interface OwnershipInput {
  parts: readonly BulkFile[];
  cacheDir: string;
  areas: readonly string[];
  /** Loads the companies of one area, to know which records belong to it. */
  companiesIn(area: string): Promise<Company[]>;
  /** The entries kept nationally, whose owners are kept too. */
  national: readonly Company[];
}

/**
 * Reads the whole PSC snapshot (33 parts, about 16 million records) once, writing the
 * owners of each postcode area to its own file plus a national tally of identity
 * verifiers. Cached like the company extract; a new area costs one more pass.
 */
export async function extractOwnership(input: OwnershipInput): Promise<OwnershipExtract> {
  const { parts, cacheDir, areas } = input;
  const areaFile = (area: string) => join(cacheDir, `owners-${area}.v${ROWS_VERSION}.ndjson`);
  const nationalFile = join(cacheDir, `owners-national.v${ROWS_VERSION}.ndjson`);
  const verifiersFile = join(cacheDir, `verifiers.v${ROWS_VERSION}.ndjson`);
  const statsFile = join(cacheDir, 'stats.json');

  const missing: string[] = [];
  for (const area of areas) if (!(await exists(areaFile(area)))) missing.push(area);
  const needsNational = !(await exists(nationalFile)) || !(await exists(verifiersFile)) || !(await exists(statsFile));

  if (missing.length > 0 || needsNational) {
    await mkdir(cacheDir, { recursive: true });

    // Which output each company's records go to. A company can be in an area and be kept nationally as well.
    const areaOf = new Map<string, string>();
    for (const area of missing) for (const company of await input.companiesIn(area)) areaOf.set(company.number, area);
    const nationalNumbers = new Set(needsNational ? input.national.map((c) => c.number) : []);
    const wanted = new Set([...areaOf.keys(), ...nationalNumbers]);

    const outputs = new Map<string, WriteStream>(missing.map((area) => [area, createWriteStream(`${areaFile(area)}.part`)]));
    const nationalOut = needsNational ? createWriteStream(`${nationalFile}.part`) : null;
    const tally = new Map<string, { bodies: Set<string>; companies: Set<string> }>();
    let records = 0;

    // Downloads run a few at a time; parsing is single-threaded either way.
    const queue = [...parts];
    const worker = async () => {
      for (let part = queue.shift(); part; part = queue.shift()) {
        const zip = await downloadOnce(part.url, join(cacheDir, 'parts', part.fileName));
        // Not `records += await …`: that reads `records` before waiting and loses other workers' counts.
        const read = await readOwnershipPart(zip, wanted, {
          owner: (owner) => {
            const line = `${JSON.stringify(owner)}\n`;
            const areaOut = outputs.get(areaOf.get(owner.companyNumber) ?? '');
            // Ask the reader to wait whenever a file falls behind, so a slow disk cannot fill memory.
            const behind: WriteStream[] = [];
            if (areaOut && !areaOut.write(line)) behind.push(areaOut);
            if (nationalOut && nationalNumbers.has(owner.companyNumber) && !nationalOut.write(line)) behind.push(nationalOut);
            if (behind.length > 0) return Promise.all(behind.map((out) => once(out, 'drain'))).then(() => undefined);
          },
          verified: (companyNumber, v) => {
            if (!needsNational) return;
            const entry = tally.get(v.provider) ?? { bodies: new Set<string>(), companies: new Set<string>() };
            for (const body of v.supervisoryBodies) entry.bodies.add(body);
            entry.companies.add(companyNumber);
            tally.set(v.provider, entry);
          },
        });
        records += read;
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    await Promise.all([...outputs.values(), ...(nationalOut ? [nationalOut] : [])].map(close));

    for (const area of missing) await rename(`${areaFile(area)}.part`, areaFile(area));
    if (needsNational) {
      const verifiers: Verifier[] = [...tally]
        .sort((a, b) => a[0].localeCompare(b[0]))
        .map(([provider, entry]) => ({ provider, supervisoryBodies: [...entry.bodies].sort(), companiesNationally: entry.companies.size }));
      await writeFile(verifiersFile, verifiers.map((v) => `${JSON.stringify(v)}\n`).join(''));
      await rename(`${nationalFile}.part`, nationalFile);
      await writeFile(statsFile, JSON.stringify({ records }));
    }
  }

  return {
    area: (area) => readLines<Owner>(areaFile(area)),
    national: await readLines<Owner>(nationalFile),
    verifiers: await readLines<Verifier>(verifiersFile),
    records: (JSON.parse(await readFile(statsFile, 'utf8')) as { records: number }).records,
  };
}
