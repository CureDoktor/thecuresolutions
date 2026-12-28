import type { LiveCompany, LiveOwner, LiveRegister } from '@/domain/livecheck';

const API = process.env.RADAR_CH_API ?? 'https://api.company-information.service.gov.uk';
const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * The live register, read through Companies House's own API. The key is free; it is sent
 * as the user name of HTTP Basic authentication, with no password, as the API asks.
 * This reads the register itself. It contacts no practice.
 */
export function liveRegister(key: string): LiveRegister {
  const headers = { Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`, Accept: 'application/json' };

  /** Null for "no such company". The API allows 600 requests in five minutes; a refusal is waited out. */
  async function get(path: string): Promise<unknown> {
    for (let attempt = 0; attempt < 6; attempt++) {
      const response = await fetch(`${API}${path}`, { headers });
      if (response.status === 404) return null;
      if (response.status === 429 || response.status >= 500) {
        await wait(Math.min(60_000, (Number(response.headers.get('retry-after')) || 5 * (attempt + 1)) * 1000));
        continue;
      }
      if (response.status === 401 || response.status === 403) throw new Error('Companies House refused the API key.');
      if (!response.ok) throw new Error(`Companies House answered ${response.status} for ${path}.`);
      return response.json();
    }
    throw new Error(`Companies House kept refusing ${path}.`);
  }

  return {
    async company(number): Promise<LiveCompany | null> {
      const raw = (await get(`/company/${encodeURIComponent(number)}`)) as {
        company_name?: unknown;
        company_status?: unknown;
        registered_office_address?: { postal_code?: unknown };
      } | null;
      if (!raw) return null;
      if (typeof raw.company_name !== 'string') throw new Error(`Companies House sent no name for company ${number}.`);
      const postcode = raw.registered_office_address?.postal_code;
      return {
        name: raw.company_name,
        status: typeof raw.company_status === 'string' ? raw.company_status : 'unknown',
        postcode: typeof postcode === 'string' ? postcode : null,
      };
    },

    async owners(number): Promise<LiveOwner[] | null> {
      const owners: LiveOwner[] = [];
      for (let start = 0; ; start += 100) {
        const raw = (await get(`/company/${encodeURIComponent(number)}/persons-with-significant-control?items_per_page=100&start_index=${start}`)) as {
          items?: { name?: unknown; ceased_on?: unknown; ceased?: unknown }[];
          total_results?: unknown;
        } | null;
        // A company with no owners on file answers 404 here; so does one that does not exist. Either way, nobody is named.
        if (!raw) return start === 0 ? [] : owners;
        const items = raw.items ?? [];
        for (const item of items) if (typeof item.name === 'string') owners.push({ name: item.name, ceased: Boolean(item.ceased_on) || item.ceased === true });
        if (items.length < 100 || owners.length >= Number(raw.total_results ?? 0)) return owners;
      }
    },
  };
}
