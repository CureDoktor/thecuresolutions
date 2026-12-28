import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { cityIndex, type CityIndex, type PracticeDetail, type RunSummary } from '@/domain/published';

const cityEntry = cityIndex.element;

/** Somewhere a finished, audited run is put for the app to read. */
export interface Publisher {
  readonly name: string;
  publish(run: RunSummary, details: readonly PracticeDetail[]): Promise<void>;
}

const compress = promisify(gzip);
const json = (value: unknown) => `${JSON.stringify(value, null, 1)}\n`;

/**
 * Writes a run as files the app can read with no database: `<dir>/<city>/run.json`,
 * `<dir>/<city>/practices/<slug>.json.gz` and `<dir>/index.json`.
 *
 * The summary stays plain JSON, so a change to a city's list shows up in a diff. The
 * dossiers hold hundreds of companies each and are gzipped: a dozen cities would
 * otherwise add tens of megabytes to the repository on every monthly run.
 */
export function filePublisher(dir: string): Publisher {
  return {
    name: `files in ${dir}`,
    async publish(run, details) {
      const cityDir = join(dir, run.city.slug);
      await rm(cityDir, { recursive: true, force: true });
      await mkdir(join(cityDir, 'practices'), { recursive: true });
      await writeFile(join(cityDir, 'run.json'), json(run));
      await Promise.all(details.map(async (d) => writeFile(join(cityDir, 'practices', `${d.slug}.json.gz`), await compress(JSON.stringify(d)))));

      const indexPath = join(dir, 'index.json');
      // Entries written by an older version of the contract are dropped; publishing that city again restores it.
      const existing: CityIndex = await readFile(indexPath, 'utf8').then(
        (text) => (JSON.parse(text) as unknown[]).flatMap((item) => cityEntry.safeParse(item).data ?? []),
        () => [],
      );
      const reviewedPlaces = Math.max(run.city.review?.places ?? 0, run.liveCheck?.places ?? 0);
      const entry = {
        slug: run.city.slug,
        name: run.city.name,
        snapshotDate: run.sources.companies.snapshotDate,
        generatedAt: run.generatedAt,
        shortlisted: run.practices.filter((p) => p.shortlisted).length,
        companies: run.funnel.cityCompanies,
        practices: run.funnel.practices,
        first: run.practices[0]?.tradingName ?? null,
        reviewedPlaces,
        reviewedNoRecord: run.practices.slice(0, reviewedPlaces).filter((p) => !p.hasCompanyRecord).length,
      };
      const next = [...existing.filter((c) => c.slug !== entry.slug), entry].sort((a, b) => a.name.localeCompare(b.name));
      await writeFile(indexPath, json(next));
    },
  };
}
