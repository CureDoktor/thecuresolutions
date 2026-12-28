/**
 * Running a city on demand. The work is done by a GitHub Actions workflow
 * (`.github/workflows/run-city.yml`); this module turns what GitHub reports about a
 * workflow run into the few states the app shows. Pure, so it can be tested.
 */
import { z } from 'zod';

const RUN_PHASES = ['queued', 'starting', 'reading', 'publishing', 'published', 'failed'] as const;

/** Where a requested run has got to. */
export type RunPhase = (typeof RUN_PHASES)[number];

/** A run as this site's own API reports it to the browser. */
export const cityRun = z.object({
  city: z.string(),
  phase: z.enum(RUN_PHASES),
  /** When it was asked for (ISO). */
  requestedAt: z.string(),
  /** The run's log on GitHub. Null until GitHub has listed the run. */
  url: z.string().nullable(),
});
export type CityRun = z.infer<typeof cityRun>;

/** What `/api/runs` answers with. */
export const runsAnswer = z.object({
  enabled: z.boolean().optional(),
  runs: z.array(cityRun).optional(),
  run: cityRun.optional(),
  problem: z.string().optional(),
});
export type RunsAnswer = z.infer<typeof runsAnswer>;

/** The parts of a GitHub workflow run that are read here. */
export interface WorkflowRun {
  id: number;
  display_title: string;
  status: string | null;
  conclusion: string | null;
  created_at: string;
  html_url: string;
}

export interface WorkflowStep {
  name: string;
  status: string;
}

/** Step names in the workflow file. A renamed step shows as "starting", which is wrong but harmless. */
export const READ_STEP = 'Read the register and rank the city';
export const PUBLISH_STEP = 'Publish the run';

const RUN_TITLE = /^Run ([a-z0-9-]+)$/;

/** The city a workflow run is for, from the title the workflow gives it. */
export const cityOf = (run: WorkflowRun): string | null => RUN_TITLE.exec(run.display_title)?.[1] ?? null;

export const isActive = (phase: RunPhase): boolean => phase !== 'published' && phase !== 'failed';

export function phaseOf(run: WorkflowRun, steps: readonly WorkflowStep[]): RunPhase {
  if (run.status === 'completed') return run.conclusion === 'success' ? 'published' : 'failed';
  if (run.status !== 'in_progress') return 'queued';
  const begun = (name: string) => steps.some((s) => s.name === name && s.status !== 'queued' && s.status !== 'pending');
  const done = (name: string) => steps.some((s) => s.name === name && s.status === 'completed');
  if (begun(PUBLISH_STEP) || done(READ_STEP)) return 'publishing';
  if (begun(READ_STEP)) return 'reading';
  return 'starting';
}

/** The newest run for each city, newest first. */
export function latestPerCity(runs: readonly WorkflowRun[]): WorkflowRun[] {
  const latest = new Map<string, WorkflowRun>();
  for (const run of runs) {
    const city = cityOf(run);
    if (!city) continue;
    const held = latest.get(city);
    if (!held || run.created_at > held.created_at) latest.set(city, run);
  }
  return [...latest.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
}

/** GitHub lists a new run a few seconds after it is asked for. Past this, something is wrong. */
export const LISTING_GRACE_MS = 3 * 60 * 1000;
/** GitHub's clock and the browser's differ a little. A run listed from longer before the request than this is the city's previous run. */
const CLOCK_SKEW_MS = 60 * 1000;

/**
 * What the page should follow next, given the run it is following and what GitHub lists now.
 *
 * - Following nothing: pick up a run that is under way (a teammate's, or one from before a reload).
 * - Following a run GitHub has listed: take GitHub's account of it, keeping the time it was asked for here.
 * - Following a run GitHub has not listed: keep waiting, and give up after `LISTING_GRACE_MS`.
 */
export function followNext(mine: CityRun | null, listed: readonly CityRun[], now: number): { run: CityRun | null; problem: string | null } {
  if (!mine) return { run: listed.find((r) => isActive(r.phase)) ?? null, problem: null };
  const asked = Date.parse(mine.requestedAt);
  const theirs = listed.find((r) => r.city === mine.city);
  if (theirs && Date.parse(theirs.requestedAt) >= asked - CLOCK_SKEW_MS) return { run: { ...theirs, requestedAt: mine.requestedAt }, problem: null };
  if (now - asked > LISTING_GRACE_MS) {
    return { run: null, problem: 'GitHub accepted the request but has not started the run. Check the Actions tab of the repository.' };
  }
  return { run: mine, problem: null };
}

/** What each phase is called on screen, in the order they happen. */
export const PHASES: readonly { phase: RunPhase | 'deploying'; label: string }[] = [
  { phase: 'queued', label: 'Waiting for a machine' },
  { phase: 'starting', label: 'Starting up' },
  { phase: 'reading', label: 'Reading the register, ranking the city and auditing the result' },
  { phase: 'publishing', label: 'Publishing the run' },
  { phase: 'deploying', label: 'Rebuilding the site' },
];
