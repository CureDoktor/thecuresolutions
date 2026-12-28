import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { CAPZY_SOURCE } from '@/config/capzy';
import { audit } from '@/domain/audit';
import type { CityDefinition } from '@/domain/city';
import type { Company } from '@/domain/company';
import { compareWithLive, type LiveComparison } from '@/domain/livecheck';
import { indexNationalAccountancy } from '@/domain/practices';
import { runRadar } from '@/domain/radar';
import { buildRun } from './build';
import { extractAreas } from './extract';
import { extractOwnership } from './owners';
import { filePublisher } from './publish';
import { bulkBaseUrl, latestCompaniesSnapshot, latestOwnershipSnapshot } from './sources/catalog';
import { downloadOnce } from './sources/download';
import { liveRegister } from './sources/live';

const HELP = `Partner Radar: find the accountancy practices to talk to first, from the public register.

  npm run radar -- --city liverpool
  npm run radar -- --city liverpool --city manchester
  npm run radar -- --all

  --city <slug>   A city defined in cities/<slug>.json. Repeat for several; one scan serves them all.
  --all           Every city that has been run before. This is the monthly refresh.
  --out <dir>     Where to write the published JSON (default: data/published).
  --cache <dir>   Where downloads and extracts are kept between runs (default: .cache).

The radar only reads Companies House bulk files. It contacts nobody.`;

