import 'server-only';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { cacheLife } from 'next/cache';
import { parseCity, type CityDefinition } from '@/domain/city';

const CITIES_DIR = join(process.cwd(), 'cities');

export type CatalogueCity = Pick<CityDefinition, 'slug' | 'name' | 'postTown' | 'postcodeAreas'>;

/** Every city described in `cities/`: the ones that have been run, and the ones that could be. */
export async function listCatalogue(): Promise<CatalogueCity[]> {
  'use cache';
  cacheLife('max');
  const files = (await readdir(CITIES_DIR).catch(() => [])).filter((file) => file.endsWith('.json')).sort();
  const cities = await Promise.all(files.map(async (file) => parseCity(JSON.parse(await readFile(join(CITIES_DIR, file), 'utf8')), file)));
  return cities.map(({ slug, name, postTown, postcodeAreas }) => ({ slug, name, postTown, postcodeAreas })).sort((a, b) => a.name.localeCompare(b.name));
}
