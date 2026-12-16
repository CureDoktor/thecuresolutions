// Planet Hire admin: add or remove recruiters. Caller must be a signed-in admin.
import { createClient } from "jsr:@supabase/supabase-js@2";

const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false, autoRefreshToken: false },
});

const ORIGINS = [
  /^https:\/\/(www\.)?thecuresolutions\.com$/,
  /^https:\/\/[a-z0-9-]+\.vercel\.app$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];
function cors(origin: string | null) {
  const ok = origin && ORIGINS.some((r) => r.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : "https://thecuresolutions.com",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Vary": "Origin",
  };
}
const json = (body: unknown, status: number, origin: string | null) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors(origin), "Content-Type": "application/json" } });

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

async function findUserByEmail(email: string) {
  for (let page = 1; page <= 20; page++) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage: 200 });
    if (error) throw error;
    const u = data.users.find((x) => x.email?.toLowerCase() === email);
    if (u) return u;
    if (data.users.length < 200) return null;
  }
  return null;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);

  const token = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!token) return json({ error: "unauthorized" }, 401, origin);
  const { data: who, error: whoErr } = await admin.auth.getUser(token);
  const me = who?.user?.email?.toLowerCase();
  if (whoErr || !me) return json({ error: "unauthorized" }, 401, origin);
  const { data: meRow } = await admin.from("planet_hire_recruiters").select("is_admin").eq("email", me).maybeSingle();
  if (!meRow?.is_admin) return json({ error: "forbidden" }, 403, origin);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: "bad_json" }, 400, origin); }
  const email = String(body.email ?? "").trim().toLowerCase();
  if (!EMAIL.test(email)) return json({ error: "email_invalid" }, 400, origin);

  if (body.action === "add") {
    const name = String(body.name ?? "").trim().slice(0, 80) || null;
    const password = String(body.password ?? "");
    let created = false;
    const existing = await findUserByEmail(email);
    if (!existing) {
      if (password.length < 10) return json({ error: "password_short" }, 400, origin);
      const { error } = await admin.auth.admin.createUser({ email, password, email_confirm: true });
      if (error) return json({ error: "create_failed", detail: error.message }, 400, origin);
      created = true;
    }
    const { error } = await admin.from("planet_hire_recruiters")
      .upsert({ email, name, is_admin: !!body.is_admin }, { onConflict: "email" });
    if (error) return json({ error: "save_failed", detail: error.message }, 500, origin);
    return json({ ok: true, created }, 200, origin);
  }

  if (body.action === "remove") {
    if (email === me) return json({ error: "cannot_remove_self" }, 400, origin);
    const { error } = await admin.from("planet_hire_recruiters").delete().eq("email", email);
    if (error) return json({ error: "remove_failed", detail: error.message }, 500, origin);
    const u = await findUserByEmail(email);
    if (u) await admin.auth.admin.deleteUser(u.id);
    return json({ ok: true }, 200, origin);
  }

  return json({ error: "unknown_action" }, 400, origin);
});
