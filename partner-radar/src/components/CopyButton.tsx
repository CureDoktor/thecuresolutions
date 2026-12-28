'use client';

import { useEffect, useRef, useState } from 'react';
import styles from './CopyButton.module.css';

/** Copies text to the clipboard and says so. Nothing is ever sent anywhere: the team sends it themselves. */
export function CopyButton({ text, label = 'Copy' }: { text: string; label?: string }) {
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      copyWithSelection(text);
    }
    setCopied(true);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setCopied(false), 2000);
  }

  return (
    <button type="button" className={styles.button} data-copied={copied || undefined} onClick={copy}>
      <span className={styles.idle} aria-hidden={copied}>
        {label}
      </span>
      <span className={styles.done} aria-hidden={!copied}>
        Copied
      </span>
      <span role="status" className="visually-hidden">
        {copied ? 'Copied to the clipboard' : ''}
      </span>
    </button>
  );
}

/** For browsers that refuse the clipboard API outside a secure context. */
function copyWithSelection(text: string) {
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.style.position = 'fixed';
  area.style.opacity = '0';
  document.body.append(area);
  area.select();
  document.execCommand('copy');
  area.remove();
}
