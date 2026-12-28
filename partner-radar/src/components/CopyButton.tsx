'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './CopyButton.module.css';

/** Copies text to the clipboard and says so. Nothing is ever sent anywhere: the team sends it themselves. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [outcome, setOutcome] = useState<'copied' | 'failed' | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    const copied = await navigator.clipboard.writeText(text).then(
      () => true,
      () => copyWithSelection(text),
    );
    setOutcome(copied ? 'copied' : 'failed');
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setOutcome(null), 2000);
  }

  // It says "Copied" only when the browser confirmed it; otherwise the text is still on the page to select by hand.
  return (
    <button type="button" className={styles.button} data-copied={outcome !== null || undefined} onClick={copy}>
      <span className={styles.idle} aria-hidden={outcome !== null}>
        {label}
      </span>
      <span className={styles.done} aria-hidden={outcome === null}>
        {outcome === 'failed' ? 'Not copied' : 'Copied'}
      </span>
      <span role="status" className="visually-hidden">
        {outcome === 'copied' ? 'Copied to the clipboard' : outcome === 'failed' ? 'Could not copy. Select the text and copy it yourself.' : ''}
      </span>
    </button>
  );
}

/** For browsers that refuse the clipboard API outside a secure context. Says whether the browser took the copy. */
function copyWithSelection(text: string): boolean {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  let copied = false;
  try {
    copied = document.execCommand('copy');
  } catch {
    copied = false;
  }
  area.remove();
  return copied;
}
