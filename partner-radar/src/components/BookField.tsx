'use client';

import { useMemo, useState, type PointerEvent } from 'react';
import type { BookCompany } from '@/domain/published';
import { companiesHouseUrl } from '@/domain/company';
import { LINK_LABEL, count, formatNumber } from '@/app/format';
import styles from './BookField.module.css';

export interface SectorInfo {
  key: string;
  label: string;
  /** One of the industries Capzy publishes. */
  fit: boolean;
}

type Highlight = 'all' | 'fit' | 'borrowing' | 'verified';

/** Half the widest the hover label gets, in pixels (it is capped at 22rem). */
const TIP_HALF_WIDTH = 184;

const HIGHLIGHTS: { key: Highlight; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'fit', label: 'In Capzy’s industries' },
  { key: 'borrowing', label: 'Already borrowing' },
  { key: 'verified', label: 'Owner verified by the practice' },
];

/**
 * The practice's book, one mark per company. Every mark is a real company on the
 * register and links to its Companies House record; the table underneath holds the same
 * companies for anyone not using a pointer.
 */
export function BookField({ companies, sectors }: { companies: BookCompany[]; sectors: SectorInfo[] }) {
  const [highlight, setHighlight] = useState<Highlight>('all');
  const [hovered, setHovered] = useState<{ company: BookCompany; x: number; y: number } | null>(null);
  const [showTable, setShowTable] = useState(false);

  const fitSectors = useMemo(() => new Set(sectors.filter((s) => s.fit).map((s) => s.key)), [sectors]);
  const groups = useMemo(
    () =>
      sectors
        .map((sector) => ({
          sector,
          // Borrowers first, so each row reads as "this many borrow, out of this many".
          companies: companies
            .filter((c) => c.sector === sector.key)
            .sort((a, b) => Number(b.charges > 0) - Number(a.charges > 0) || a.name.localeCompare(b.name)),
        }))
        .filter((g) => g.companies.length > 0),
    [companies, sectors],
  );
  const byNumber = useMemo(() => new Map(companies.map((c) => [c.number, c])), [companies]);

  const matches = (c: BookCompany) =>
    highlight === 'all' ||
    (highlight === 'fit' && fitSectors.has(c.sector)) ||
    (highlight === 'borrowing' && c.charges > 0) ||
    (highlight === 'verified' && c.link === 'verified');
  const matching = highlight === 'all' ? companies.length : companies.filter(matches).length;

  function onPointerOver(event: PointerEvent<HTMLDivElement>) {
    const mark = (event.target as HTMLElement).closest<HTMLElement>('[data-number]');
    const company = mark ? byNumber.get(mark.dataset.number ?? '') : undefined;
    if (!mark || !company) return setHovered(null);
    const box = mark.getBoundingClientRect();
    // Keep the label on screen when the mark is near an edge.
    const x = Math.min(Math.max(box.left + box.width / 2, TIP_HALF_WIDTH), window.innerWidth - TIP_HALF_WIDTH);
    setHovered({ company, x, y: box.top });
  }

  return (
    <div className={styles.book}>
      <div className={styles.controls}>
        <div className={styles.filters} role="group" aria-label="Highlight companies">
          {HIGHLIGHTS.map((h) => (
            <button key={h.key} type="button" className={styles.filter} aria-pressed={highlight === h.key} onClick={() => setHighlight(h.key)}>
              {h.label}
            </button>
          ))}
        </div>
        <p className={styles.tally} aria-live="polite">
          {highlight === 'all' ? count(companies.length, 'company', 'companies') : `${formatNumber(matching)} of ${formatNumber(companies.length)}`}
        </p>
      </div>

      <div className={styles.field} onPointerOver={onPointerOver} onPointerLeave={() => setHovered(null)} aria-hidden="true">
        {groups.map(({ sector, companies: inSector }) => {
          const borrowing = inSector.filter((c) => c.charges > 0).length;
          return (
            <div key={sector.key} className={styles.group}>
              <div className={styles.groupLabel}>
                <span className={styles.groupName}>{sector.label}</span>
                <span className={styles.groupCount}>
                  {formatNumber(inSector.length)}
                  {borrowing > 0 && <span className={styles.groupBorrowing}> · {formatNumber(borrowing)} borrowing</span>}
                </span>
              </div>
              <div className={styles.marks}>
                {inSector.map((c) => (
                  <a
                    key={c.number}
                    href={companiesHouseUrl(c.number)}
                    target="_blank"
                    rel="noreferrer"
                    tabIndex={-1}
                    data-number={c.number}
                    className={styles.mark}
                    data-kind={c.charges > 0 ? 'borrowing' : sector.fit ? 'fit' : 'other'}
                    data-dim={matches(c) ? undefined : ''}
                  />
                ))}
              </div>
            </div>
          );
        })}
      </div>

      <ul className={styles.legend}>
        <li>
          <span className={styles.mark} data-kind="borrowing" /> Has a charge outstanding
        </li>
        <li>
          <span className={styles.mark} data-kind="fit" /> In one of Capzy’s industries
        </li>
        <li>
          <span className={styles.mark} data-kind="other" /> Everything else
        </li>
        <li className={styles.hint}>Each mark is a company. Click one to open it at Companies House.</li>
      </ul>

      {hovered && (
        <div className={styles.tip} style={{ left: hovered.x, top: hovered.y }} role="presentation">
          <strong>{hovered.company.name}</strong>
          <span className="record">{hovered.company.number}</span>
          <span>{LINK_LABEL[hovered.company.link]}</span>
          <span>{hovered.company.charges > 0 ? count(hovered.company.charges, 'charge outstanding', 'charges outstanding') : 'No charge outstanding'}</span>
        </div>
      )}

      <button type="button" className={styles.toggle} aria-expanded={showTable} onClick={() => setShowTable((open) => !open)}>
        {showTable ? 'Hide the table' : `List all ${formatNumber(companies.length)} companies`}
      </button>

      {showTable && (
        <div className={styles.tableWrap}>
          <table className={styles.table}>
            <caption className="visually-hidden">
              Companies tied to this practice{highlight === 'all' ? '' : `, filtered: ${HIGHLIGHTS.find((h) => h.key === highlight)?.label}`}
            </caption>
            <thead>
              <tr>
                <th scope="col">Company</th>
                <th scope="col">Sector</th>
                <th scope="col">How it is tied</th>
                <th scope="col" className={styles.numeric}>
                  Charges
                </th>
              </tr>
            </thead>
            <tbody>
              {groups.flatMap(({ sector, companies: inSector }) =>
                inSector.filter(matches).map((c) => (
                  <tr key={c.number}>
                    <th scope="row">
                      <a href={companiesHouseUrl(c.number)} target="_blank" rel="noreferrer">
                        {c.name}
                      </a>{' '}
                      <span className="record">{c.number}</span>
                    </th>
                    <td>{sector.label}</td>
                    <td>{LINK_LABEL[c.link]}</td>
                    <td className={styles.numeric}>{c.charges || ''}</td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
