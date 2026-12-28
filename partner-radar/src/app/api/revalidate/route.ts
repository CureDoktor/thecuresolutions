import { timingSafeEqual } from 'node:crypto';
import { revalidateTag } from 'next/cache';
import { CITIES_TAG, cityTag } from '@/server/repository';

/**
 * Lets a pipeline run refresh the app at once instead of waiting for the hourly cache.
 * POST /api/revalidate?city=liverpool with `Authorization: Bearer <RADAR_REVALIDATE_SECRET>`.
 */
export async function POST(request: Request) {
  const secret = process.env.RADAR_REVALIDATE_SECRET;
  const given = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  if (!secret || !sameSecret(given, secret)) return Response.json({ error: 'Unauthorised' }, { status: 401 });

  const city = new URL(request.url).searchParams.get('city');
  if (!city || !/^[a-z0-9-]+$/.test(city)) return Response.json({ error: 'Pass ?city=<slug>' }, { status: 400 });

  revalidateTag(cityTag(city), 'max');
  revalidateTag(CITIES_TAG, 'max');
  return Response.json({ revalidated: city });
}

function sameSecret(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}
