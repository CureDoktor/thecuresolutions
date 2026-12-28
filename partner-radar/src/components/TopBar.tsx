import Link from 'next/link';
import type { CityIndex, RunSummary } from '@/domain/published';
import { formatDate } from '@/app/format';
import { AccountMenu } from './team/AccountMenu';
import styles from './TopBar.module.css';

export function TopBar({ run, cities }: { run: RunSummary; cities: CityIndex }) {
  const passed = run.audit.checks.filter((c) => c.failures === 0).length;
  return (
    <header className={styles.bar}>
      <Link href={`/${run.city.slug}`} className={styles.brand}>
        Partner Radar <span className={styles.for}>for Capzy</span>
      </Link>

      <nav aria-label="City" className={styles.cities}>
        {cities.map((city) => (
          <Link key={city.slug} href={`/${city.slug}`} className={styles.city} aria-current={city.slug === run.city.slug ? 'page' : undefined}>
            {city.name}
          </Link>
        ))}
      </nav>

      <div className={styles.meta}>
        <span className={styles.snapshot}>
          Register as at <time dateTime={run.sources.companies.snapshotDate}>{formatDate(run.sources.companies.snapshotDate)}</time>
        </span>
        <Link href={`/${run.city.slug}/method#audit`} className={styles.audit}>
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M3 8.5l3.2 3L13 4.5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
          {passed} of {run.audit.checks.length} checks passed
        </Link>
        <Link href={`/${run.city.slug}/method`} className={styles.link}>
          Method
        </Link>
        <a href={`/${run.city.slug}/export.csv`} className={styles.export} download>
          Export CSV
        </a>
        <AccountMenu />
      </div>
    </header>
  );
}
