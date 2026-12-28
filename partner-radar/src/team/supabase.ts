import { createClient } from '@supabase/supabase-js';
import { z } from 'zod';
import type { TeamBackend } from './backend';
import { STAGES, type Note, type Tracking } from './types';

const stage = z.enum(STAGES.map((s) => s.key) as [Tracking['stage'], ...Tracking['stage'][]]);

const trackingRow = z
  .object({
    city_slug: z.string(),
    practice_key: z.string(),
    stage,
    owner_id: z.string().nullable(),
    updated_by: z.string().nullable(),
    updated_at: z.string(),
  })
  .transform((r): Tracking => ({
    city: r.city_slug,
    practiceKey: r.practice_key,
    stage: r.stage,
    ownerId: r.owner_id,
    updatedBy: r.updated_by,
    updatedAt: r.updated_at,
  }));

const noteRow = z
  .object({ id: z.number(), city_slug: z.string(), practice_key: z.string(), body: z.string(), author_id: z.string().nullable(), created_at: z.string() })
  .transform((r): Note => ({ id: r.id, city: r.city_slug, practiceKey: r.practice_key, body: r.body, authorId: r.author_id, createdAt: r.created_at }));

const memberRow = z.object({ user_id: z.string(), display_name: z.string() }).transform((r) => ({ userId: r.user_id, name: r.display_name }));

const TRACKING_COLUMNS = 'city_slug, practice_key, stage, owner_id, updated_by, updated_at';
const NOTE_COLUMNS = 'id, city_slug, practice_key, body, author_id, created_at';

const UNREACHABLE = 'Could not reach the team database. Check your connection and try again.';
const NOT_ALLOWED = 'The team database refused that. Your account may have been taken off the team list.';
const FAILED = 'The team database could not do that. Try again; if it keeps happening, the site needs looking at.';

/**
 * Words a database failure for a person, without leaking table names or codes. The three
 * cases need different things from them: a retry, a word with whoever keeps the team
 * list, or a report. The database's own account goes to the console for whoever looks.
 */
function failure(error: { message?: string; code?: string } | null): Error {
  console.error('Team database:', error?.code ?? 'no code', error?.message ?? '');
  if (error?.code === '42501' || error?.code === 'PGRST301') return new Error(NOT_ALLOWED);
  // The client reports a request that never got an answer with no code at all.
  return new Error(error?.code ? FAILED : UNREACHABLE);
}

/**
 * The team layer on Supabase. It runs in the browser with the publishable key and the
 * signed-in person's own session; what they may read and write is decided by the
 * row-level security policies in `supabase/migrations`, not by this code.
 */
export function supabaseBackend(url: string, publishableKey: string): TeamBackend {
  const db = createClient(url, publishableKey);

  return {
    watchSession(onChange) {
      const { data } = db.auth.onAuthStateChange((_event, session) => {
        // Supabase holds a lock while this callback runs; hand off before anything queries the database.
        setTimeout(() => onChange(session ? { userId: session.user.id, email: session.user.email ?? '' } : null), 0);
      });
      return () => data.subscription.unsubscribe();
    },

    async signIn(email, password) {
      const { error } = await db.auth.signInWithPassword({ email, password });
      if (!error) return;
      throw new Error(error.status === 400 ? 'That name and password do not match an account.' : UNREACHABLE);
    },

    async signOut() {
      await db.auth.signOut();
    },

    async accessToken() {
      const { data } = await db.auth.getSession();
      return data.session?.access_token ?? null;
    },

    async members() {
      const { data, error } = await db.from('radar_members').select('user_id, display_name');
      if (error) throw failure(error);
      return z.array(memberRow).parse(data);
    },

    async city(city) {
      const [tracking, notes] = await Promise.all([
        db.from('radar_tracking').select(TRACKING_COLUMNS).eq('city_slug', city),
        db.from('radar_notes').select(NOTE_COLUMNS).eq('city_slug', city).order('created_at', { ascending: false }),
      ]);
      if (tracking.error || notes.error) throw failure(tracking.error ?? notes.error);
      return { tracking: z.array(trackingRow).parse(tracking.data), notes: z.array(noteRow).parse(notes.data) };
    },

    async saveTracking(practice, change) {
      // Only the columns named here are written; on a first change the others take the table's defaults.
      const row = {
        city_slug: practice.city,
        practice_key: practice.practiceKey,
        ...(change.stage === undefined ? {} : { stage: change.stage }),
        ...(change.ownerId === undefined ? {} : { owner_id: change.ownerId }),
      };
      const { data, error } = await db.from('radar_tracking').upsert(row).select(TRACKING_COLUMNS).single();
      if (error) throw failure(error);
      return trackingRow.parse(data);
    },

    async addNote(note) {
      const { data, error } = await db
        .from('radar_notes')
        .insert({ city_slug: note.city, practice_key: note.practiceKey, body: note.body, author_id: note.authorId })
        .select(NOTE_COLUMNS)
        .single();
      if (error) throw failure(error);
      return noteRow.parse(data);
    },

    async deleteNote(id) {
      const { error } = await db.from('radar_notes').delete().eq('id', id);
      if (error) throw failure(error);
    },

    watchCity(city, onChange) {
      // Changes made while the feed was down are never delivered, so its return is itself a reason to look again.
      let dropped = false;
      const channel = db
        .channel(`radar:${city}`)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'radar_tracking', filter: `city_slug=eq.${city}` }, onChange)
        // Not filtered by city: a deleted row arrives with its id alone, so a filter would hide deletions.
        .on('postgres_changes', { event: '*', schema: 'public', table: 'radar_notes' }, onChange)
        .subscribe((state) => {
          if (state === 'CHANNEL_ERROR' || state === 'TIMED_OUT') dropped = true;
          else if (state === 'SUBSCRIBED' && dropped) {
            dropped = false;
            onChange();
          }
        });
      return () => void db.removeChannel(channel);
    },
  };
}
