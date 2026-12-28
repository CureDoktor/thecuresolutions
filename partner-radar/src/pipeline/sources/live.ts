import { z } from 'zod';
import type { LiveCompany, LiveOwner, LiveRegister } from '@/domain/livecheck';

// What is read of the API's answers. A field that is missing or of another type is treated as absent, never guessed.
const text = z.string().optional().catch(undefined);
const companyProfile = z.object({
  company_name: text,
  company_status: text,
  registered_office_address: z.object({ postal_code: text }).optional().catch(undefined),
});
const ownersPage = z.object({
  items: z.array(z.object({ name: text, ceased_on: z.unknown().optional(), ceased: z.unknown().optional() })).default([]),
  total_results: z.number().default(0).catch(0),
});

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
      const answer = await get(`/company/${encodeURIComponent(number)}`);
      if (answer === null) return null;
      const raw = companyProfile.safeParse(answer).data;
      if (!raw?.company_name) throw new Error(`Companies House sent no name for company ${number}.`);
      return { name: raw.company_name, status: raw.company_status ?? 'unknown', postcode: raw.registered_office_address?.postal_code ?? null };
    },

    async owners(number): Promise<LiveOwner[] | null> {
      const owners: LiveOwner[] = [];
      for (let start = 0; ; start += 100) {
        const answer = await get(`/company/${encodeURIComponent(number)}/persons-with-significant-control?items_per_page=100&start_index=${start}`);
        // A company with no owners on file answers 404 here; so does one that does not exist. Either way, nobody is named.
        if (answer === null) return start === 0 ? [] : owners;
        const page = ownersPage.safeParse(answer);
        if (!page.success) throw new Error(`Companies House sent owners for company ${number} in a form that could not be read.`);
        const { items, total_results: total } = page.data;
        for (const item of items) if (item.name) owners.push({ name: item.name, ceased: Boolean(item.ceased_on) || item.ceased === true });
        if (items.length < 100 || owners.length >= total) return owners;
      }
    },
  };
}
