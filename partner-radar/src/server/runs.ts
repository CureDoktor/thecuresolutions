import 'server-only';
import { z } from 'zod';
import { cityOf, isActive, latestPerCity, phaseOf, type CityRun, type WorkflowStep } from '@/domain/runs';

const WORKFLOW = 'run-city.yml';

interface Config {
  api: string;
  repository: string;
  token: string;
  ref: string;
}

/**
 * How to reach the workflow, or null when running a city from the app is not set up.
 * The token is a server-only variable; on Vercel the repository is read from the
 * deployment's own Git settings, so the token is the only thing to add.
 */
function config(): Config | null {
  const token = process.env.RADAR_GITHUB_TOKEN;
  const { VERCEL_GIT_REPO_OWNER: owner, VERCEL_GIT_REPO_SLUG: name } = process.env;
  const repository = process.env.RADAR_GITHUB_REPOSITORY ?? (owner && name ? `${owner}/${name}` : undefined);
  if (!token || !repository || !/^[\w.-]+\/[\w.-]+$/.test(repository)) return null;
  return { api: process.env.RADAR_GITHUB_API ?? 'https://api.github.com', repository, token, ref: process.env.RADAR_GITHUB_REF ?? 'main' };
}

export const runsEnabled = (): boolean => config() !== null;

/**
 * A run could not be listed or started, in words fit to show a person.
 * `status` is the HTTP status the app answers with: 409 when the request clashes with a
 * run under way, 503 when running is not set up, 502 when GitHub is the problem.
 */
export class RunnerError extends Error {
  constructor(
    message: string,
    readonly status: 409 | 502 | 503 = 502,
  ) {
    super(message);
  }
}

const NOT_SET_UP = 'Running a city from here is not set up on this site.';

// What is read of GitHub's answers. Anything else in them is ignored; an answer without these is an error, not a guess.
const workflowRuns = z.object({
  workflow_runs: z
    .array(
      z.object({
        id: z.number(),
        display_title: z.string(),
        status: z.string().nullable(),
        conclusion: z.string().nullable(),
        created_at: z.string(),
        html_url: z.string(),
      }),
    )
    .default([]),
});
const workflowJobs = z.object({
  jobs: z.array(z.object({ steps: z.array(z.object({ name: z.string(), status: z.string() })).default([]) })).default([]),
});

async function read<T>(response: Response, schema: z.ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await response.json().catch(() => null));
  if (!parsed.success) throw new RunnerError('GitHub answered in a form this site does not understand. Try again in a moment.');
  return parsed.data;
}

async function github(path: string, init: { method?: string; body?: unknown } = {}): Promise<Response> {
  const c = config();
  if (!c) throw new RunnerError(NOT_SET_UP, 503);
  const response = await fetch(`${c.api}/repos/${c.repository}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: `Bearer ${c.token}`,
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'partner-radar',
      ...(init.body === undefined ? {} : { 'Content-Type': 'application/json' }),
    },
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
  }).catch(() => null);
  if (!response) throw new RunnerError('GitHub could not be reached. Try again in a moment.');
  // The two refusals need different fixes, so they are told apart, with what GitHub itself said.
  if (response.status === 401) {
    throw new RunnerError(
      'GitHub does not recognise the token this site uses. It may have been mistyped, revoked or have expired. Replace RADAR_GITHUB_TOKEN and redeploy.',
    );
  }
  if (response.status === 403 || response.status === 429) {
    const said = z.object({ message: z.string().max(200) }).safeParse(await response.json().catch(() => null)).data?.message;
    // A 403 is also how GitHub says "too many requests", and that fixes itself.
    if (response.status === 429 || response.headers.get('x-ratelimit-remaining') === '0' || /rate limit/i.test(said ?? '')) {
      throw new RunnerError('GitHub is limiting how often this site may ask. Try again in a few minutes.');
    }
    const detail = said ? ` GitHub said: “${said}”.` : '';
    throw new RunnerError(
      `GitHub accepted the token but will not let it ${init.method === 'POST' ? 'start' : 'read'} workflows on ${c.repository}. Give it “Actions: Read and write” on that repository; nothing has to change on this site.${detail}`,
    );
  }
  // GitHub answers 404 both for a file that is not there and for a private repository the token cannot see.
  if (response.status === 404) {
    throw new RunnerError(
      `GitHub cannot find the workflow that runs a city on ${c.repository}. Either ${WORKFLOW} is not on the ${c.ref} branch, or the token this site uses has no access to that repository.`,
    );
  }
  if (!response.ok) throw new RunnerError(`GitHub answered with an error (${response.status}). Try again in a moment.`);
  return response;
}

/** The latest run for each city that has one, newest first. */
export async function listRuns(): Promise<CityRun[]> {
  const response = await github(`/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=30`);
  const { workflow_runs: runs } = await read(response, workflowRuns);
  return Promise.all(
    latestPerCity(runs).map(async (run) => {
      // Only a run that is under way has steps worth reading.
      const steps = run.status === 'in_progress' ? await stepsOf(run.id) : [];
      return { city: cityOf(run) as string, phase: phaseOf(run, steps), requestedAt: run.created_at, url: run.html_url };
    }),
  );
}

async function stepsOf(runId: number): Promise<WorkflowStep[]> {
  const response = await github(`/actions/runs/${runId}/jobs?per_page=5`);
  const { jobs } = await read(response, workflowJobs);
  return jobs.flatMap((job) => job.steps);
}

/** Starts a run. One at a time: every run ends by committing to the same files. */
export async function startRun(city: string): Promise<CityRun> {
  const c = config();
  if (!c) throw new RunnerError(NOT_SET_UP, 503);
  const busy = (await listRuns()).find((run) => isActive(run.phase));
  if (busy)
    throw new RunnerError(busy.city === city ? 'That city is already being run.' : `Another city is being run (${busy.city}). Wait for it to finish.`, 409);
  await github(`/actions/workflows/${WORKFLOW}/dispatches`, { method: 'POST', body: { ref: c.ref, inputs: { city } } });
  return { city, phase: 'queued', requestedAt: new Date().toISOString(), url: null };
}
