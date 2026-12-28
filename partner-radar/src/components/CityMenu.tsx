'use client';

import Link from 'next/link';
import { useEffect, useId, useRef, useState } from 'react';
import styles from './CityMenu.module.css';

/** Switches city from the top bar: a button that opens the list of cities with a published run. */
export function CityMenu({ cities, current }: { cities: { slug: string; name: string }[]; current: string }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();
  const currentName = cities.find((c) => c.slug === current)?.name ?? 'Choose a city';

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setOpen(false);
      root.current?.querySelector('button')?.focus();
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  return (
    <div className={styles.menu} ref={root}>
      <button type="button" className={styles.trigger} aria-expanded={open} aria-controls={listId} onClick={() => setOpen((was) => !was)}>
        <span className="visually-hidden">City: </span>
        {currentName}
        <svg
          viewBox="0 0 16 16"
          width="14"
          height="14"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.6"
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="M4 6.5 8 10l4-3.5" />
        </svg>
      </button>
      <nav id={listId} className={styles.panel} data-open={open || undefined} aria-label="Cities">
        <ul className={styles.list}>
          {cities.map((city) => (
            <li key={city.slug}>
              <Link
                href={`/${city.slug}`}
                className={styles.city}
                aria-current={city.slug === current ? 'page' : undefined}
                tabIndex={open ? undefined : -1}
                onClick={() => setOpen(false)}
              >
                {city.name}
              </Link>
            </li>
          ))}
        </ul>
        <Link href="/" className={styles.all} tabIndex={open ? undefined : -1} onClick={() => setOpen(false)}>
          All cities
        </Link>
      </nav>
    </div>
  );
}
