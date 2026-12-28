import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CAPZY_SOURCE } from '@/config/capzy';
import { audit } from '@/domain/audit';
import type { CityDefinition } from '@/domain/city';
import type { Company } from '@/domain/company';
import { indexNationalAccountancy } from '@/domain/practices';
import { runRadar } from '@/domain/radar';
import { buildRun } from './build';
import { extractAreas } from './extract';
import { extractOwnership } from './owners';
import { filePublisher, type Publisher } from './publish';
import { bulkBaseUrl, latestCompaniesSnapshot, latestOwnershipSnapshot } from './sources/catalog';
import { downloadOnce } from './sources/download';
import { supabasePublisher } from './supabase';

const HELP = `Partner Radar: find the accountancy practices to talk to first, from the public register.

  npm run radar -- --city liverpool
  npm run radar -- --city liverpool --city manchester --supabase

  --city <slug>   A city defined in cities/<slug>.json. Repeat for several; one scan serves them all.
  --out <dir>     Where to write the published JSON (default: data/published).
  --cache <dir>   Where downloads and extracts are kept between runs (default: .cache).
  --supabase      Also publish to Supabase (needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY).

The radar only reads Companies House bulk files. It contacts nobody.`;

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      city: { type: 'string', multiple: true },
      out: { type: 'string', default: 'data/published' },
      cache: { type: 'string', default: '.cache' },
      supabase: { type: 'boolean', default: false },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  if (values.help || !values.city?.length) {
    console.log(HELP);
    return;
  }
  const started = Date.now();
  const step = (message: string) => console.log(`[${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s] ${message}`);

  const cities = await Promise.all(
    values.city.map(async (slug) => JSON.parse(await readFile(resolve('cities', `${slug}.json`), 'utf8')) as CityDefinition),
  );
  const areas = [...new Set(cities.flatMap((c) => c.postcodeAreas))].sort();
  const areaKey = areas.join('-');

  step('Finding the latest Companies House snapshots');
  const [companiesFile, ownershipParts] = await Promise.all([latestCompaniesSnapshot(), latestOwnershipSnapshot()]);
  const ownershipDate = ownershipParts[0]?.snapshotDate ?? '';

  step(`Companies snapshot ${companiesFile.snapshotDate}: downloading and scanning for postcode areas ${areas.join(', ')}`);
  const companiesDir = join(values.cache, `companies-${companiesFile.snapshotDate}`);
  const zip = await downloadOnce(companiesFile.url, join(companiesDir, companiesFile.fileName));
  const extract = await extractAreas(zip, companiesDir, areas);
  step(`  ${extract.stats.rows.toLocaleString('en-GB')} companies read, ${extract.areaCompanies.length.toLocaleString('en-GB')} in these areas, ${extract.stats.malformed} malformed rows skipped`);

  step(`Ownership snapshot ${ownershipDate}: downloading and scanning ${ownershipParts.length} parts`);
  const wanted = new Set([...extract.areaCompanies, ...extract.accountancy].map((c) => c.number));
  const ownership = await extractOwnership(ownershipParts, join(values.cache, `ownership-${ownershipDate}`), areaKey, wanted);
  step(`  ${ownership.records.toLocaleString('en-GB')} ownership records read, ${ownership.owners.length.toLocaleString('en-GB')} kept, ${ownership.verifiers.length.toLocaleString('en-GB')} identity-verification providers`);

  const nationalAccountancy = indexNationalAccountancy(extract.accountancy);
  const rawCompanies = new Map<string, Company>([...extract.accountancy, ...extract.areaCompanies].map((c) => [c.number, c]));
  const publishers: Publisher[] = [filePublisher(values.out), ...(values.supabase ? [supabasePublisher()] : [])];

  let failed = false;
  for (const city of cities) {
    step(`${city.name}: ranking`);
    const result = runRadar({
      city,
      asOf: companiesFile.snapshotDate,
      areaCompanies: extract.areaCompanies,
      nationalAccountancy,
      owners: ownership.owners,
      verifiers: ownership.verifiers,
    });
    const built = buildRun(result, {
      owners: ownership.owners,
      sicLabels: extract.stats.sicLabels,
      generatedAt: new Date().toISOString(),
      sources: {
        companies: { snapshotDate: companiesFile.snapshotDate, url: `${bulkBaseUrl()}en_output.html`, rows: extract.stats.rows, malformedRows: extract.stats.malformed },
        ownership: { snapshotDate: ownershipDate, url: `${bulkBaseUrl()}en_pscdata.html`, records: ownership.records },
        capzy: { url: CAPZY_SOURCE.partnerPage, readOn: CAPZY_SOURCE.readOn },
      },
    });

    const verdict = audit({ summary: built.summary, details: built.details, companies: rawCompanies, owners: ownership.owners });
    for (const c of verdict.checks) {
      console.log(`        ${c.failures === 0 ? 'pass' : 'FAIL'}  ${c.name}: ${c.checked.toLocaleString('en-GB')} checked${c.failures ? `, ${c.failures} failed` : ''}`);
      for (const example of c.examples) console.log(`              e.g. ${example}`);
    }
    if (!verdict.passed) {
      failed = true;
      step(`${city.name}: audit failed, nothing published`);
      continue;
    }
    const run = { ...built.summary, audit: verdict };
    for (const publisher of publishers) {
      await publisher.publish(run, built.details);
      step(`${city.name}: published to ${publisher.name}`);
    }
    for (const p of run.practices.filter((x) => x.shortlisted)) {
      console.log(`        ${String(p.rank).padStart(2)}  ${p.score.toFixed(1).padStart(5)}  ${p.name}`);
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
