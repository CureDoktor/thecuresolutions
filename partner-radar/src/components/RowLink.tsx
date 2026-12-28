'use client';

import Link from 'next/link';
import { useSelectedLayoutSegment } from 'next/navigation';
import { useEffect, useRef, type ReactNode } from 'react';

/** A list row that knows whether its practice is the one open in the pane beside it. */
export function RowLink({ href, slug, className, children }: { href: string; slug: string; className?: string; children: ReactNode }) {
  const selected = useSelectedLayoutSegment() === slug;
  const ref = useRef<HTMLAnchorElement>(null);
  // A link straight to a practice on the bench should not leave its row off-screen.
  useEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
  return (
    <Link ref={ref} href={href} className={className} aria-current={selected ? 'page' : undefined}>
      {children}
    </Link>
  );
}
