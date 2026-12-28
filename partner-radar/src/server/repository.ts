import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheLife } from 'next/cache';
import { cityIndex, practiceDetail, runSummary, type CityIndex, type PracticeDetail, type RunSummary } from '@/domain/published';

/**
 * Where the app reads published runs from: the audited JSON the pipeline writes into
 * `data/published`. A run changes only when the pipeline is run and its output
 * committed, so every version of the list is in the repository's history. Everything
 * is validated on the way in, so the pages can trust what they render.
 */
const DATA_DIR = join(process.cwd(), 'data', 'published');
const SAFE_SEGMENT = /^[a-z0-9-]+$/;

const readJson = (...segments: string[]): Promise<unknown> =>
  readFile(join(DATA_DIR, ...segments), 'utf8').then(
    (text) => JSON.parse(text) as unknown,
    () => null,
  );

export async function listCities(): Promise<CityIndex> {
  'use cache';
  cacheLife('max');
  return cityIndex.parse((await readJson('index.json')) ?? []);
}

export async function getRun(city: string): Promise<RunSummary | null> {
  'use cache';
  cacheLife('max');
  if (!SAFE_SEGMENT.test(city)) return null;
  const raw = await readJson(city, 'run.json');
  return raw === null ? null : runSummary.parse(raw);
}

export async function getPractice(city: string, slug: string): Promise<PracticeDetail | null> {
  'use cache';
  cacheLife('max');
  if (!SAFE_SEGMENT.test(city) || !SAFE_SEGMENT.test(slug)) return null;
  const raw = await readJson(city, 'practices', `${slug}.json`);
  return raw === null ? null : practiceDetail.parse(raw);
}
