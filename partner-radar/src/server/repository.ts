import 'server-only';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheLife, cacheTag } from 'next/cache';
import { createClient } from '@supabase/supabase-js';
import { cityIndex, practiceDetail, runSummary, type CityIndex, type PracticeDetail, type RunSummary } from '@/domain/published';

/**
 * Where the app reads published runs from. Two sources, one contract: Supabase when it
 * is configured, the JSON files in the repository otherwise. Everything is validated on
 * the way in, so the pages can trust what they render.
 */
interface Source {
  cities(): Promise<unknown>;
  run(city: string): Promise<unknown>;
  practice(city: string, slug: string): Promise<unknown>;
}

const DATA_DIR = join(process.cwd(), 'data', 'published');
const SAFE_SEGMENT = /^[a-z0-9-]+$/;

const readJson = (...segments: string[]): Promise<unknown> =>
  readFile(join(DATA_DIR, ...segments), 'utf8').then((text) => JSON.parse(text) as unknown, () => null);

const files: Source = {
  cities: () => readJson('index.json'),
  run: (city) => readJson(city, 'run.json'),
  practice: (city, slug) => readJson(city, 'practices', `${slug}.json`),
};

function supabase(url: string, key: string): Source {
  const db = createClient(url, key, { auth: { persistSession: false } });
  return {
    async cities() {
      const { data, error } = await db.from('radar_runs').select('city_slug, city_name, snapshot_date, generated_at, summary->practices').order('city_name');
      if (error) throw new Error(`Supabase: ${error.message}`);
      return data.map((row) => ({
        slug: row.city_slug,
        name: row.city_name,
        snapshotDate: row.snapshot_date,
        generatedAt: row.generated_at,
        shortlisted: (row.practices as { shortlisted: boolean }[]).filter((p) => p.shortlisted).length,
      }));
    },
    async run(city) {
      const { data, error } = await db.from('radar_runs').select('summary').eq('city_slug', city).maybeSingle();
      if (error) throw new Error(`Supabase: ${error.message}`);
      return data?.summary ?? null;
    },
    async practice(city, slug) {
      const { data, error } = await db.from('radar_practices').select('detail').eq('city_slug', city).eq('slug', slug).maybeSingle();
      if (error) throw new Error(`Supabase: ${error.message}`);
      return data?.detail ?? null;
    },
  };
}

function source(): Source {
  const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
  return url && key ? supabase(url, key) : files;
}

/** Cache tag for everything published about one city; the revalidate endpoint clears it after a run. */
export const cityTag = (city: string) => `radar:${city}`;
export const CITIES_TAG = 'radar:cities';

export async function listCities(): Promise<CityIndex> {
  'use cache';
  cacheLife('hours');
  cacheTag(CITIES_TAG);
  return cityIndex.parse((await source().cities()) ?? []);
}

export async function getRun(city: string): Promise<RunSummary | null> {
  'use cache';
  cacheLife('hours');
  cacheTag(cityTag(city));
  if (!SAFE_SEGMENT.test(city)) return null;
  const raw = await source().run(city);
  return raw === null ? null : runSummary.parse(raw);
}

export async function getPractice(city: string, slug: string): Promise<PracticeDetail | null> {
  'use cache';
  cacheLife('hours');
  cacheTag(cityTag(city));
  if (!SAFE_SEGMENT.test(city) || !SAFE_SEGMENT.test(slug)) return null;
  const raw = await source().practice(city, slug);
  return raw === null ? null : practiceDetail.parse(raw);
}
