'use client';

import Link from 'next/link';
import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { isActive, PHASES, type CityRun } from '@/domain/runs';
import { team, useTeam } from '@/team';
import styles from './RunCities.module.css';

interface City {
  slug: string;
  name: string;
  areas: string;
}

const POLL_MS = 8000;
/** GitHub lists a new run a few seconds after it is asked for. Past this, something is wrong. */
const LISTING_GRACE_MS = 3 * 60 * 1000;

async function api(
  method: 'GET' | 'POST',
  body?: unknown,
): Promise<{ status: number; data: { enabled?: boolean; runs?: CityRun[]; run?: CityRun; problem?: string } }> {
  const token = await team.accessToken();
  const response = await fetch('/api/runs', {
    method,
    cache: 'no-store',
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(body === undefined ? {} : { 'Content-Type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  return { status: response.status, data: (await response.json().catch(() => ({}))) as never };
}

const clock = (ms: number): string => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
};

/**
 * The cities that are described but have not been run, each with a button that runs it.
 * The button starts the real pipeline on a GitHub machine; the steps shown are the ones
 * that machine reports, and the wait is however long the work takes.
 */
export function RunCities({ cities }: { cities: City[] }) {
  const { status } = useTeam();
  const member = status === 'ready';
  const headingId = useId();
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [run, setRun] = useState<CityRun | null>(null);
  const [live, setLive] = useState(false);
  const [asking, setAsking] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  // The clock is read only in the browser, once something is under way: a prerendered page has no "now".
  const [now, setNow] = useState(0);
  const followed = useRef<CityRun | null>(null);
  const card = useRef<HTMLDivElement>(null);

  const follow = useCallback((next: CityRun | null) => {
    followed.current = next;
    setRun(next);
  }, []);

  const refresh = useCallback(async () => {
    const { status: code, data } = await api('GET').catch(() => ({ status: 0, data: {} as { enabled?: boolean; runs?: CityRun[]; problem?: string } }));
    if (code !== 200) {
      if (data.problem && code !== 401) setProblem(data.problem);
      return;
    }
    setEnabled(data.enabled ?? false);
    const runs = data.runs ?? [];
    const mine = followed.current;
    if (!mine) {
      // Pick up a run a teammate started, or one from before this page was reloaded.
      const active = runs.find((r) => isActive(r.phase));
      if (active) follow(active);
      return;
    }
    const listed = runs.find((r) => r.city === mine.city);
    const asked = Date.parse(mine.requestedAt);
    // GitHub's clock and this one differ a little; a run listed from well before the click is the previous one.
    if (listed && Date.parse(listed.requestedAt) >= asked - 60_000) follow({ ...listed, requestedAt: mine.requestedAt });
    else if (Date.now() - asked > LISTING_GRACE_MS) {
      setProblem('GitHub accepted the request but has not started the run. Check the Actions tab of the repository.');
      follow(null);
    }
  }, [follow]);

  // Ask once on arrival, then keep asking while something is under way.
  const following = run !== null && isActive(run.phase);
  useEffect(() => {
    if (!member) return;
    const first = setTimeout(() => void refresh(), 0);
    const timer = following ? setInterval(() => void refresh(), POLL_MS) : null;
    return () => {
      clearTimeout(first);
      if (timer) clearInterval(timer);
    };
  }, [member, following, refresh]);

  // A published run is on the site only once the site has rebuilt: wait for the city's page to answer.
  const waitingForSite = run?.phase === 'published' && !live;
  const city = run?.city;
  useEffect(() => {
    if (!waitingForSite || !city) return;
    const look = async () => {
      const response = await fetch(`/${city}`, { method: 'HEAD', cache: 'no-store' }).catch(() => null);
      if (response?.ok) setLive(true);
    };
    const first = setTimeout(() => void look(), 0);
    const timer = setInterval(() => void look(), POLL_MS);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [waitingForSite, city]);

  const ticking = run !== null && (isActive(run.phase) || waitingForSite);
  useEffect(() => {
    if (!ticking) return;
    const first = setTimeout(() => setNow(Date.now()), 0);
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [ticking]);

  async function start(slug: string) {
    setAsking(slug);
    setProblem(null);
    setLive(false);
    try {
      const { status: code, data } = await api('POST', { city: slug });
      if (code === 202 && data.run) {
        follow(data.run);
        // The card sits above the list; the button that was pressed may be far below it.
        requestAnimationFrame(() => card.current?.scrollIntoView({ block: 'center', behavior: 'smooth' }));
      } else setProblem(data.problem ?? 'The run could not be started. Try again.');
    } catch {
      setProblem('The run could not be started. Check your connection and try again.');
    }
    setAsking(null);
  }

  if (cities.length === 0) return null;
  const nameOf = (slug: string) => cities.find((c) => c.slug === slug)?.name ?? slug;
  const busy = asking !== null || ticking;
  const canRun = member && enabled === true;

  return (
    <section className={styles.section} aria-labelledby={headingId}>
      <div className={styles.intro}>
        <h2 id={headingId}>Run another city</h2>
        <p>
          {cities.length} more cities are described and ready. Running one reads the whole register again, ranks the city and audits the result against the raw
          rows. Nothing is published unless every check passes. It takes several minutes.
        </p>
      </div>

      {run && (
        <Progress ref={card} run={run} name={nameOf(run.city)} live={live} elapsed={clock(now - Date.parse(run.requestedAt))} onDismiss={() => follow(null)} />
      )}

      {problem && (
        <p className={styles.problem} role="alert">
          {problem}
        </p>
      )}

      {status === 'signed-out' && (
        <p className={styles.hint}>
          <Link href="/sign-in?next=/">Sign in</Link> to run one.
        </p>
      )}
      {status === 'not-member' && <p className={styles.hint}>Your account is not on the team list, so it cannot run a city.</p>}
      {(status === 'off' || (member && enabled === false)) && (
        <p className={styles.hint}>
          Running a city from this page is not set up on this site. From a terminal it is <code>npm run radar -- --city {cities[0]?.slug}</code>.
        </p>
      )}

      <ul className={styles.grid}>
        {cities.map((c) => (
          <li key={c.slug} className={styles.city} data-running={run?.city === c.slug && ticking ? '' : undefined}>
            <span className={styles.name}>{c.name}</span>
            <span className={styles.area}>{c.areas}</span>
            {canRun && (
              <button type="button" className={styles.run} disabled={busy} onClick={() => void start(c.slug)} aria-label={`Run ${c.name}`}>
                {asking === c.slug ? 'Starting' : 'Run'}
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Progress({
  ref,
  run,
  name,
  live,
  elapsed,
  onDismiss,
}: {
  ref: React.Ref<HTMLDivElement>;
  run: CityRun;
  name: string;
  live: boolean;
  elapsed: string;
  onDismiss: () => void;
}) {
  const failed = run.phase === 'failed';
  // Each step is done once the run has moved past it; the site rebuild is the last, and ends when the city's page answers.
  const at = run.phase === 'published' ? PHASES.length - 1 : PHASES.findIndex((p) => p.phase === run.phase);
  const current = PHASES[at]?.label ?? '';

  return (
    <div ref={ref} className={styles.progress} data-state={failed ? 'failed' : live ? 'ready' : 'running'}>
      <div className={styles.progressHead}>
        <h3>{failed ? `The run of ${name} failed` : live ? `${name} is ready` : `Running ${name}`}</h3>
        {!failed && <span className={styles.elapsed}>{elapsed}</span>}
      </div>

      {failed ? (
        <p className={styles.outcome}>
          Nothing was published.{' '}
          {run.url && (
            <a href={run.url} target="_blank" rel="noreferrer">
              Read the log on GitHub
            </a>
          )}
        </p>
      ) : (
        <>
          <ol className={styles.steps}>
            {PHASES.map((step, i) => (
              <li key={step.phase} data-step={live || i < at ? 'done' : i === at ? 'now' : 'later'}>
                <span className={styles.marker} aria-hidden="true" />
                {step.label}
              </li>
            ))}
          </ol>
          <p className="visually-hidden" role="status">
            {live ? `${name} is ready` : current}
          </p>
          {live && (
            <p className={styles.outcome}>
              {/* A full page load on purpose: the city exists only in the rebuilt site, not in the one this page came from. */}
              <a href={`/${run.city}`} className={styles.open}>
                Open {name}
              </a>
            </p>
          )}
        </>
      )}

      {(failed || live) && (
        <button type="button" className={styles.dismiss} onClick={onDismiss}>
          Close
        </button>
      )}
    </div>
  );
}
