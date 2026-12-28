'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { team, useTeam } from '@/team';
import styles from './page.module.css';

/** Only ever send people back to a page on this site. */
function safePath(next: string | null): string {
  return next && next.startsWith('/') && !next.startsWith('//') && !next.includes('\\') ? next : '/';
}

export function SignInForm() {
  const { status } = useTeam();
  const router = useRouter();
  const next = safePath(useSearchParams().get('next'));
  const nameId = useId();
  const passwordId = useId();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  const signedIn = status === 'ready' || status === 'not-member';
  useEffect(() => {
    if (signedIn) router.replace(next);
  }, [signedIn, next, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setBusy(true);
    setProblem(null);
    try {
      await team.signIn(String(form.get('name')), String(form.get('password')));
    } catch (error) {
      setProblem(error instanceof Error ? error.message : 'Something went wrong. Try again.');
      setBusy(false);
    }
  }

  if (status === 'off') {
    return (
      <div className={styles.card}>
        <p>Team tracking is not set up for this site, so there is nothing to sign in to.</p>
        <Link href="/">Go to the list</Link>
      </div>
    );
  }

  return (
    <form className={styles.card} onSubmit={submit}>
      <div className={styles.field}>
        <label htmlFor={nameId}>Email or username</label>
        <input id={nameId} name="name" type="text" autoComplete="username" autoCapitalize="none" autoCorrect="off" spellCheck={false} required />
      </div>
      <div className={styles.field}>
        <label htmlFor={passwordId}>Password</label>
        <input id={passwordId} name="password" type="password" autoComplete="current-password" required />
      </div>
      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}
      <button type="submit" className={styles.submit} disabled={busy || signedIn}>
        {busy || signedIn ? 'Signing in' : 'Sign in'}
      </button>
      <p className={styles.help}>Accounts are created by whoever looks after Partner Radar. There is no sign-up.</p>
      <Link href={next} className={styles.back}>
        Back to the list
      </Link>
    </form>
  );
}
