// Planet Hire: accepts an application (multipart form), stores the CV in a
// private bucket, the applicant in a private table, and a coarse public pin.
import { createClient } from "jsr:@supabase/supabase-js@2";

const supabase = createClient(
  Deno.env.get("SUPABASE_URL")!,
  Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
  { auth: { persistSession: false } },
);

const BUCKET = "planet-hire-cvs";
const MAX_BYTES = 5 * 1024 * 1024;
const PER_IP_PER_HOUR = 3;
const PER_EMAIL_PER_DAY = 2;
const ALL_PER_HOUR = 1000; // site-wide cap, holds even if a client fakes its IP
// The repo is public, so never fall back to a fixed salt: use a server-only secret.
const SALT = Deno.env.get("PLANET_HIRE_SALT") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const ORIGINS = [
  /^https:\/\/(www\.)?thecuresolutions\.com$/,
  /^https:\/\/[a-z0-9-]+\.vercel\.app$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
];

function cors(origin: string | null) {
  const ok = origin && ORIGINS.some((r) => r.test(origin));
  return {
    "Access-Control-Allow-Origin": ok ? origin! : "https://thecuresolutions.com",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Vary": "Origin",
  };
}

const ROLE_AREAS = [
  "Frontend", "Backend", "Full-stack", "Mobile", "DevOps & Cloud", "Data & AI / ML",
  "QA & Testing", "Security", "Game development", "Embedded & IoT", "Design engineer", "Other",
];

function json(body: unknown, status: number, origin: string | null) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors(origin), "Content-Type": "application/json" },
  });
}

async function sha256(s: string) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, "0")).join("");
}

function clean(v: FormDataEntryValue | null, max: number) {
  return typeof v === "string" ? v.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

type Geo = { lat: number; lng: number; city: string | null; country: string | null; source: string };

async function fetchJson(url: string, ms = 3500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "planet-hire/1.0" } });
    return r.ok ? await r.json() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

async function geoFromCity(city: string): Promise<Geo | null> {
  if (!city) return null;
  const [name, ...rest] = city.split(",").map((s) => s.trim());
  const d = await fetchJson(
    `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(name)}&count=10&format=json`,
  );
  const results = d?.results ?? [];
  if (!results.length) return null;
  const hint = rest.join(" ").toLowerCase();
  const r = (hint && results.find((x: any) =>
    [x.country, x.country_code, x.admin1].some((v) => v && hint.includes(String(v).toLowerCase()))
  )) || results[0];
  return { lat: r.latitude, lng: r.longitude, city: r.name, country: r.country ?? null, source: "city" };
}

async function geoFromIp(ip: string): Promise<Geo | null> {
  if (!ip) return null;
  const a = await fetchJson(`https://ipwho.is/${encodeURIComponent(ip)}`);
  if (a?.success && typeof a.latitude === "number") {
    return { lat: a.latitude, lng: a.longitude, city: a.city ?? null, country: a.country ?? null, source: "ip" };
  }
  const b = await fetchJson(`https://ipapi.co/${encodeURIComponent(ip)}/json/`);
  if (b && typeof b.latitude === "number") {
    return { lat: b.latitude, lng: b.longitude, city: b.city ?? null, country: b.country_name ?? null, source: "ip" };
  }
  return null;
}

