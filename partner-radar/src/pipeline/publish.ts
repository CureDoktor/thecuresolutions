import { mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cityIndex, type CityIndex, type PracticeDetail, type RunSummary } from '@/domain/published';

/** Somewhere a finished, audited run is put for the app to read. */
export interface Publisher {
  readonly name: string;
  publish(run: RunSummary, details: readonly PracticeDetail[]): Promise<void>;
}

const json = (value: unknown) => `${JSON.stringify(value, null, 1)}\n`;

/**
 * Writes a run as JSON files the app can read with no database:
 * `<dir>/<city>/run.json`, `<dir>/<city>/practices/<slug>.json` and `<dir>/index.json`.
 */
export function filePublisher(dir: string): Publisher {
  return {
    name: `files in ${dir}`,
    async publish(run, details) {
      const cityDir = join(dir, run.city.slug);
      await rm(cityDir, { recursive: true, force: true });
      await mkdir(join(cityDir, 'practices'), { recursive: true });
      await writeFile(join(cityDir, 'run.json'), json(run));
      // Practice files hold hundreds of companies each; they are written compact to keep the repository small.
      await Promise.all(details.map((d) => writeFile(join(cityDir, 'practices', `${d.slug}.json`), `${JSON.stringify(d)}\n`)));

      const indexPath = join(dir, 'index.json');
      const existing: CityIndex = await readFile(indexPath, 'utf8').then(
        (text) => cityIndex.parse(JSON.parse(text)),
        () => [],
      );
      const entry = {
        slug: run.city.slug,
        name: run.city.name,
        snapshotDate: run.sources.companies.snapshotDate,
        generatedAt: run.generatedAt,
        shortlisted: run.practices.filter((p) => p.shortlisted).length,
      };
      const next = [...existing.filter((c) => c.slug !== entry.slug), entry].sort((a, b) => a.name.localeCompare(b.name));
      await writeFile(indexPath, json(next));
    },
  };
}
