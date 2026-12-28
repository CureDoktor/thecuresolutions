import { notFound, redirect } from 'next/navigation';
import { listCities } from '@/server/repository';

/** The app has no home of its own: it opens on the first city that has been run. */
export default async function Home() {
  const cities = await listCities();
  const first = cities.find((c) => c.slug === 'liverpool') ?? cities[0];
  if (!first) notFound();
  redirect(`/${first.slug}`);
}
