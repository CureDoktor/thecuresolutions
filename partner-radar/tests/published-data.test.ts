import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { cityIndex, practiceDetail, runSummary } from '@/domain/published';
import { filePublisher } from '@/pipeline/publish';

const PUBLISHED = join(process.cwd(), 'data', 'published');
const CITIES = join(process.cwd(), 'cities');
const readJson = async (path: string): Promise<unknown> => JSON.parse(await readFile(path, 'utf8'));
const readDossier = async (path: string) => practiceDetail.parse(JSON.parse(gunzipSync(await readFile(path)).toString('utf8')));

const index = cityIndex.parse(await readJson(join(PUBLISHED, 'index.json')));
const scratch = await mkdtemp(join(tmpdir(), 'radar-publish-'));
afterAll(() => rm(scratch, { recursive: true, force: true }));

describe('the city files', () => {
  it('each describe a city the pipeline can run, under its own file name', async () => {
    const files = (await readdir(CITIES)).filter((file) => file.endsWith('.json'));
    expect(files.length).toBeGreaterThan(60);
    const names = new Set<string>();
    for (const file of files) {
      const city = (await readJson(join(CITIES, file))) as { slug: string; name: string; postTown: string; postcodeAreas: string[] };
      expect(`${city.slug}.json`, file).toBe(file);
      expect(city.slug, file).toMatch(/^[a-z0-9-]+$/);
      expect(city.postTown, file).toBe(city.postTown.toUpperCase());
      expect(city.postcodeAreas.length, file).toBeGreaterThan(0);
      for (const area of city.postcodeAreas) expect(area, file).toMatch(/^[A-Z]{1,2}$/);
      names.add(city.name);
    }
    expect(names.size).toBe(files.length);
  });
});

describe('the published runs', () => {
  it('all fit the contract the app reads them with, and agree with the index', async () => {
    expect(index.length).toBeGreaterThan(0);
    for (const entry of index) {
      const run = runSummary.parse(await readJson(join(PUBLISHED, entry.slug, 'run.json')));
      expect(run.audit.passed, entry.slug).toBe(true);
      expect(run.city.slug).toBe(entry.slug);
      expect(run.practices[0]?.tradingName ?? null, entry.slug).toBe(entry.first);
      expect(run.practices.filter((p) => p.shortlisted).length, entry.slug).toBe(entry.shortlisted);
      // Every practice in the summary has a dossier, and the dossier is the same practice.
      const dossiers = new Set(await readdir(join(PUBLISHED, entry.slug, 'practices')));
      for (const p of run.practices) expect(dossiers.has(`${p.slug}.json.gz`), `${entry.slug}/${p.slug}`).toBe(true);
      const first = run.practices[0];
      if (first) expect((await readDossier(join(PUBLISHED, entry.slug, 'practices', `${first.slug}.json.gz`))).rank).toBe(1);
    }
  });

  it('are written back the way they were read', async () => {
    const run = runSummary.parse(await readJson(join(PUBLISHED, 'liverpool', 'run.json')));
    const details = await Promise.all(run.practices.slice(0, 3).map((p) => readDossier(join(PUBLISHED, 'liverpool', 'practices', `${p.slug}.json.gz`))));
    const publisher = filePublisher(scratch);
    await publisher.publish(run, details);
    await publisher.publish(run, details); // publishing again replaces the city's entry instead of adding one

    expect(runSummary.parse(await readJson(join(scratch, 'liverpool', 'run.json')))).toEqual(run);
    expect(await readDossier(join(scratch, 'liverpool', 'practices', `${details[0]?.slug}.json.gz`))).toEqual(details[0]);
    const written = cityIndex.parse(await readJson(join(scratch, 'index.json')));
    expect(written).toHaveLength(1);
    expect(written[0]).toMatchObject({ slug: 'liverpool', shortlisted: 20, reviewedPlaces: 20, first: run.practices[0]?.tradingName });
  });
});
