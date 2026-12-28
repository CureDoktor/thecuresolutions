import { getPractice, getRun } from '@/server/repository';

const COLUMNS = [
  'Rank',
  'Practice',
  'Registered name',
  'Company number',
  'Address',
  'Supervised by',
  'Score',
  'In top list (share of re-weighted runs)',
  'Active companies',
  'Owner verified by practice',
  'Care of practice',
  'Same address',
  'In Capzy industries',
  'Already borrowing',
  'New businesses',
  'Lead with',
  'Ask for',
  'Opening line',
  'Companies House',
] as const;

/** Quotes a cell, and stops a spreadsheet from running a name that starts with =, +, - or @ as a formula. */
function cell(value: string | number): string {
  const text = String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

/** The shortlist as a spreadsheet, for a CRM import. */
export async function GET(_request: Request, { params }: RouteContext<'/[city]/export.csv'>) {
  const { city } = await params;
  const run = await getRun(city);
  if (!run) return new Response('Not found', { status: 404 });

  const shortlist = run.practices.filter((p) => p.shortlisted);
  const details = await Promise.all(shortlist.map((p) => getPractice(city, p.slug)));
  const rows = details.flatMap((p) =>
    p
      ? [
          [
            p.rank,
            p.tradingName,
            p.name,
            p.entity?.number ?? '',
            p.address.join(', '),
            p.supervisedBy.join(' and '),
            p.score.toFixed(1),
            `${Math.round(p.stability * 100)}%`,
            p.book.active,
            p.book.links.verified,
            p.book.links.named,
            p.book.links.address,
            p.book.fit,
            p.book.borrowing,
            p.book.newBusinesses,
            p.brief.leadWith?.product ?? '',
            p.brief.askFor,
            p.brief.opener,
            p.entity?.url ?? '',
          ],
        ]
      : [],
  );
  const csv = [COLUMNS, ...rows].map((row) => row.map(cell).join(',')).join('\r\n');

  return new Response(`\uFEFF${csv}\r\n`, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="partner-radar-${city}-${run.sources.companies.snapshotDate}.csv"`,
    },
  });
}
