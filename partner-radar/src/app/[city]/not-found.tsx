import styles from '../not-found.module.css';

/** Shown in the pane, beside the list, when a practice is not in this city's latest run. */
export default function PracticeNotFound() {
  return (
    <div className={styles.page} data-view="detail">
      <h1>Not on this list</h1>
      <p>That practice is not in the latest run for this city. It may have dropped out when the register was last read. Pick one from the list.</p>
    </div>
  );
}
