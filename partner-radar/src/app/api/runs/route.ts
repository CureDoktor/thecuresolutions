import { listCatalogue } from '@/server/catalogue';
import { memberId } from '@/server/member';
import { listRuns, RunnerError, runsEnabled, startRun } from '@/server/runs';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
const problem = (error: unknown) =>
  json({ problem: error instanceof RunnerError ? error.message : 'Something went wrong. Try again.' }, error instanceof RunnerError ? 502 : 500);

/** Runs under way or recently finished. For team members only. */
export async function GET(request: Request) {
  if (!(await memberId(request))) return json({ problem: 'Sign in as a member of the team to see runs.' }, 401);
  if (!runsEnabled()) return json({ enabled: false, runs: [] });
  try {
    return json({ enabled: true, runs: await listRuns() });
  } catch (error) {
    return problem(error);
  }
}

/** Starts a run of one city from the catalogue. For team members only. */
export async function POST(request: Request) {
  if (!(await memberId(request))) return json({ problem: 'Sign in as a member of the team to run a city.' }, 401);
  if (!runsEnabled()) return json({ problem: 'Running a city from here is not set up on this site.' }, 503);
  const body: unknown = await request.json().catch(() => null);
  const city = typeof body === 'object' && body !== null && 'city' in body ? body.city : undefined;
  if (typeof city !== 'string' || !(await listCatalogue()).some((c) => c.slug === city))
    return json({ problem: 'That city is not one this site can run.' }, 400);
  try {
    return json({ run: await startRun(city) }, 202);
  } catch (error) {
    return problem(error);
  }
}
