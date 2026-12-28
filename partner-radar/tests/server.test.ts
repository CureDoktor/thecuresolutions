import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// These modules are marked server-only; the marker throws outside a server build.
vi.mock('server-only', () => ({}));

import { MemberCheckError, memberId } from '@/server/member';
import { listRuns, RunnerError, runsEnabled, startRun } from '@/server/runs';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const USER = '0f8fad5b-d9cb-469f-a165-70867728950e';

/** Routes each request by a fragment of its URL. */
function serve(routes: Record<string, () => Response>) {
  const asked: { url: string; method: string; body: string | null }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: { method?: string; body?: string } = {}) => {
    asked.push({ url, method: init.method ?? 'GET', body: init.body ?? null });
    const match = Object.keys(routes).find((fragment) => url.includes(fragment));
    if (!match) throw new Error(`unexpected request to ${url}`);
    return (routes[match] as () => Response)();
  });
  return asked;
}

const run = (title: string, status: string, conclusion: string | null = null) => ({
  id: 7,
  display_title: title,
  status,
  conclusion,
  created_at: '2026-12-28T12:00:00Z',
  html_url: 'https://github.example/runs/7',
});

beforeEach(() => {
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_URL', 'https://db.example');
  vi.stubEnv('NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY', 'publishable');
  vi.stubEnv('RADAR_GITHUB_TOKEN', 'token');
  vi.stubEnv('RADAR_GITHUB_REPOSITORY', 'acme/site');
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('who a request comes from', () => {
  const request = (authorization?: string) => new Request('https://site.example/api/runs', { headers: authorization ? { authorization } : {} });

  it('is nobody without a token, and asks nothing', async () => {
    const asked = serve({});
    expect(await memberId(request())).toBeNull();
    expect(asked).toHaveLength(0);
  });

  it('is the member when Supabase knows the token and the team list has the person', async () => {
    serve({ '/auth/v1/user': () => json({ id: USER }), '/rest/v1/radar_members': () => json([{ user_id: USER }]) });
    expect(await memberId(request('Bearer abc.def.ghi'))).toBe(USER);
  });

  it('is nobody for a signed-in person who is not on the team list', async () => {
    serve({ '/auth/v1/user': () => json({ id: USER }), '/rest/v1/radar_members': () => json([]) });
    expect(await memberId(request('Bearer abc.def.ghi'))).toBeNull();
  });

  it('is nobody when the token is refused or the answer is not a user id', async () => {
    serve({ '/auth/v1/user': () => json({ msg: 'invalid JWT' }, 401) });
    expect(await memberId(request('Bearer abc.def.ghi'))).toBeNull();
    const asked = serve({ '/auth/v1/user': () => json({ id: "1' or '1'='1" }) });
    expect(await memberId(request('Bearer abc.def.ghi'))).toBeNull();
    expect(asked).toHaveLength(1);
  });

  it('does not call an outage "not signed in"', async () => {
    serve({ '/auth/v1/user': () => json({ message: 'upstream timeout' }, 503) });
    await expect(memberId(request('Bearer abc.def.ghi'))).rejects.toBeInstanceOf(MemberCheckError);

    serve({ '/auth/v1/user': () => json({ id: USER }), '/rest/v1/radar_members': () => json({ message: 'database is starting up' }, 500) });
    await expect(memberId(request('Bearer abc.def.ghi'))).rejects.toBeInstanceOf(MemberCheckError);

    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed');
    });
    await expect(memberId(request('Bearer abc.def.ghi'))).rejects.toBeInstanceOf(MemberCheckError);
  });
});

describe('running a city through GitHub', () => {
  it('is off without a token or a repository', () => {
    expect(runsEnabled()).toBe(true);
    vi.stubEnv('RADAR_GITHUB_TOKEN', '');
    expect(runsEnabled()).toBe(false);
  });

  it('lists the latest run of each city with where it has got to', async () => {
    serve({
      '/actions/workflows/run-city.yml/runs': () => json({ workflow_runs: [run('Run york', 'in_progress'), run('Run bath', 'completed', 'failure')] }),
      '/actions/runs/7/jobs': () => json({ jobs: [{ steps: [{ name: 'Read the register and rank the city', status: 'in_progress' }] }] }),
    });
    expect((await listRuns()).map((r) => [r.city, r.phase])).toEqual([
      ['york', 'reading'],
      ['bath', 'failed'],
    ]);
  });

  it('starts a run on the main branch when nothing else is under way', async () => {
    const asked = serve({
      '/dispatches': () => new Response(null, { status: 204 }),
      '/actions/workflows/run-city.yml/runs': () => json({ workflow_runs: [] }),
    });
    expect((await startRun('york')).phase).toBe('queued');
    const dispatch = asked.find((a) => a.method === 'POST');
    expect(dispatch?.url).toBe('https://api.github.com/repos/acme/site/actions/workflows/run-city.yml/dispatches');
    expect(JSON.parse(dispatch?.body ?? '{}')).toEqual({ ref: 'main', inputs: { city: 'york' } });
  });

  it('refuses a second run while one is under way, and starts nothing', async () => {
    const asked = serve({ '/actions/workflows/run-city.yml/runs': () => json({ workflow_runs: [run('Run bath', 'queued')] }) });
    const refused = await startRun('york').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RunnerError);
    // A clash with a run under way, not a fault on GitHub's side.
    expect(refused).toMatchObject({ status: 409, message: 'Another city is being run (bath). Wait for it to finish.' });
    expect(asked.some((a) => a.method === 'POST')).toBe(false);
  });

  it('refuses an answer from GitHub that is not in the shape it reads', async () => {
    serve({ '/actions/workflows/run-city.yml/runs': () => json({ workflow_runs: [{ id: 'seven', display_title: 'Run york' }] }) });
    await expect(listRuns()).rejects.toThrow('in a form this site does not understand');
  });

  it('tells a rate limit, which passes, from a permission that has to be granted', async () => {
    serve({ '/actions/workflows/run-city.yml/runs': () => json({ message: 'API rate limit exceeded for installation.' }, 403) });
    await expect(listRuns()).rejects.toThrow('limiting how often this site may ask');
  });

  it('says a missing workflow may also be a repository the token cannot see', async () => {
    serve({ '/actions/workflows/run-city.yml/runs': () => json({ message: 'Not Found' }, 404) });
    await expect(listRuns()).rejects.toThrow('or the token this site uses has no access to that repository');
  });

  it('tells a token GitHub does not know from one that may not start workflows', async () => {
    serve({ '/actions/workflows/run-city.yml/runs': () => json({ message: 'Bad credentials' }, 401) });
    await expect(listRuns()).rejects.toThrow('does not recognise the token');

    serve({
      '/dispatches': () => json({ message: 'Resource not accessible by personal access token' }, 403),
      '/actions/workflows/run-city.yml/runs': () => json({ workflow_runs: [] }),
    });
    const refused = await startRun('york').catch((error: unknown) => error);
    expect(refused).toBeInstanceOf(RunnerError);
    expect((refused as Error).message).toContain('will not let it start workflows on acme/site');
    expect((refused as Error).message).toContain('Resource not accessible by personal access token');
  });
});