function sniff(bytes: Uint8Array): { ext: string; mime: string } | null {
  const h = (n: number) => bytes[n];
  if (h(0) === 0x25 && h(1) === 0x50 && h(2) === 0x44 && h(3) === 0x46) return { ext: "pdf", mime: "application/pdf" };
  if (h(0) === 0x50 && h(1) === 0x4b && h(2) === 0x03 && h(3) === 0x04) {
    return { ext: "docx", mime: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" };
  }
  if (h(0) === 0xd0 && h(1) === 0xcf && h(2) === 0x11 && h(3) === 0xe0) return { ext: "doc", mime: "application/msword" };
  return null;
}

const coarse = (n: number) => Math.round(n * 10) / 10;

// ---- spam guard: proof-of-work puzzle (ALTCHA-style) ----------------------------
// GET ?challenge=1 returns a puzzle signed with a server-only key. The browser must
// find `number` so that sha256(salt + number) === challenge. Puzzles expire after
// 15 minutes and are accepted once.
const POW_MAX = 120_000;
const POW_TTL_MS = 15 * 60_000;
const hmacKey = crypto.subtle.importKey(
  "raw", new TextEncoder().encode("pow:" + Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")),
  { name: "HMAC", hash: "SHA-256" }, false, ["sign"],
);
const toHex = (b: ArrayBuffer) => Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("");
async function hmac(s: string) {
  return toHex(await crypto.subtle.sign("HMAC", await hmacKey, new TextEncoder().encode(s)));
}
async function newChallenge() {
  const exp = Date.now() + POW_TTL_MS;
  const salt = toHex(crypto.getRandomValues(new Uint8Array(12)).buffer) + "." + exp + ".";
  const number = crypto.getRandomValues(new Uint32Array(1))[0] % (POW_MAX + 1);
  const challenge = await sha256(salt + number);
  return { algorithm: "SHA-256", salt, challenge, max: POW_MAX, signature: await hmac(challenge) };
}
async function checkPow(raw: FormDataEntryValue | null): Promise<boolean> {
  if (typeof raw !== "string" || raw.length > 600) return false;
  let p: any;
  try { p = JSON.parse(raw); } catch { return false; }
  const { salt, challenge, signature, number } = p ?? {};
  if (typeof salt !== "string" || typeof challenge !== "string" || typeof signature !== "string") return false;
  if (!Number.isInteger(number) || number < 0 || number > POW_MAX) return false;
  const exp = Number(salt.split(".")[1]);
  if (!exp || exp < Date.now()) return false;
  if (signature !== await hmac(challenge)) return false;
  if (await sha256(salt + number) !== challenge) return false;
  const { error } = await supabase.from("planet_hire_pow_used").insert({ challenge });
  return !error; // duplicate key = already used
}

Deno.serve(async (req) => {
  const origin = req.headers.get("origin");
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors(origin) });
  if (req.method === "GET" && new URL(req.url).searchParams.has("challenge")) {
    return json(await newChallenge(), 200, origin);
  }
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405, origin);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "bad_form" }, 400, origin);
  }

  // Honeypot: bots fill every field. Pretend success.
  if (clean(form.get("website"), 200)) return json({ ok: true }, 200, origin);

  // Spam guard first, so nothing else runs for requests without a solved puzzle.
  if (!(await checkPow(form.get("pow")))) return json({ error: "pow_invalid" }, 400, origin);

  const first = clean(form.get("first_name"), 80);
  const last = clean(form.get("last_name"), 80);
  const email = clean(form.get("email"), 254).toLowerCase();
  const city = clean(form.get("city"), 120);
  const phoneRaw = clean(form.get("phone"), 32);
  const phone = phoneRaw.replace(/[^\d+]/g, "");
  const address = clean(form.get("address"), 200) || null;
  const roleArea = clean(form.get("role_area"), 40);
  const roleTitle = clean(form.get("role_title"), 80);
  let portfolio = clean(form.get("portfolio_url"), 300) || null;
  if (portfolio && !/^https?:\/\//i.test(portfolio)) portfolio = "https://" + portfolio;
  const consent = form.get("consent") === "yes";
  const cv = form.get("cv");

  if (!first || !last) return json({ error: "name_required" }, 400, origin);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) return json({ error: "email_invalid" }, 400, origin);
  if (!/^\+?\d{6,15}$/.test(phone)) return json({ error: "phone_invalid" }, 400, origin);
  if (!city) return json({ error: "city_required" }, 400, origin);
  if (!ROLE_AREAS.includes(roleArea)) return json({ error: "role_area_required" }, 400, origin);
  if (roleTitle.length < 2) return json({ error: "role_title_required" }, 400, origin);
  if (portfolio) {
    try {
      const u = new URL(portfolio);
      if (!/^https?:$/.test(u.protocol) || !u.hostname.includes(".") || portfolio.length > 300) throw 0;
    } catch {
      return json({ error: "portfolio_invalid" }, 400, origin);
    }
  }
  if (!consent) return json({ error: "consent_required" }, 400, origin);
  if (!(cv instanceof File) || cv.size === 0) return json({ error: "cv_required" }, 400, origin);
  if (cv.size > MAX_BYTES) return json({ error: "cv_too_large" }, 400, origin);

  const bytes = new Uint8Array(await cv.arrayBuffer());
  const kind = sniff(bytes);
  if (!kind) return json({ error: "cv_type" }, 400, origin);

  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || req.headers.get("cf-connecting-ip") || "";
  const ipHash = ip ? await sha256(SALT + ip) : null;

  if (ipHash) {
    const since = new Date(Date.now() - 3600_000).toISOString();
    const { count } = await supabase.from("planet_hire_applicants")
      .select("id", { count: "exact", head: true })
      .eq("ip_hash", ipHash).gte("created_at", since);
    if ((count ?? 0) >= PER_IP_PER_HOUR) return json({ error: "rate_limited" }, 429, origin);
  }

  const hourAgo = new Date(Date.now() - 3600_000).toISOString();
  const dayAgo = new Date(Date.now() - 86400_000).toISOString();
  const [byEmail, all] = await Promise.all([
    supabase.from("planet_hire_applicants").select("id", { count: "exact", head: true })
      .eq("email", email).gte("created_at", dayAgo),
    supabase.from("planet_hire_applicants").select("id", { count: "exact", head: true })
      .gte("created_at", hourAgo),
  ]);
  if ((byEmail.count ?? 0) >= PER_EMAIL_PER_DAY || (all.count ?? 0) >= ALL_PER_HOUR) {
    return json({ error: "rate_limited" }, 429, origin);
  }

  const geo = (await geoFromCity(city)) ?? (await geoFromIp(ip));

  const id = crypto.randomUUID();
  const month = new Date().toISOString().slice(0, 7);
  const path = `${month}/${id}.${kind.ext}`;
  const up = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: kind.mime, upsert: false });
  if (up.error) {
    console.error("upload", up.error);
    return json({ error: "upload_failed" }, 500, origin);
  }

  let pin: { id: number; city: string | null; country: string | null; lat: number; lng: number; created_at: string } | null = null;
  if (geo) {
    const { data, error } = await supabase.from("planet_hire_pins")
      .insert({ lat: coarse(geo.lat), lng: coarse(geo.lng), city: geo.city, country: geo.country })
      .select("id, city, country, lat, lng, created_at").single();
    if (error) console.error("pin", error);
    else pin = data;
  }

  const { error } = await supabase.from("planet_hire_applicants").insert({
    id,
    first_name: first,
    last_name: last,
    email,
    phone: phoneRaw,
    address,
    role_area: roleArea,
    role_title: roleTitle,
    portfolio_url: portfolio,
    cv_path: path,
    city: city || geo?.city || null,
    country: geo?.country ?? null,
    lat: geo?.lat ?? null,
    lng: geo?.lng ?? null,
    geo_source: geo?.source ?? null,
    ip_hash: ipHash,
    consent_at: new Date().toISOString(),
    pin_id: pin?.id ?? null,
  });

  if (error) {
    console.error("applicant", error);
    await supabase.storage.from(BUCKET).remove([path]);
    if (pin) await supabase.from("planet_hire_pins").delete().eq("id", pin.id);
    return json({ error: "save_failed" }, 500, origin);
  }

  return json({ ok: true, pin }, 200, origin);
});
