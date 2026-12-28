import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gunzipSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { parseCity } from '@/domain/city';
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
    // The same reading the pipeline and the app give them.
    const cities = await Promise.all(files.map(async (file) => parseCity(await readJson(join(CITIES, file)), file)));
    expect(new Set(cities.map((city) => city.name)).size).toBe(files.length);
  });

  it('are refused, with the reason, when they are not a city', () => {
    const york = { slug: 'york', name: 'York', postTown: 'YORK', postcodeAreas: ['YO'] };
    expect(parseCity(york, 'york.json')).toEqual(york);
    expect(() => parseCity({ ...york, slug: '../york' }, 'york.json')).toThrow('lower-case letters, digits and hyphens');
    expect(() => parseCity({ ...york, postcodeAreas: [] }, 'york.json')).toThrow('york.json is not a city');
    expect(() => parseCity({ ...york, postTown: 'York' }, 'york.json')).toThrow('a post town in capitals');
    // A setting spelt wrongly is an error, not something quietly left out of the run.
    expect(() => parseCity({ ...york, excludeDistrict: ['YO90'] }, 'york.json')).toThrow('excludeDistrict');
    expect(() => parseCity({ ...york, review: { snapshot: '28/12/2026', checkedOn: '2026-12-28', places: 5 } }, 'york.json')).toThrow('YYYY-MM-DD');
    expect(() => parseCity(york, 'leeds.json')).toThrow('must be named after its slug');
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
    const reviewed = Math.max(run.city.review?.places ?? 0, run.liveCheck?.places ?? 0);
    expect(written[0]).toMatchObject({
      slug: 'liverpool',
      shortlisted: run.practices.filter((p) => p.shortlisted).length,
      reviewedPlaces: reviewed,
      reviewedNoRecord: run.practices.slice(0, reviewed).filter((p) => !p.hasCompanyRecord).length,
      first: run.practices[0]?.tradingName,
    });
  });
});
