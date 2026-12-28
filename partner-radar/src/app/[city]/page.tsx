import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { Funnel } from '@/components/Funnel';
import { PaneSkeleton } from '@/components/Skeleton';
import { getRun } from '@/server/repository';
import { count, formatAddress, formatDate, formatNumber, formatPercent } from '../format';
import styles from './page.module.css';

export default function CityPage({ params }: PageProps<'/[city]'>) {
  return (
    <Suspense fallback={<PaneSkeleton />}>
      <CityOverview params={params} />
    </Suspense>
  );
}

async function CityOverview({ params }: Pick<PageProps<'/[city]'>, 'params'>) {
  const run = await getRun((await params).city);
  if (!run) notFound();
  const shortlist = run.practices.filter((p) => p.shortlisted);
  const first = shortlist[0];
  const verified = shortlist.reduce((sum, p) => sum + p.book.links.verified, 0);
  const closeCalls = shortlist.filter((p) => p.stability < run.model.stability.closeCallBelow);
  const review = run.city.review;
  const live = run.liveCheck;
  const reviewedWithoutRecord = review ? shortlist.slice(0, review.places).filter((p) => !p.hasCompanyRecord).length : 0;
  const share = run.funnel.companiesWithVerifiedOwner / run.funnel.cityCompanies;

  return (
    <article className={styles.page} data-view="overview">
      <header className={styles.header}>
        <h1>
          The {shortlist.length} accountancy practices in {run.city.name} to talk to first
        </h1>
        <p className={styles.lede}>
          Ranked from the public register alone. When a company owner verifies their identity through a firm, Companies House now publishes which firm. In{' '}
          {run.city.name} that is an accountancy practice for {formatNumber(run.funnel.companiesVerifiedByPractices)} of the{' '}
          {formatNumber(run.funnel.companiesWithVerifiedOwner)} companies verified this way. So the register shows, practice by practice, whose clients trade in
          the industries Capzy funds and which of them already borrow.
        </p>
      </header>

      <Funnel run={run} />

      <section className={styles.section}>
        <h2>How a practice gets on the list</h2>
        <dl className={styles.links}>
          <div>
            <dt>
              <span className={styles.swatch} data-link="verified" /> Verified
            </dt>
            <dd>
              The practice verified the identity of the company’s owner with Companies House. The register states this outright.{' '}
              {formatNumber(run.funnel.companiesWithVerifiedOwner)} {run.city.name} companies ({formatPercent(share)}) have an owner verified through a
              provider; the {shortlist.length} practices here account for {formatNumber(verified)} of them.
            </dd>
          </div>
          <div>
            <dt>
              <span className={styles.swatch} data-link="named" /> Care of
            </dt>
            <dd>The company’s own registered address reads “c/o” the practice. Also stated outright.</dd>
          </div>
          <div>
            <dt>
              <span className={styles.swatch} data-link="address" /> Same address
            </dt>
            <dd>
              The company is registered at the practice’s address. This is a reading, not a statement, so each address is given a confidence level and the
              reason for it, and counts for less when that confidence is medium.
            </dd>
          </div>
        </dl>
        <p className={styles.note}>
          Practices are then scored out of 100 on how many of those companies are in Capzy’s nine industries, how many already have a charge outstanding, how
          many are new, and the standing of the practice itself. <Link href={`/${run.city.slug}/method`}>Read the method and its limits</Link>.
        </p>
      </section>

      <section className={styles.section}>
        <h2>How far this list has been checked</h2>
        <p className={styles.note}>
          Every run has to pass {run.audit.checks.length} automatic checks against the register rows it was built from before it is published, and this one did.{' '}
          {live
            ? `On ${formatDate(live.checkedOn)} the run also compared ${live.places >= shortlist.length ? `all ${shortlist.length}` : `the first ${live.places}`} places with the live Companies House register: name, status, postcode and owners. ${live.matched} match${live.noRecord > 0 ? `, ${live.noRecord} ${live.noRecord === 1 ? 'has' : 'have'} no company record to compare` : ''}${live.differences.length > 0 ? `, and ${live.differences.length} ${live.differences.length === 1 ? 'differs' : 'differ'}` : ''}.`
            : !review
              ? 'Nobody has yet compared this list with the live Companies House site.'
              : review.places >= shortlist.length
                ? `On ${formatDate(review.checkedOn)} all ${shortlist.length} places were also compared one by one with the live Companies House site: name, status, postcode and owners.`
                : `On ${formatDate(review.checkedOn)} the first ${review.places} places were also compared one by one with the live Companies House site: name, status, postcode and owners. The other ${shortlist.length - review.places} have the automatic checks behind them and nothing more.`}
        </p>
        {!live && reviewedWithoutRecord > 0 && (
          <p className={styles.note}>
            {count(reviewedWithoutRecord, 'of those places has', 'of those places have')} no company record, so there was nothing to compare.
          </p>
        )}
        {live && live.differences.length > 0 && (
          <ul className={styles.differs}>
            {live.differences.map((d) => (
              <li key={d.slug}>
                <Link href={`/${run.city.slug}/${d.slug}`}>{d.name}</Link>: {d.what.join(' ')}
              </li>
            ))}
          </ul>
        )}
        <p className={styles.note}>
          Neither check can tell whose clients the companies at a shared address are. Where a book rests mostly on “same address”, open a few of the companies
          before relying on the number.
        </p>
      </section>

      {first && (
        <section className={styles.section}>
          <h2>Where to start</h2>
          <p className={styles.start}>
            <Link href={`/${run.city.slug}/${first.slug}`} className={styles.startLink}>
              {first.tradingName}
            </Link>{' '}
            is first. {first.headline}
          </p>
          {closeCalls.length > 0 && (
            <p className={styles.note}>
              {count(closeCalls.length, 'place', 'places')} on the list {closeCalls.length === 1 ? 'is a close call' : 'are close calls'}:{' '}
              {closeCalls.map((p) => p.tradingName).join(', ')}. Re-weigh the evidence and {closeCalls.length === 1 ? 'it' : 'they'} can swap with the first
              names on the bench. Each is marked in the list.
            </p>
          )}
        </section>
      )}

      {run.setAside.length > 0 && (
        <section className={styles.section}>
          <h2>Set aside: national firms</h2>
          <p className={styles.note}>
            These have a real presence in {run.city.name}, but a partnership is a head-office decision, not a local owner’s. They are listed, not ranked.
          </p>
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col">Firm</th>
                <th scope="col">Where in {run.city.name}</th>
                <th scope="col" className={styles.numeric}>
                  Companies tied to it
                </th>
              </tr>
            </thead>
            <tbody>
              {run.setAside.map((firm) => (
                <tr key={firm.name}>
                  <th scope="row">{firm.name}</th>
                  <td>{firm.address.length > 0 ? formatAddress(firm.address) : 'No single address on the register'}</td>
                  <td className={styles.numeric}>{formatNumber(firm.activeBook)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <footer className={styles.footer}>
        Companies snapshot of {formatDate(run.sources.companies.snapshotDate)}; ownership snapshot of {formatDate(run.sources.ownership.snapshotDate)}. Nobody
        was contacted to build this list: it reads two bulk files published by Companies House.
      </footer>
    </article>
  );
}
