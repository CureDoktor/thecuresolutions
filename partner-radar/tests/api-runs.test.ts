import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/server/catalogue', () => ({ listCatalogue: async () => [{ slug: 'york', name: 'York', postTown: 'YORK', postcodeAreas: ['YO'] }] }));
vi.mock('@/server/member', () => ({ memberId: vi.fn() }));
vi.mock('@/server/runs', () => {
  class RunnerError extends Error {}
  return { RunnerError, runsEnabled: vi.fn(), listRuns: vi.fn(), startRun: vi.fn() };
});

import { GET, POST } from '@/app/api/runs/route';
import { memberId } from '@/server/member';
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

  it('passes on what GitHub said, and hides anything else', async () => {
    vi.mocked(startRun).mockRejectedValue(new RunnerError('Another city is being run (bath). Wait for it to finish.'));
    const refused = await post({ city: 'york' });
    expect(refused.status).toBe(502);
    expect(await refused.json()).toEqual({ problem: 'Another city is being run (bath). Wait for it to finish.' });

    vi.mocked(listRuns).mockRejectedValue(new Error('ECONNRESET at internal/stream:42'));
    const broken = await get();
    expect(broken.status).toBe(500);
    expect(await broken.json()).toEqual({ problem: 'Something went wrong. Try again.' });
  });

  it('never lets an answer be cached', async () => {
    expect((await get()).headers.get('cache-control')).toBe('no-store');
  });
});
