import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Suspense } from 'react';
import { unmatchedRecordNote } from '@/domain/accountancy';
import { isCapzyIndustry } from '@/domain/sectors';
import { BookField } from '@/components/BookField';
import { CopyButton } from '@/components/CopyButton';
import { BackIcon, ExternalIcon } from '@/components/Icons';
import { PaneSkeleton } from '@/components/Skeleton';
import { TrackingPanel } from '@/components/team/TrackingPanel';
import { getPractice, getRun, listCities } from '@/server/repository';
import { CONFIDENCE_LABEL, count, formatAddress, formatDate, formatMonth, formatNumber, formatPercent } from '../../format';
import styles from './page.module.css';

/** Capzy's industries first, then the rest, so the book reads from most to least relevant. */
const AFTER_INDUSTRIES: Readonly<Record<string, number>> = { property: 1, 'other-trading': 2 };
const SECTOR_ORDER = (key: string) => (isCapzyIndustry(key) ? 0 : (AFTER_INDUSTRIES[key] ?? 3));

export async function generateStaticParams() {
  const cities = await listCities();
  const runs = await Promise.all(cities.map((c) => getRun(c.slug)));
  // The shortlists are built ahead of time; a practice on the bench is rendered the first time someone opens it.
  return runs.flatMap((run) => (run ? run.practices.filter((p) => p.shortlisted).map((p) => ({ city: run.city.slug, practice: p.slug })) : []));
}

export async function generateMetadata({ params }: PageProps<'/[city]/[practice]'>): Promise<Metadata> {
  const { city, practice } = await params;
  const detail = await getPractice(city, practice);
  return detail ? { title: detail.tradingName } : {};
}

export default function PracticePage({ params }: PageProps<'/[city]/[practice]'>) {
  return (
    <Suspense fallback={<PaneSkeleton />}>
      <Dossier params={params} />
    </Suspense>
  );
}

