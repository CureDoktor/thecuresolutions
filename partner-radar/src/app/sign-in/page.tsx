import type { Metadata } from 'next';
import { Suspense } from 'react';
import { SignInForm } from './SignInForm';
import styles from './page.module.css';

export const metadata: Metadata = { title: 'Sign in' };

export default function SignInPage() {
  return (
    <main className={styles.page}>
      <div className={styles.intro}>
        <h1>Sign in to Partner Radar</h1>
        <p>The list is open to read. Signing in lets you record where your team has got to with each practice.</p>
      </div>
      <Suspense fallback={<div className={styles.card} aria-busy="true" />}>
        <SignInForm />
      </Suspense>
    </main>
  );
}
