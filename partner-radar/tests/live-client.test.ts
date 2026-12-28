import { afterEach, describe, expect, it, vi } from 'vitest';
import { liveRegister } from '@/pipeline/sources/live';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });

/** Answers each request from a queue, and records what was asked. */
function answerWith(...responses: Response[]) {
  const asked: { url: string; authorization: string | null }[] = [];
  vi.stubGlobal('fetch', async (url: string, init: { headers: Record<string, string> }) => {
    asked.push({ url, authorization: init.headers.Authorization ?? null });
    const next = responses.shift();
    if (!next) throw new Error(`unexpected request to ${url}`);
    return next;
  });
  return asked;
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe('reading the live register', () => {
  it('sends the key as the user name of Basic authentication, with no password', async () => {
    const asked = answerWith(json({ company_name: 'HARBOUR LIMITED', company_status: 'active', registered_office_address: { postal_code: 'L1 2AB' } }));
    expect(await liveRegister('my-key').company('01234567')).toEqual({ name: 'HARBOUR LIMITED', status: 'active', postcode: 'L1 2AB' });
    expect(asked[0]?.url).toBe('https://api.company-information.service.gov.uk/company/01234567');
    expect(asked[0]?.authorization).toBe(`Basic ${Buffer.from('my-key:').toString('base64')}`);
  });

  it('answers null for a company the register does not have', async () => {
    answerWith(json({}, 404));
    expect(await liveRegister('k').company('00000000')).toBeNull();
  });

  it('refuses to guess when the key is rejected or the answer has no name', async () => {
    answerWith(json({}, 401));
    await expect(liveRegister('k').company('01234567')).rejects.toThrow('refused the API key');
    answerWith(json({ company_status: 'active' }));
    await expect(liveRegister('k').company('01234567')).rejects.toThrow('no name');
  });

  it('waits out a rate limit and asks again', async () => {
    vi.useFakeTimers();
    const asked = answerWith(json({}, 429, { 'retry-after': '2' }), json({ company_name: 'HARBOUR LIMITED', company_status: 'active' }));
    const pending = liveRegister('k').company('01234567');
    await vi.advanceTimersByTimeAsync(2000);
    expect(await pending).toEqual({ name: 'HARBOUR LIMITED', status: 'active', postcode: null });
    expect(asked).toHaveLength(2);
  });

  it('reads owners, marks the ones who have ceased, and treats "none on file" as nobody', async () => {
    answerWith(
      json({
        total_results: 2,
        items: [{ name: 'Mr Gary Andrew Harris' }, { name: 'Ms Jane Example', ceased_on: '2025-01-01' }],
      }),
    );
    expect(await liveRegister('k').owners('01234567')).toEqual([
      { name: 'Mr Gary Andrew Harris', ceased: false },
      { name: 'Ms Jane Example', ceased: true },
    ]);
    answerWith(json({}, 404));
    expect(await liveRegister('k').owners('01234567')).toEqual([]);
  });

  it('follows the pages when a company has more than a hundred owners', async () => {
    const page = (from: number, count: number) => ({ total_results: 130, items: Array.from({ length: count }, (_, i) => ({ name: `Owner ${from + i}` })) });
    const asked = answerWith(json(page(0, 100)), json(page(100, 30)));
    expect(await liveRegister('k').owners('01234567')).toHaveLength(130);
    expect(asked[1]?.url).toContain('start_index=100');
  });
});