async function Dossier({ params }: Pick<PageProps<'/[city]/[practice]'>, 'params'>) {
  const { city, practice } = await params;
  const [run, p] = await Promise.all([getRun(city), getPractice(city, practice)]);
  if (!run || !p) notFound();

  const { brief, book } = p;
  const sectors = [...book.sectors].sort((a, b) => SECTOR_ORDER(a.key) - SECTOR_ORDER(b.key) || b.count - a.count);
  const email = `Subject: ${brief.email.subject}\n\n${brief.email.body}`;

  return (
    <article className={styles.page} data-view="detail">
      <Link href={`/${city}`} className={styles.back}>
        <BackIcon /> All practices
      </Link>

      <div className={styles.header}>
        <header className={styles.identity}>
          <h1>
            <span className={styles.rank} title={`Ranked ${p.rank} in ${run.city.name}`}>
              {p.rank}
            </span>
            {p.tradingName}
          </h1>
          <p className={styles.registered}>
            <span className="record">{p.name}</span>
            {p.entity && (
              <>
                {' · '}
                <a href={p.entity.url} target="_blank" rel="noreferrer" className="record">
                  {p.entity.number}
                </a>
              </>
            )}
          </p>
          <p className={styles.where}>
            {[
              p.address.length > 0 ? formatAddress(p.address) : 'No address on the register',
              p.supervisedBy.length > 0 ? `Supervised by ${p.supervisedBy.join(' and ')}` : null,
              p.shortlisted ? null : 'On the bench',
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </header>

        <div className={styles.aside}>
          <div className={styles.score} role="group" aria-label={`Score ${p.score.toFixed(1)} out of 100`}>
            <p className={styles.total}>
              {p.score.toFixed(1)}
              <span className={styles.outOf}> / 100</span>
            </p>
            <ul className={styles.components}>
              {p.scoreComponents.map((c) => (
                <li key={c.key} title={c.basis}>
                  <span className={styles.componentLabel}>{c.label}</span>
                  <span className={styles.componentValue}>
                    {c.points.toFixed(0)}
                    <span className={styles.outOf}>/{c.max}</span>
                  </span>
                  <span className={styles.track}>
                    <span className={styles.fill} style={{ width: formatPercent(c.points / c.max) }} />
                  </span>
                </li>
              ))}
            </ul>
            <p className={styles.stability}>
              In the top {run.model.shortlist} in {formatPercent(p.stability)} of {formatNumber(run.model.stability.runs)} re-weighted runs
            </p>
          </div>
          <TrackingPanel city={city} practiceKey={p.key} practiceName={p.tradingName} />
        </div>

        <section className={`${styles.section} ${styles.why}`} aria-labelledby="why">
          <h2 id="why">Why this practice</h2>
          <ul className={styles.reasons}>
            {brief.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          {p.live && p.live.differences.length > 0 && (
            <div className={styles.caveats} role="note">
              <h3>Changed on the register since this list was made</h3>
              <ul>
                {p.live.differences.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <p>Checked against the live register on {formatDate(p.live.checkedOn)}.</p>
            </div>
          )}
          {brief.caveats.length > 0 && (
            <div className={styles.caveats} role="note">
              <h3>Before you rely on this</h3>
              <ul>
                {brief.caveats.map((caveat) => (
                  <li key={caveat}>{caveat}</li>
                ))}
              </ul>
            </div>
          )}
        </section>
      </div>

      <section className={styles.section} aria-labelledby="start">
        <h2 id="start">Start the conversation</h2>
        <div className={styles.kit}>
          <div className={styles.kitColumn}>
            <div className={styles.block}>
              <h3>Ask for</h3>
              <p>{brief.askFor}</p>
            </div>
            {brief.leadWith && (
              <div className={styles.block}>
                <h3>Lead with</h3>
                <p className={styles.product}>{brief.leadWith.product}</p>
                <p>{brief.leadWith.why}</p>
                {brief.leadWith.capzyLine && <p className={styles.capzyLine}>Capzy’s own line: “{brief.leadWith.capzyLine}”</p>}
                {brief.leadWith.also && <p>{brief.leadWith.also}</p>}
              </div>
            )}
            <div className={styles.block}>
              <h3>Questions worth asking</h3>
              <ol className={styles.questions}>
                {brief.questions.map((q) => (
                  <li key={q}>{q}</li>
                ))}
              </ol>
            </div>
          </div>

          <div className={styles.kitColumn}>
            <div className={styles.draft}>
              <div className={styles.draftHead}>
                <h3>Opening line, on the phone</h3>
                <CopyButton text={brief.opener} />
              </div>
              <p>{brief.opener}</p>
            </div>
            <div className={styles.draft}>
              <div className={styles.draftHead}>
                <h3>Email draft</h3>
                <CopyButton text={email} />
              </div>
              <p className={styles.subject}>
                <span>Subject</span> {brief.email.subject}
              </p>
              <p className={styles.body}>{brief.email.body}</p>
            </div>
            <p className={styles.unsent}>Drafts only. Nothing here sends anything: copy, edit, and send it yourself.</p>
          </div>
        </div>

        <div className={styles.block}>
          <h3>If they push back</h3>
          <dl className={styles.objections}>
            {brief.objections.map((o) => (
              <div key={o.objection}>
                <dt>“{o.objection}”</dt>
                <dd>{o.answer}</dd>
              </div>
            ))}
          </dl>
          <p className={styles.source}>
            Every answer restates Capzy’s partner page, read on {formatDate(run.sources.capzy.readOn)}:{' '}
            <a href={run.sources.capzy.url} target="_blank" rel="noreferrer">
              capzy.com/partners/apply
            </a>
          </p>
        </div>
      </section>

      <section className={styles.section} aria-labelledby="book">
        <h2 id="book">The book: {count(book.active, 'active company', 'active companies')} tied to it</h2>

        <div className={styles.links}>
          <div
            className={styles.linkBar}
            role="img"
            aria-label={`${book.links.verified} verified, ${book.links.named} care of, ${book.links.address} at the same address`}
          >
            {(['verified', 'named', 'address'] as const).map((link) =>
              book.links[link] > 0 ? <span key={link} data-link={link} style={{ flexGrow: book.links[link] }} /> : null,
            )}
          </div>
          <dl className={styles.linkKey}>
            {book.links.verified > 0 && (
              <div>
                <dt data-link="verified">{formatNumber(book.links.verified)} verified</dt>
                <dd>The practice verified the owner’s identity. Stated on the PSC register.</dd>
              </div>
            )}
            {book.links.named > 0 && (
              <div>
                <dt data-link="named">{formatNumber(book.links.named)} care of</dt>
                <dd>The company’s address reads “c/o” the practice. Stated on the register.</dd>
              </div>
            )}
            {book.links.address > 0 && (
              <div>
                <dt data-link="address">{formatNumber(book.links.address)} same address</dt>
                <dd>Registered where the practice is. That is our reading of the address, not a statement on the register; the reasons are below.</dd>
              </div>
            )}
          </dl>
        </div>

        <BookField companies={p.bookDetail.companies} sectors={sectors.map((s) => ({ key: s.key, label: s.label, fit: isCapzyIndustry(s.key) }))} />

        {p.sites.length > 0 && (
          <div className={styles.block}>
            <h3>Why we read each address this way</h3>
            <ul className={styles.sites}>
              {p.sites.map((site) => (
                <li key={`${site.postcode}${site.lines.join()}`}>
                  <p className={styles.siteHead}>
                    <strong>{formatAddress([...site.lines, site.postcode])}</strong>
                    <span className={styles.confidence} data-level={site.confidence}>
                      {CONFIDENCE_LABEL[site.confidence]}
                    </span>
                  </p>
                  {site.reasons.map((reason) => (
                    <p key={reason} className={styles.siteReason}>
                      {reason}.
                    </p>
                  ))}
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section className={styles.section} aria-labelledby="register">
        <h2 id="register">What the register says about the practice</h2>
        <ul className={styles.evidence}>
          {p.evidence.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>

        <dl className={styles.facts}>
          {p.entity ? (
            <>
              <Fact label="Registered name">
                <a href={p.entity.url} target="_blank" rel="noreferrer">
                  {p.entity.name}
                </a>{' '}
                <span className="record">{p.entity.number}</span>
              </Fact>
              <Fact label="Status">{p.entity.statusText}</Fact>
              {p.entity.incorporatedOn && <Fact label="Incorporated">{formatDate(p.entity.incorporatedOn)}</Fact>}
              <Fact label="Registered office">
                {formatAddress(p.entity.registeredOffice)}
                {!p.entity.inCity && ` (outside ${run.city.name})`}
              </Fact>
              <Fact label="Declared activity">{p.entity.sic.length > 0 ? p.entity.sic.map((s) => `${s.code} ${s.label}`).join('; ') : 'None filed'}</Fact>
              <Fact label="Its own accounts">
                {p.entity.accountsCategory.toLowerCase()}
                {p.entity.accountsNextDue && `; next due ${formatDate(p.entity.accountsNextDue)}`}
              </Fact>
            </>
          ) : (
            <>
              <Fact label="Company record">{unmatchedRecordNote(p.name)}</Fact>
              {p.namesake && (
                <Fact label="Same name">
                  <a href={p.namesake.url} target="_blank" rel="noreferrer">
                    {p.namesake.name}
                  </a>{' '}
                  <span className="record">{p.namesake.number}</span> is registered at {formatAddress(p.namesake.registeredOffice)}. Nothing on the register
                  ties it to this practice, so check before treating it as the same firm.
                </Fact>
              )}
            </>
          )}
          {p.providers.map((provider) => (
            <Fact key={provider.name} label="As a verifier">
              “{provider.name}” verified owners of {count(provider.companiesInCity, 'company', 'companies')} in {run.city.name}, and{' '}
              {formatNumber(provider.companiesNationally)} across the UK.
            </Fact>
          ))}
          {p.people.map((person) => (
            <Fact key={person.name + person.entryNumber} label={person.isCompany ? 'Owned by' : 'Owner'}>
              {person.name}, who {person.control} of {person.entryName}
              {person.since && ` (on the PSC register since ${formatMonth(person.since)})`}.
            </Fact>
          ))}
          {p.relatedEntries.length > 0 && (
            <Fact label="Related entries">
              {p.relatedEntries.map((entry, i) => (
                <span key={entry.number}>
                  {i > 0 && '; '}
                  <a href={entry.url} target="_blank" rel="noreferrer">
                    {entry.name}
                  </a>{' '}
                  ({entry.relation === 'same-name' ? 'same name' : 'same address'})
                </span>
              ))}
            </Fact>
          )}
        </dl>

        <div className={styles.block}>
          <h3>Check it yourself</h3>
          <ul className={styles.checks}>
            {brief.checks.map((check) => (
              <li key={check.url}>
                <a href={check.url} target="_blank" rel="noreferrer">
                  {check.label} <ExternalIcon />
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>
    </article>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
