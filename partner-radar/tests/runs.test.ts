import { describe, expect, it } from 'vitest';
import { cityOf, isActive, latestPerCity, phaseOf, PUBLISH_STEP, READ_STEP, type WorkflowRun } from '@/domain/runs';

const run = (overrides: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: 1,
  display_title: 'Run leicester',
  status: 'in_progress',
  conclusion: null,
  created_at: '2026-12-28T12:00:00Z',
  html_url: 'https://github.example/runs/1',
  ...overrides,
});

describe('reading a workflow run', () => {
  it('takes the city from the title the workflow gives the run, and nothing else', () => {
    expect(cityOf(run())).toBe('leicester');
    expect(cityOf(run({ display_title: 'Run stoke-on-trent' }))).toBe('stoke-on-trent');
    expect(cityOf(run({ display_title: 'Run Leicester; rm -rf /' }))).toBeNull();
    expect(cityOf(run({ display_title: 'Deploy' }))).toBeNull();
  });

  it('follows a run from the queue to the end', () => {
    expect(phaseOf(run({ status: 'queued' }), [])).toBe('queued');
    expect(phaseOf(run({ status: 'waiting' }), [])).toBe('queued');
    expect(phaseOf(run(), [{ name: 'Get the code', status: 'in_progress' }])).toBe('starting');
    expect(
      phaseOf(run(), [
        { name: 'Install', status: 'completed' },
        { name: READ_STEP, status: 'in_progress' },
        { name: PUBLISH_STEP, status: 'queued' },
      ]),
    ).toBe('reading');
    expect(
      phaseOf(run(), [
        { name: READ_STEP, status: 'completed' },
        { name: PUBLISH_STEP, status: 'in_progress' },
      ]),
    ).toBe('publishing');
    expect(phaseOf(run({ status: 'completed', conclusion: 'success' }), [])).toBe('published');
  });

  it('calls anything but a success a failure, so a cancelled run is never shown as published', () => {
    for (const conclusion of ['failure', 'cancelled', 'timed_out', null]) expect(phaseOf(run({ status: 'completed', conclusion }), [])).toBe('failed');
  });

  it('knows which phases are still under way', () => {
    expect(['queued', 'starting', 'reading', 'publishing'].every((p) => isActive(p as never))).toBe(true);
    expect(isActive('published') || isActive('failed')).toBe(false);
  });

  it('keeps the newest run of each city', () => {
    const runs = [
      run({ id: 1, created_at: '2026-12-28T10:00:00Z', status: 'completed', conclusion: 'failure' }),
      run({ id: 2, created_at: '2026-12-28T11:00:00Z' }),
      run({ id: 3, display_title: 'Run york', created_at: '2026-12-28T09:00:00Z' }),
      run({ id: 4, display_title: 'Something else' }),
    ];
    expect(latestPerCity(runs).map((r) => r.id)).toEqual([2, 3]);
  });
});
