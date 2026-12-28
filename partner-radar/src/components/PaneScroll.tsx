'use client';

import { usePathname } from 'next/navigation';
import { useEffect } from 'react';

/**
 * The pane scrolls on its own, so the browser's scroll-to-top on navigation does not
 * reach it. Opening another practice should start at its name, not halfway down.
 */
export function PaneScroll({ paneId }: { paneId: string }) {
  const pathname = usePathname();
  useEffect(() => {
    document.getElementById(paneId)?.scrollTo({ top: 0 });
  }, [pathname, paneId]);
  return null;
}
