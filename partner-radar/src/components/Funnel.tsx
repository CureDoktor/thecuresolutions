import type { RunSummary } from '@/domain/published';
import { formatNumber } from '@/app/format';
import styles from './Funnel.module.css';

/** How five and a half million register rows become a list of twenty. */
export function Funnel({ run }: { run: RunSummary }) {
  const steps = [
    { value: run.sources.companies.rows, label: 'live companies on the UK register' },
    { value: run.funnel.cityCompanies, label: `registered in ${run.city.name}` },
    { value: run.funnel.practices, label: 'accountancy practices found' },
    { value: run.funnel.practicesWithBook, label: 'with companies tied to them' },
    { value: run.practices.filter((p) => p.shortlisted).length, label: 'to talk to first' },
  ];
  return (
    <ol className={styles.funnel}>
      {steps.map((step) => (
        <li key={step.label} className={styles.step}>
          <span className={styles.value}>{formatNumber(step.value)}</span>
          <span className={styles.label}>{step.label}</span>
        </li>
      ))}
    </ol>
  );
}
