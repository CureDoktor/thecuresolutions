import { listCatalogue } from '@/server/catalogue';
import { MemberCheckError, memberId } from '@/server/member';
import { listRuns, RunnerError, runsEnabled, startRun } from '@/server/runs';

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });

/** Says what went wrong in words meant for a person, and keeps everything else for the server log. */
function problem(error: unknown): Response {
  if (error instanceof RunnerError) return json({ problem: error.message }, error.status);
  if (error instanceof MemberCheckError)
    return json({ problem: 'The sign-in service could not be reached, so this site cannot tell who is asking. Try again in a moment.' }, 503);
  console.error('The run API failed:', error);
  return json({ problem: 'Something went wrong. Try again.' }, 500);
}

/** Runs under way or recently finished. For team members only. */
export async function GET(request: Request) {
  try {
    if (!(await memberId(request))) return json({ problem: 'Sign in as a member of the team to see runs.' }, 401);
    if (!runsEnabled()) return json({ enabled: false, runs: [] });
    return json({ enabled: true, runs: await listRuns() });
  } catch (error) {
    return problem(error);
  }
}

/** Starts a run of one city from the catalogue. For team members only. */
export async function POST(request: Request) {
  try {
    if (!(await memberId(request))) return json({ problem: 'Sign in as a member of the team to run a city.' }, 401);
    if (!runsEnabled()) return json({ problem: 'Running a city from here is not set up on this site.' }, 503);
    const body: unknown = await request.json().catch(() => null);
    const city = typeof body === 'object' && body !== null && 'city' in body ? body.city : undefined;
    if (typeof city !== 'string' || !(await listCatalogue()).some((c) => c.slug === city))
      return json({ problem: 'That city is not one this site can run.' }, 400);
    return json({ run: await startRun(city) }, 202);
  } catch (error) {
    return problem(error);
  }
}
