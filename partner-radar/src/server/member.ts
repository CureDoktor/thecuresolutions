import 'server-only';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * The team member a request comes from, or null.
 *
 * The browser sends the signed-in person's own Supabase token. It is checked the way the
 * rest of the team layer is: Supabase says whose token it is, and the row-level security
 * on `radar_members` says whether that person is on the team. No secret is involved.
 */
export async function memberId(request: Request): Promise<string | null> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const token = /^Bearer ([\w.-]+)$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (!url || !key || !token) return null;
  const headers = { apikey: key, Authorization: `Bearer ${token}` };

  const who = await fetch(`${url}/auth/v1/user`, { headers, cache: 'no-store' }).catch(() => null);
  if (!who?.ok) return null;
  const id: unknown = ((await who.json().catch(() => null)) as { id?: unknown } | null)?.id;
  if (typeof id !== 'string' || !UUID.test(id)) return null;

  const rows = await fetch(`${url}/rest/v1/radar_members?select=user_id&user_id=eq.${id}`, { headers, cache: 'no-store' }).catch(() => null);
  if (!rows?.ok) return null;
  const list: unknown = await rows.json().catch(() => null);
  return Array.isArray(list) && list.length === 1 ? id : null;
}
