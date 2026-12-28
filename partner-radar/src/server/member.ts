import 'server-only';
import { z } from 'zod';

/** The team list could not be consulted. Not the same as "not on it": the request should be tried again, not sent to sign in. */
export class MemberCheckError extends Error {}

const user = z.object({ id: z.uuid() });

/**
 * The team member a request comes from, or null for a request that is not from one.
 *
 * The browser sends the signed-in person's own Supabase token. It is checked the way the
 * rest of the team layer is: Supabase says whose token it is, and the row-level security
 * on `radar_members` says whether that person is on the team. No secret is involved.
 *
 * @throws MemberCheckError when Supabase cannot be reached or fails, so that an outage is
 *   never reported to somebody as "you are not signed in".
 */
export async function memberId(request: Request): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = /^Bearer ([\w.-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!url || !key || !token) return null;
  const headers = { apikey: key, Authorization: `Bearer ${token}` };

  const who = await ask(`${url}/auth/v1/user`, headers);
  if (!who) return null;
  const id = user.safeParse(who).data?.id;
  if (!id) return null;

  const rows = await ask(`${url}/rest/v1/radar_members?select=user_id&user_id=eq.${id}`, headers);
  return Array.isArray(rows) && rows.length === 1 ? id : null;
}

/** The JSON Supabase answers with, or null when it refuses the token. */
async function ask(url: string, headers: Record<string, string>): Promise<unknown> {
  const response = await fetch(url, { headers, cache: 'no-store' }).catch(() => null);
  if (!response || response.status >= 500) throw new MemberCheckError('The sign-in service could not be reached.');
  return response.ok ? response.json().catch(() => null) : null;
}
