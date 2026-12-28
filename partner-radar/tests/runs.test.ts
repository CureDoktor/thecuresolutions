import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { cityOf, followNext, isActive, latestPerCity, LISTING_GRACE_MS, phaseOf, PUBLISH_STEP, READ_STEP, type CityRun, type WorkflowRun } from '@/domain/runs';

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
    expect((['queued', 'starting', 'reading', 'publishing'] as const).every((p) => isActive(p))).toBe(true);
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

describe('following a run from the page', () => {
  const at = (iso: string) => Date.parse(iso);
  const mine: CityRun = { city: 'york', phase: 'queued', requestedAt: '2026-12-28T12:00:00.000Z', url: null };
  const listed = (overrides: Partial<CityRun> = {}): CityRun => ({
    city: 'york',
    phase: 'reading',
    requestedAt: '2026-12-28T12:00:05Z',
    url: 'https://github.example/runs/9',
    ...overrides,
  });

  it('picks up a run that is under way when it is following nothing', () => {
    const bath = listed({ city: 'bath' });
    expect(followNext(null, [listed({ city: 'leeds', phase: 'published' }), bath], at('2026-12-28T12:01:00Z'))).toEqual({ run: bath, problem: null });
    expect(followNext(null, [listed({ phase: 'failed' })], at('2026-12-28T12:01:00Z'))).toEqual({ run: null, problem: null });
  });

  it('takes GitHub’s account of its own run, and keeps the time it was asked for here', () => {
    const next = followNext(mine, [listed()], at('2026-12-28T12:00:20Z'));
    expect(next.run).toMatchObject({ phase: 'reading', url: 'https://github.example/runs/9', requestedAt: mine.requestedAt });
  });

  it('allows for GitHub’s clock running a little behind this one', () => {
    const next = followNext(mine, [listed({ requestedAt: '2026-12-28T11:59:30Z' })], at('2026-12-28T12:00:20Z'));
    expect(next.run?.phase).toBe('reading');
  });

  it('does not mistake the city’s previous run for the one just asked for', () => {
    const yesterday = listed({ phase: 'published', requestedAt: '2026-12-27T09:00:00Z' });
    expect(followNext(mine, [yesterday], at('2026-12-28T12:00:20Z'))).toEqual({ run: mine, problem: null });
  });

  it('keeps waiting for GitHub to list the run, then gives up and says so', () => {
    const asked = at(mine.requestedAt);
    expect(followNext(mine, [], asked + LISTING_GRACE_MS - 1000)).toEqual({ run: mine, problem: null });
    const gaveUp = followNext(mine, [], asked + LISTING_GRACE_MS + 1000);
    expect(gaveUp.run).toBeNull();
    expect(gaveUp.problem).toContain('has not started the run');
  });
});

describe('the workflow file', () => {
  // The app finds the run and its steps by name, so the names in the workflow have to be the ones it looks for.
  const workflow = readFileSync(resolve('..', '.github', 'workflows', 'run-city.yml'), 'utf8');

  it('titles a run the way the app reads it', () => {
    expect(workflow).toContain('run-name: Run ${{ inputs.city }}');
    expect(cityOf(run({ display_title: 'Run york' }))).toBe('york');
  });

  it('has the two steps the app watches for, under those names', () => {
    expect(workflow).toContain(`- name: ${READ_STEP}`);
    expect(workflow).toContain(`- name: ${PUBLISH_STEP}`);
  });
});
