import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { gunzip } from 'node:zlib';
import { cacheLife } from 'next/cache';
import { cityIndex, practiceDetail, runSummary, type CityIndex, type PracticeDetail, type RunSummary } from '@/domain/published';

/**
 * Where the app reads published runs from: the audited files the pipeline writes into
 * `data/published`. A run changes only when the pipeline is run and its output
 * committed, so every version of the list is in the repository's history. Everything
 * is validated on the way in, so the pages can trust what they render.
 */
const DATA_DIR = join(process.cwd(), 'data', 'published');
const SAFE_SEGMENT = /^[a-z0-9-]+$/;
const decompress = promisify(gunzip);

/** Reads a published file, plain or gzipped. Null when it does not exist. */
async function readJson(...segments: string[]): Promise<unknown> {
  const path = join(DATA_DIR, ...segments);
  const bytes = await readFile(path).catch(() => null);
  if (bytes === null) return null;
  const text = path.endsWith('.gz') ? await decompress(bytes) : bytes;
  return JSON.parse(text.toString('utf8')) as unknown;
}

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
  const raw = await readJson(city, 'practices', `${slug}.json.gz`);
  return raw === null ? null : practiceDetail.parse(raw);
}
