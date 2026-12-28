import styles from './Skeleton.module.css';

/** Placeholder shown while a pane's content streams in. Shaped like what replaces it, so nothing jumps. */
export function PaneSkeleton() {
  return (
    <div className={styles.pane} aria-busy="true" aria-label="Loading">
      <div className={styles.title} />
      <div className={styles.line} style={{ width: '46%' }} />
      <div className={styles.block} />
      <div className={styles.line} style={{ width: '82%' }} />
      <div className={styles.line} style={{ width: '74%' }} />
      <div className={styles.line} style={{ width: '60%' }} />
    </div>
  );
}

export function ListSkeleton() {
  return (
    <div className={styles.list} aria-busy="true" aria-label="Loading the list">
      {Array.from({ length: 12 }, (_, i) => (
        <div key={i} className={styles.row} />
      ))}
    </div>
  );
}
