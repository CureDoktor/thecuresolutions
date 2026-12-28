import type { PracticeSummary, RunSummary } from '@/domain/published';
import { count } from '@/app/format';
import { RowLink } from './RowLink';
import { StageChip } from './team/StageChip';
import styles from './PracticeList.module.css';

export function PracticeList({ run }: { run: RunSummary }) {
  const shortlist = run.practices.filter((p) => p.shortlisted);
  const bench = run.practices.filter((p) => !p.shortlisted);
  return (
    <nav className={styles.list} aria-label={`Practices in ${run.city.name}`}>
      <div className={styles.head} aria-hidden="true">
        <span>#</span>
        <span>Practice</span>
        <span className={styles.num} title="Active companies in an industry Capzy publishes">
          Fit
        </span>
        <span className={styles.num} title="Active companies with a charge outstanding">
          Borrowing
        </span>
        <span className={styles.num}>Score</span>
      </div>

      <ol className={styles.rows}>
        {shortlist.map((p) => (
          <Row key={p.slug} city={run.city.slug} practice={p} closeCallBelow={run.model.stability.closeCallBelow} />
        ))}
      </ol>

      {bench.length > 0 && (
        <>
          <h2 className={styles.divider}>On the bench: next {bench.length}</h2>
          <ol className={styles.rows} start={shortlist.length + 1}>
            {bench.map((p) => (
              <Row key={p.slug} city={run.city.slug} practice={p} closeCallBelow={run.model.stability.closeCallBelow} />
            ))}
          </ol>
        </>
      )}
    </nav>
  );
}

function Row({ city, practice: p, closeCallBelow }: { city: string; practice: PracticeSummary; closeCallBelow: number }) {
  const meta = [p.district, p.supervisedBy.join(' and ') || null, count(p.book.active, 'company', 'companies')].filter(Boolean).join(' · ');
  return (
    <li>
      <RowLink href={`/${city}/${p.slug}`} slug={p.slug} className={styles.row}>
        <span className={styles.rank}>{p.rank}</span>
        <span className={styles.who}>
          <span className={styles.name}>{p.tradingName}</span>
          <span className={styles.meta}>
            <span className={styles.metaText}>{meta}</span>
            {p.shortlisted && p.stability < closeCallBelow && <span className={styles.close}>Close call</span>}
            {p.book.links.address > 0 && p.book.links.verified + p.book.links.named === 0 && (
              <span className={styles.close} title="No company in this book states a link to the practice. All are read from a shared address.">
                Address only
              </span>
            )}
            <StageChip city={city} practiceKey={p.key} />
          </span>
        </span>
        <span className={styles.num}>
          <span className="visually-hidden">Fit: </span>
          {p.book.fit}
        </span>
        <span className={styles.num}>
          <span className="visually-hidden">Borrowing: </span>
          {p.book.borrowing}
        </span>
        <span className={styles.score}>
          <span className="visually-hidden">Score: </span>
          {p.score.toFixed(1)}
        </span>
      </RowLink>
    </li>
  );
}
