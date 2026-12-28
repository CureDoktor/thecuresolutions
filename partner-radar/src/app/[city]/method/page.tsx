import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { INDUSTRIES } from '@/config/capzy';
import { PaneSkeleton } from '@/components/Skeleton';
import { getRun } from '@/server/repository';
import { formatDate, formatNumber, formatPercent } from '../../format';
import styles from './page.module.css';

export const metadata: Metadata = { title: 'Method' };

const WEIGHT_LABELS: Record<string, string> = {
  fitBook: 'Companies in Capzy’s industries',
  borrowing: 'Companies already borrowing',
  newBusinesses: 'New businesses',
  practice: 'The practice itself',
};

export default function MethodPage({ params }: PageProps<'/[city]/method'>) {
  return (
    <Suspense fallback={<PaneSkeleton />}>
      <Method params={params} />
    </Suspense>
  );
}

async function Method({ params }: Pick<PageProps<'/[city]/method'>, 'params'>) {
  const run = await getRun((await params).city);
  if (!run) notFound();
  const { model, funnel, sources, city } = run;
  const checked = run.audit.checks.reduce((sum, c) => sum + c.checked, 0);

  return (
    <article className={styles.page} data-view="detail">
      <header className={styles.header}>
        <h1>How this list was made, and what it cannot see</h1>
        <p className={styles.lede}>
          Everything here comes from two files Companies House publishes for anyone to download. No website was scraped, no directory was queried, and nobody
          was contacted.
        </p>
      </header>

      <section className={styles.section}>
        <h2>The two sources</h2>
        <dl className={styles.facts}>
          <div>
            <dt>Company data</dt>
            <dd>
              Every live company in the UK: {formatNumber(sources.companies.rows)} rows, as at {formatDate(sources.companies.snapshotDate)}. Name, registered
              office, status, SIC codes, accounts type and the number of charges outstanding.{' '}
              {sources.companies.malformedRows > 0 && `${sources.companies.malformedRows} rows in the file itself are broken and were skipped. `}
              <a href={sources.companies.url} target="_blank" rel="noreferrer">
                Download page
              </a>
            </dd>
          </div>
          <div>
            <dt>People with significant control</dt>
            <dd>
              {formatNumber(sources.ownership.records)} ownership records, as at {formatDate(sources.ownership.snapshotDate)}. Where an owner verified their
              identity through an Authorised Corporate Service Provider, the record names that provider and the body that supervises it. Only names, control and
              that verification are kept: no dates of birth, no home addresses.{' '}
              <a href={sources.ownership.url} target="_blank" rel="noreferrer">
                Download page
              </a>
            </dd>
          </div>
          <div>
            <dt>What Capzy offers</dt>
            <dd>
              The industries, product names and every claim in the drafted messages were read from{' '}
              <a href={sources.capzy.url} target="_blank" rel="noreferrer">
                capzy.com
              </a>{' '}
              on {formatDate(sources.capzy.readOn)}. The nine industries: {INDUSTRIES.map((i) => i.label.toLowerCase()).join(', ')}.
            </dd>
          </div>
        </dl>
      </section>

      <section className={styles.section}>
        <h2>Where {city.name} ends</h2>
        <p>
          A postcode district counts as {city.name} when most companies registered in it give {city.name} as their post town. That keeps {city.districts.length}{' '}
          districts ({city.districts[0]} to {city.districts.at(-1)})
          {city.neighbours.length > 0 && <> and leaves out {city.neighbours.map((n) => `${n.district} (${titleCase(n.postTown)})`).join(', ')}</>}.{' '}
          {formatNumber(funnel.cityCompanies)} companies are registered inside that line.
        </p>
      </section>

      <section className={styles.section}>
        <h2>Finding the practices</h2>
        <p>A practice is on the register in up to three ways, and any one is enough:</p>
        <ol className={styles.numbered}>
          <li>
            It is a company that declares an accountancy SIC code (69201 accounting and auditing, 69202 bookkeeping, 69203 tax consultancy), or a limited
            liability partnership whose name says so. {formatNumber(funnel.accountancyEntries)} active entries in {city.name}.
          </li>
          <li>It appears on ownership records as an identity-verification provider that an accountancy body supervises, or that matches such a company.</li>
          <li>Companies write its name into their own registered address after “c/o”.</li>
        </ol>
        <p>
          The second and third find what the first cannot: partnerships and sole practitioners, which have no company record at all, and practices whose own
          record declares no accountancy code. No limited liability partnership files a SIC code, so such a practice is tied to its record by name: the register
          lists a provider under its registered name, and no two entries share one. Entries that share a name are folded into one practice, giving{' '}
          {formatNumber(funnel.practices)} practices, {formatNumber(funnel.practicesWithBook)} of them with at least one company tied to them.
        </p>
      </section>

      <section className={styles.section}>
        <h2>Tying companies to a practice</h2>
        <p>
          The register has no “accountant” field. It does state two things outright: who verified an owner’s identity, and whose office a company uses as its
          “care of” address. {formatNumber(funnel.companiesWithVerifiedOwner)} {city.name} companies (
          {formatPercent(funnel.companiesWithVerifiedOwner / funnel.cityCompanies)}) have an owner verified through a provider; for{' '}
          {formatNumber(funnel.companiesVerifiedByPractices)} of them the provider is an accountancy practice found here. Owners can also verify directly with
          GOV.UK One Login, which names no provider, so the rest of a practice’s clients are invisible to this link.
        </p>
        <p>
          The third link, sharing an address, is a reading. It is only made when the practice itself is registered at the address or named there, and each
          address gets a confidence level:
        </p>
        <ul className={styles.bullets}>
          <li>
            <strong>High</strong> when the practice verified most of the owners verified at that address, when most companies there name it, or when almost all
            accounts filed from the address are of one type (the mark of one firm preparing them). Counted in full.
          </li>
          <li>
            <strong>Medium</strong> when the address is a single suite or a numbered street address with no sign of other tenants. Counted at{' '}
            {formatPercent(model.addressWeights.medium)}.
          </li>
          <li>
            <strong>Low</strong> when the building has several tenants, when the companies there look like a formation or shared-workspace address, or when
            their owners were verified by other firms. Not counted at all.
          </li>
        </ul>
        <p>A company whose owner was verified by a different practice, or whose address is care of someone else, is never counted by address.</p>
      </section>

      <section className={styles.section}>
        <h2>Scoring</h2>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Out of 100</th>
              <th scope="col" className={styles.numeric}>
                Points
              </th>
              <th scope="col" className={styles.numeric}>
                Full marks at
              </th>
            </tr>
          </thead>
          <tbody>
            {Object.entries(model.weights).map(([key, weight]) => (
              <tr key={key}>
                <th scope="row">{WEIGHT_LABELS[key] ?? key}</th>
                <td className={styles.numeric}>{weight}</td>
                <td className={styles.numeric}>{model.fullMarksAt[key] ? `${formatNumber(Math.round(model.fullMarksAt[key]))} companies` : 'see below'}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p>
          The first three count active companies in the practice’s book. Full marks sit at the level of the city’s {ordinal(model.fullMarksRank)}-strongest
          practice on that measure, so the scale fits each city, and points rise with the logarithm of the count: the difference between 5 and 20 borrowing
          clients matters more than the difference between 205 and 220. “Borrowing” means at least one charge outstanding at Companies House. “New” means
          incorporated in the last {model.newBusinessMonths} months.
        </p>
        <p>
          The last looks at the practice’s own record: on the register for five years, and its own accounts not overdue. A practice with no record to check is
          scored on the body that supervises it, and a little lower.
        </p>
        <p>
          <strong>These weights are a judgement, so the list is stress-tested.</strong> Each weight is redrawn at random within ±
          {formatPercent(model.stability.wobble)}, {formatNumber(model.stability.runs)} times, and every practice shows how often it still makes the top{' '}
          {model.shortlist}. Anything under 75% is marked as a close call.
        </p>
      </section>

      <section className={styles.section}>
        <h2>What it cannot see</h2>
        <ul className={styles.bullets}>
          <li>
            <strong>Clients it has no link for.</strong> A practice that does not verify identities, and whose clients register at their own addresses, shows a
            smaller book than it has. The counts are a floor, not a total.
          </li>
          <li>
            <strong>Who the owner’s accountant is, exactly.</strong> A provider verifies a person. Usually that is their accountant; it can also be a formation
            agent or a solicitor, which is why only providers that are accountancy practices are ranked.
          </li>
          <li>
            <strong>Sole traders’ accountants with no register footprint.</strong> An accountant with no company, no verification activity and no clients at
            their address does not appear.
          </li>
          <li>
            <strong>Whether a practice already has a finance partner.</strong> The register does not say. Ask.
          </li>
          <li>
            <strong>Directors and staff.</strong> The free bulk data names owners (people with significant control), not every director or partner.
          </li>
          <li>
            <strong>Anything after the snapshot.</strong> Check the live record before you call; each practice links to it.
          </li>
        </ul>
      </section>

      <section className={styles.section} id="audit">
        <h2>The audit</h2>
        <p>
          Before a run is published, a separate piece of code re-derives it from the raw rows. If any check fails, nothing is published. This run:{' '}
          {formatNumber(checked)} checks, {run.audit.passed ? 'all passed' : 'with failures'}.
        </p>
        <table className={styles.table}>
          <thead>
            <tr>
              <th scope="col">Check</th>
              <th scope="col" className={styles.numeric}>
                Checked
              </th>
              <th scope="col" className={styles.numeric}>
                Failed
              </th>
            </tr>
          </thead>
          <tbody>
            {run.audit.checks.map((check) => (
              <tr key={check.name}>
                <th scope="row">
                  {check.name}
                  <span className={styles.detail}>{check.detail}</span>
                </th>
                <td className={styles.numeric}>{formatNumber(check.checked)}</td>
                <td className={styles.numeric}>{check.failures}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {run.unconfirmedHubs.length > 0 && (
        <section className={styles.section}>
          <h2>Worth a look by hand</h2>
          <p>
            Many companies are “care of” these names, but nothing on the register shows them to be accountants. Some are law firms and fund managers; an
            accountancy partnership that verifies no identities would also land here. Confirm one in <code>cities/{city.slug}.json</code> and it joins the
            ranking.
          </p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Named after “c/o”</th>
                <th scope="col">Postcode</th>
                <th scope="col" className={styles.numeric}>
                  Companies
                </th>
              </tr>
            </thead>
            <tbody>
              {run.unconfirmedHubs.slice(0, 12).map((hub) => (
                <tr key={hub.party + hub.postcode}>
                  <th scope="row">{hub.party}</th>
                  <td className="record">{hub.postcode}</td>
                  <td className={styles.numeric}>{formatNumber(hub.companies)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {run.unplacedProviders.length > 0 && (
        <section className={styles.section}>
          <h2>Verifiers that were not ranked</h2>
          <p>
            These verified owners of {city.name} companies but are not {city.name} accountancy practices: banks and formation agents, and firms whose work is
            mostly elsewhere.
          </p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Provider</th>
                <th scope="col">Why not</th>
                <th scope="col" className={styles.numeric}>
                  In {city.name}
                </th>
                <th scope="col" className={styles.numeric}>
                  UK
                </th>
              </tr>
            </thead>
            <tbody>
              {run.unplacedProviders.slice(0, 12).map((provider) => (
                <tr key={provider.provider}>
                  <th scope="row">{provider.provider}</th>
                  <td>{provider.reason === 'mostly-elsewhere' ? 'Works mostly elsewhere' : 'Not shown to be an accountancy practice'}</td>
                  <td className={styles.numeric}>{formatNumber(provider.companiesInCity)}</td>
                  <td className={styles.numeric}>{formatNumber(provider.companiesNationally)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className={styles.section}>
        <h2>Running it for another city</h2>
        <p>
          A city is four lines of JSON: its name, its post town and the postcode areas to scan. The districts are worked out from the register. One scan serves
          any number of cities.
        </p>
        <pre className={styles.code}>
          <code>{`// cities/leeds.json
{ "slug": "leeds", "name": "Leeds", "postTown": "LEEDS", "postcodeAreas": ["LS"] }

npm run radar -- --city leeds`}</code>
        </pre>
        <p>
          <Link href={`/${city.slug}`}>Back to the list</Link>
        </p>
      </section>
    </article>
  );
}

const titleCase = (text: string) => text.toLowerCase().replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
const ordinal = (n: number) => ['zeroth', 'first', 'second', 'third', 'fourth', 'fifth'][n] ?? `${n}th`;
