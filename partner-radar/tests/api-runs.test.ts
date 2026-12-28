import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/server/catalogue', () => ({ listCatalogue: async () => [{ slug: 'york', name: 'York', postTown: 'YORK', postcodeAreas: ['YO'] }] }));
vi.mock('@/server/member', () => {
  class MemberCheckError extends Error {}
  return { MemberCheckError, memberId: vi.fn() };
});
vi.mock('@/server/runs', () => {
  class RunnerError extends Error {
    constructor(
      message: string,
      readonly status = 502,
    ) {
      super(message);
    }
  }
  return { RunnerError, runsEnabled: vi.fn(), listRuns: vi.fn(), startRun: vi.fn() };
});

import { GET, POST } from '@/app/api/runs/route';
import { MemberCheckError, memberId } from '@/server/member';
import { listRuns, RunnerError, runsEnabled, startRun } from '@/server/runs';

const post = (body: unknown) => POST(new Request('https://site.example/api/runs', { method: 'POST', body: JSON.stringify(body) }));
const get = () => GET(new Request('https://site.example/api/runs'));
const queued = { city: 'york', phase: 'queued' as const, requestedAt: '2026-12-28T12:00:00Z', url: null };

beforeEach(() => {
  vi.mocked(memberId).mockResolvedValue('member-1');
  vi.mocked(runsEnabled).mockReturnValue(true);
  vi.mocked(listRuns).mockResolvedValue([]);
  vi.mocked(startRun).mockReset().mockResolvedValue(queued);
});

describe('the run API', () => {
  it('turns away anyone who is not a team member, before doing anything', async () => {
    vi.mocked(memberId).mockResolvedValue(null);
    expect((await get()).status).toBe(401);
    expect((await post({ city: 'york' })).status).toBe(401);
    expect(startRun).not.toHaveBeenCalled();
  });

  it('says so when running from the site is not set up', async () => {
    vi.mocked(runsEnabled).mockReturnValue(false);
    expect(await (await get()).json()).toEqual({ enabled: false, runs: [] });
    expect((await post({ city: 'york' })).status).toBe(503);
  });

  it('starts only a city that is on offer', async () => {
    for (const body of [{ city: 'atlantis' }, { city: '../../etc' }, { city: 7 }, {}, null]) expect((await post(body)).status).toBe(400);
    expect(startRun).not.toHaveBeenCalled();

    const started = await post({ city: 'york' });
    expect(started.status).toBe(202);
    expect(await started.json()).toEqual({ run: queued });
    expect(startRun).toHaveBeenCalledWith('york');
  });

  it('passes on what the runner said with the status it gave, and hides anything else', async () => {
    vi.mocked(startRun).mockRejectedValue(new RunnerError('Another city is being run (bath). Wait for it to finish.', 409));
    const clash = await post({ city: 'york' });
    expect(clash.status).toBe(409);
    expect(await clash.json()).toEqual({ problem: 'Another city is being run (bath). Wait for it to finish.' });

    vi.mocked(startRun).mockRejectedValue(new RunnerError('GitHub could not be reached. Try again in a moment.'));
    expect((await post({ city: 'york' })).status).toBe(502);

    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(listRuns).mockRejectedValue(new Error('ECONNRESET at internal/stream:42'));
    const broken = await get();
    expect(broken.status).toBe(500);
    expect(await broken.json()).toEqual({ problem: 'Something went wrong. Try again.' });
    // Hidden from the person, kept for whoever reads the server log.
    expect(logged).toHaveBeenCalledOnce();
    logged.mockRestore();
  });

  it('answers "try again", not "sign in", when it cannot tell who is asking', async () => {
    vi.mocked(memberId).mockRejectedValue(new MemberCheckError('The sign-in service could not be reached.'));
    for (const response of [await get(), await post({ city: 'york' })]) {
      expect(response.status).toBe(503);
      expect(((await response.json()) as { problem: string }).problem).toContain('could not be reached');
    }
    expect(startRun).not.toHaveBeenCalled();
  });

  it('never lets an answer be cached', async () => {
    expect((await get()).headers.get('cache-control')).toBe('no-store');
  });
});
