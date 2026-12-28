import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { PaneScroll } from '@/components/PaneScroll';
import { PracticeList } from '@/components/PracticeList';
import { ListSkeleton } from '@/components/Skeleton';
import { TopBar } from '@/components/TopBar';
import { getRun, listCities } from '@/server/repository';
import styles from './layout.module.css';

export async function generateStaticParams() {
  const cities = await listCities();
  return cities.map((city) => ({ city: city.slug }));
}

export async function generateMetadata({ params }: LayoutProps<'/[city]'>): Promise<Metadata> {
  const run = await getRun((await params).city);
  return run ? { title: { default: `${run.city.name} · Partner Radar`, template: `%s · ${run.city.name} · Partner Radar` } } : {};
}

type Params = LayoutProps<'/[city]'>['params'];

/**
 * The working frame: the ranked list stays put on the left while the pane beside it
 * changes. The frame itself reads nothing from the URL, so it is shared by every link
 * and appears at once; the parts that depend on the city stream into it.
 */
export default function CityLayout({ children, params }: LayoutProps<'/[city]'>) {
  return (
    <div className={styles.app}>
      <Suspense fallback={<div className={styles.barPlaceholder} />}>
        <Bar params={params} />
      </Suspense>
      <div className={styles.body}>
        <aside className={styles.side}>
          <Suspense fallback={<ListSkeleton />}>
            <List params={params} />
          </Suspense>
        </aside>
        <main className={styles.pane} id="pane">
          {children}
        </main>
        <PaneScroll paneId="pane" />
      </div>
    </div>
  );
}

async function Bar({ params }: { params: Params }) {
  const [run, cities] = await Promise.all([getRun((await params).city), listCities()]);
  if (!run) notFound();
  return <TopBar run={run} cities={cities} />;
}

async function List({ params }: { params: Params }) {
  const run = await getRun((await params).city);
  return run ? <PracticeList run={run} /> : null;
}
