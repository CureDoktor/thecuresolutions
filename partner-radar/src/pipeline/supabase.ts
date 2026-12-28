import { createClient } from '@supabase/supabase-js';
import type { Publisher } from './publish';

/**
 * Publishes a run to Supabase, replacing the city's previous run. Uses the service-role
 * key, which never leaves the machine running the pipeline; the tables have row-level
 * security on and no policies, so nothing else can read or write them.
 */
export function supabasePublisher(): Publisher {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error('--supabase needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment');
  const db = createClient(url, key, { auth: { persistSession: false } });

  return {
    name: 'Supabase',
    async publish(run, details) {
      const run_row = {
        city_slug: run.city.slug,
        city_name: run.city.name,
        snapshot_date: run.sources.companies.snapshotDate,
        generated_at: run.generatedAt,
        summary: run,
      };
      const upserted = await db.from('radar_runs').upsert(run_row);
      if (upserted.error) throw new Error(`Supabase: ${upserted.error.message}`);

      // Replace the practices wholesale: a practice that dropped out of the list must not linger.
      const cleared = await db.from('radar_practices').delete().eq('city_slug', run.city.slug);
      if (cleared.error) throw new Error(`Supabase: ${cleared.error.message}`);
      const rows = details.map((detail) => ({ city_slug: run.city.slug, slug: detail.slug, rank: detail.rank, detail }));
      const inserted = await db.from('radar_practices').insert(rows);
      if (inserted.error) throw new Error(`Supabase: ${inserted.error.message}`);
    },
  };
}
