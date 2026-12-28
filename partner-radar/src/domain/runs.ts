/**
 * Running a city on demand. The work is done by a GitHub Actions workflow
 * (`.github/workflows/run-city.yml`); this module turns what GitHub reports about a
 * workflow run into the few states the app shows. Pure, so it can be tested.
 */

/** Where a requested run has got to. */
export type RunPhase = 'queued' | 'starting' | 'reading' | 'publishing' | 'published' | 'failed';

export interface CityRun {
  city: string;
  phase: RunPhase;
  /** When it was asked for (ISO). */
  requestedAt: string;
  /** The run's log on GitHub. Null until GitHub has listed the run. */
  url: string | null;
}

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

/** What each phase is called on screen, in the order they happen. */
export const PHASES: readonly { phase: RunPhase | 'deploying'; label: string }[] = [
  { phase: 'queued', label: 'Waiting for a machine' },
  { phase: 'starting', label: 'Starting up' },
  { phase: 'reading', label: 'Reading the register, ranking the city and auditing the result' },
  { phase: 'publishing', label: 'Publishing the run' },
  { phase: 'deploying', label: 'Rebuilding the site' },
];
