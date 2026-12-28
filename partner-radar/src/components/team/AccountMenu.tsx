'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { team, useTeam } from '@/team';
import styles from './AccountMenu.module.css';

/** Who is signed in, in the top bar. Renders nothing when no team database is configured. */
export function AccountMenu() {
  const { status, me, email } = useTeam();
  const pathname = usePathname();
  if (status === 'off' || status === 'loading') return null;
  if (status === 'signed-out') {
    return (
      <Link href={`/sign-in?next=${encodeURIComponent(pathname)}`} className={styles.signIn}>
        Sign in
      </Link>
    );
  }
  return (
    <span className={styles.account}>
      <span className={styles.name} title={email ?? undefined}>
        {me?.name ?? email}
      </span>
      <button type="button" className={styles.signOut} onClick={() => void team.signOut()}>
        Sign out
      </button>
    </span>
  );
}