/** The cities with a published run, from the index the publisher keeps. */
async function publishedSlugs(outDir: string): Promise<string[]> {
  const index: unknown = await readFile(resolve(outDir, 'index.json'), 'utf8').then(JSON.parse, () => []);
  return Array.isArray(index) ? index.flatMap((entry: { slug?: unknown }) => (typeof entry.slug === 'string' ? entry.slug : [])).sort() : [];
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: {
      city: { type: 'string', multiple: true },
      all: { type: 'boolean', default: false },
      out: { type: 'string', default: 'data/published' },
      cache: { type: 'string', default: '.cache' },
      help: { type: 'boolean', short: 'h', default: false },
    },
  });
  // cities/ holds every city on offer; --all refreshes only the ones somebody has chosen to run.
  const slugs = values.all ? await publishedSlugs(values.out) : (values.city ?? []);
  if (values.help || slugs.length === 0) {
    console.log(HELP);
    return;
  }
  const started = Date.now();
  const step = (message: string) => console.log(`[${((Date.now() - started) / 1000).toFixed(0).padStart(4)}s] ${message}`);

  const cities = await Promise.all(slugs.map(async (slug) => JSON.parse(await readFile(resolve('cities', `${slug}.json`), 'utf8')) as CityDefinition));
  const areas = [...new Set(cities.flatMap((c) => c.postcodeAreas))].sort();

  step('Finding the latest Companies House snapshots');
  const [companiesFile, ownershipParts] = await Promise.all([latestCompaniesSnapshot(), latestOwnershipSnapshot()]);
  const ownershipDate = ownershipParts[0]?.snapshotDate ?? '';

  step(`Companies snapshot ${companiesFile.snapshotDate}: downloading and scanning for postcode areas ${areas.join(', ')}`);
  const companiesDir = join(values.cache, `companies-${companiesFile.snapshotDate}`);
  const zip = await downloadOnce(companiesFile.url, join(companiesDir, companiesFile.fileName));
  const extract = await extractAreas(zip, companiesDir, areas);
  step(`  ${extract.stats.rows.toLocaleString('en-GB')} companies read, ${extract.stats.malformed} malformed rows skipped`);

  step(`Ownership snapshot ${ownershipDate}: downloading and scanning ${ownershipParts.length} parts`);
  const ownership = await extractOwnership({
    parts: ownershipParts,
    cacheDir: join(values.cache, `ownership-${ownershipDate}`),
    areas,
    companiesIn: extract.area,
    accountancy: extract.accountancy,
  });
  step(
    `  ${ownership.records.toLocaleString('en-GB')} ownership records read, ${ownership.verifiers.length.toLocaleString('en-GB')} identity-verification providers`,
  );

  const nationalAccountancy = indexNationalAccountancy(extract.accountancy);
  const publisher = filePublisher(values.out);

  let failed = false;
  for (const city of cities) {
    // One city's data at a time: a run over a dozen cities never holds more than the largest of them.
    const areaCompanies = (await Promise.all(city.postcodeAreas.map(extract.area))).flat();
    const inArea = new Set(areaCompanies.map((c) => c.number));
    const owners = [
      ...(await Promise.all(city.postcodeAreas.map(ownership.area))).flat(),
      // An accountancy entry inside the area already has its owners in the area's file.
      ...ownership.accountancy.filter((o) => !inArea.has(o.companyNumber)),
    ];
    step(`${city.name}: ranking ${areaCompanies.length.toLocaleString('en-GB')} companies in ${city.postcodeAreas.join(', ')}`);
    const result = runRadar({ city, asOf: companiesFile.snapshotDate, areaCompanies, nationalAccountancy, owners, verifiers: ownership.verifiers });
    const built = buildRun(result, {
      owners,
      sicLabels: extract.stats.sicLabels,
      generatedAt: new Date().toISOString(),
      sources: {
        companies: {
          snapshotDate: companiesFile.snapshotDate,
          url: `${bulkBaseUrl()}en_output.html`,
          rows: extract.stats.rows,
          malformedRows: extract.stats.malformed,
        },
        ownership: { snapshotDate: ownershipDate, url: `${bulkBaseUrl()}en_pscdata.html`, records: ownership.records },
        capzy: { url: CAPZY_SOURCE.partnerPage, readOn: CAPZY_SOURCE.readOn },
      },
    });

    const rawCompanies = new Map<string, Company>([...extract.accountancy, ...areaCompanies].map((c) => [c.number, c]));
    const verdict = audit({ summary: built.summary, details: built.details, companies: rawCompanies, owners });
    for (const c of verdict.checks) {
      console.log(
        `        ${c.failures === 0 ? 'pass' : 'FAIL'}  ${c.name}: ${c.checked.toLocaleString('en-GB')} checked${c.failures ? `, ${c.failures} failed` : ''}`,
      );
      for (const example of c.examples) console.log(`              e.g. ${example}`);
    }
    if (!verdict.passed) {
      failed = true;
      step(`${city.name}: audit failed, nothing published`);
      continue;
    }
    // With an API key, the shortlist is also held against the live register. A comparison that
    // cannot be finished is left out altogether: the run is published without it and says so.
    let live: LiveComparison | null = null;
    const key = process.env.COMPANIES_HOUSE_API_KEY;
    if (key) {
      try {
        live = await compareWithLive(
          built.details.filter((p) => p.shortlisted),
          liveRegister(key),
          built.summary.generatedAt.slice(0, 10),
        );
        const { matched, noRecord, differences } = live.summary;
        step(`${city.name}: compared with the live register: ${matched} match, ${noRecord} have no company record, ${differences.length} differ`);
        for (const d of differences) console.log(`        differs  ${d.name}: ${d.what.join(' ')}`);
      } catch (error) {
        step(
          `${city.name}: the comparison with the live register was not finished (${error instanceof Error ? error.message : 'unknown error'}); publishing without it`,
        );
      }
    }
    const checkedOn = live?.summary.checkedOn ?? '';
    const details = built.details.map((p) => {
      const found = live?.bySlug.get(p.slug);
      return found ? { ...p, live: { checkedOn, differences: found } } : p;
    });
    const run = { ...built.summary, audit: verdict, liveCheck: live?.summary ?? null };
    await publisher.publish(run, details);
    step(`${city.name}: published to ${publisher.name}`);
    for (const p of run.practices.filter((x) => x.shortlisted).slice(0, 5)) {
      console.log(`        ${String(p.rank).padStart(2)}  ${p.score.toFixed(1).padStart(5)}  ${p.name}`);
    }
  }
  if (failed) process.exitCode = 1;
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
});
