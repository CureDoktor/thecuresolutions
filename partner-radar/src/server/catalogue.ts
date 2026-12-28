import 'server-only';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheLife } from 'next/cache';
import { z } from 'zod';

const CITIES_DIR = join(process.cwd(), 'cities');

const cityFile = z.object({
  slug: z.string().regex(/^[a-z0-9-]+$/),
  name: z.string().min(1),
  postTown: z.string().min(1),
  postcodeAreas: z.array(z.string().regex(/^[A-Z]{1,2}$/)).min(1),
});

export type CatalogueCity = z.infer<typeof cityFile>;

/** Every city described in `cities/`: the ones that have been run, and the ones that could be. */
export async function listCatalogue(): Promise<CatalogueCity[]> {
  'use cache';
  cacheLife('max');
  const files = (await readdir(CITIES_DIR).catch(() => [])).filter((file) => file.endsWith('.json')).sort();
  const cities = await Promise.all(files.map(async (file) => cityFile.parse(JSON.parse(await readFile(join(CITIES_DIR, file), 'utf8')))));
  return cities.sort((a, b) => a.name.localeCompare(b.name));
}
