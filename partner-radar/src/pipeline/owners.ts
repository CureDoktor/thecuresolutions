import { createWriteStream } from 'node:fs';
import { mkdir, rename, stat } from 'node:fs/promises';
import { join } from 'node:path';
import type { Owner, Verifier } from '@/domain/ownership';
import { readLines } from './extract';
import type { BulkFile } from './sources/catalog';
import { downloadOnce } from './sources/download';
import { readOwnershipPart } from './sources/ownership';

export interface OwnershipExtract {
  /** PSC records of the companies asked for. */
  owners: Owner[];
  /** Every identity-verification provider in the UK, with how many companies' owners it verified. */
  verifiers: Verifier[];
  records: number;
}

/**
 * Reads the whole PSC snapshot (33 parts, about 13 million records) once and keeps the
 * owners of the companies asked for plus a national tally of identity verifiers.
 * Cached per snapshot date and key, like the company extract.
 */
export async function extractOwnership(
  parts: readonly BulkFile[],
  cacheDir: string,
  cacheKey: string,
  wanted: ReadonlySet<string>,
  onProgress: (done: number, total: number) => void = () => {},
): Promise<OwnershipExtract> {
  const ownersFile = join(cacheDir, `owners-${cacheKey}.ndjson`);
  const verifiersFile = join(cacheDir, `verifiers-${cacheKey}.ndjson`);

  if (!(await exists(ownersFile)) || !(await exists(verifiersFile))) {
    await mkdir(cacheDir, { recursive: true });
    const ownersOut = createWriteStream(`${ownersFile}.part`);
    const tally = new Map<string, { bodies: Set<string>; companies: Set<string> }>();
    let records = 0;
    let done = 0;
    // Downloads run a few at a time; parsing is single-threaded either way.
    const queue = [...parts];
    const worker = async () => {
      for (let part = queue.shift(); part; part = queue.shift()) {
        const zip = await downloadOnce(part.url, join(cacheDir, 'parts', part.fileName));
        // Not `records += await …`: that reads `records` before waiting and loses other workers' counts.
        const read = await readOwnershipPart(zip, wanted, {
          owner: (owner) => ownersOut.write(`${JSON.stringify(owner)}\n`),
          verified: (companyNumber, v) => {
            const entry = tally.get(v.provider) ?? { bodies: new Set<string>(), companies: new Set<string>() };
            for (const body of v.supervisoryBodies) entry.bodies.add(body);
            entry.companies.add(companyNumber);
            tally.set(v.provider, entry);
          },
        });
        records += read;
        onProgress(++done, parts.length);
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
    await new Promise<void>((resolve, reject) => ownersOut.end((error?: Error | null) => (error ? reject(error) : resolve())));

    const verifiersOut = createWriteStream(`${verifiersFile}.part`);
    verifiersOut.write(`${JSON.stringify({ records })}\n`);
    for (const [provider, entry] of [...tally].sort((a, b) => a[0].localeCompare(b[0]))) {
      const verifier: Verifier = { provider, supervisoryBodies: [...entry.bodies].sort(), companiesNationally: entry.companies.size };
      verifiersOut.write(`${JSON.stringify(verifier)}\n`);
    }
    await new Promise<void>((resolve, reject) => verifiersOut.end((error?: Error | null) => (error ? reject(error) : resolve())));
    await rename(`${ownersFile}.part`, ownersFile);
    await rename(`${verifiersFile}.part`, verifiersFile);
  }

  const [owners, verifierLines] = await Promise.all([readLines<Owner>(ownersFile), readLines<Verifier | { records: number }>(verifiersFile)]);
  const [header, ...verifiers] = verifierLines;
  return { owners, verifiers: verifiers as Verifier[], records: header && 'records' in header ? header.records : 0 };
}

const exists = (path: string) =>
  stat(path).then(
    () => true,
    () => false,
  );
