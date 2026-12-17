// Planet Hire retention: deletes applicants (row, pin, CV file) older than 24 months.
// Idempotent and takes no input: calling it can only delete data that is already due,
// so it needs no secret. Called nightly by pg_cron.
import { createClient } from "jsr:@supabase/supabase-js@2";

const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});
const MONTHS = 24;

Deno.serve(async () => {
  const cutoff = new Date();
  cutoff.setMonth(cutoff.getMonth() - MONTHS);
  let deleted = 0;
  for (let round = 0; round < 20; round++) {
    const { data, error } = await db.from("planet_hire_applicants")
      .select("id, cv_path").lt("created_at", cutoff.toISOString()).limit(100);
    if (error) return Response.json({ error: error.message }, { status: 500 });
    if (!data.length) break;
    const rm = await db.storage.from("planet-hire-cvs").remove(data.map((a) => a.cv_path));
    if (rm.error) return Response.json({ error: rm.error.message }, { status: 500 });
    const del = await db.from("planet_hire_applicants").delete().in("id", data.map((a) => a.id));
    if (del.error) return Response.json({ error: del.error.message }, { status: 500 });
    deleted += data.length;
  }
  // Pins without an applicant (e.g. left over after a failed save) are removed too.
  await db.rpc("planet_hire_prune_pins");
  // spent spam-guard puzzles only matter until they expire (15 min)
  await db.from("planet_hire_pow_used").delete().lt("used_at", new Date(Date.now() - 86400_000).toISOString());
  return Response.json({ ok: true, deleted, cutoff: cutoff.toISOString() });
});
