import Link from 'next/link';
import styles from './not-found.module.css';

export default function NotFound() {
  return (
    <main className={styles.page}>
      <h1>Nothing here</h1>
      <p>That city or practice is not in the latest run. It may have dropped out of the list when the register was last read.</p>
      <Link href="/">Go to the list</Link>
    </main>
  );
}
