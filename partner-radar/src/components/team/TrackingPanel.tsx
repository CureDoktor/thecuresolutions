'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useId, useState, type FormEvent } from 'react';
import { team, useCityTeam, useTeam } from '@/team';
import { STAGES, type Stage } from '@/team/types';
import styles from './TrackingPanel.module.css';

const when = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const NOTE_MAX = 2000;

/**
 * What the team has recorded about one practice: its stage, who has taken it, and notes.
 * A record only: nothing here contacts the practice.
 */
export function TrackingPanel({ city, practiceKey, practiceName }: { city: string; practiceKey: string; practiceName: string }) {
  const { status, me, email, members, problem } = useTeam();
  const cityTeam = useCityTeam(city);
  const pathname = usePathname();
  const stageId = useId();
  const noteId = useId();
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);

  if (status === 'off') return null;

  const tracking = cityTeam.tracking[practiceKey];
  const notes = cityTeam.notes[practiceKey] ?? [];
  const owner = tracking?.ownerId ? members[tracking.ownerId] : undefined;
  const nameOf = (userId: string | null) => (userId ? (members[userId]?.name ?? 'A former teammate') : 'A former teammate');

  async function addNote(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    const saved = await team.addNote(city, practiceKey, draft);
    setSaving(false);
    if (saved) setDraft('');
  }

  return (
    <section className={styles.panel} aria-label={`Team tracking for ${practiceName}`}>
      <h2 className={styles.title}>Team</h2>

      {status === 'loading' && <div className={styles.placeholder} aria-busy="true" aria-label="Loading" />}

      {status === 'signed-out' && (
        <p className={styles.quiet}>
          <Link href={`/sign-in?next=${encodeURIComponent(pathname)}`}>Sign in</Link> to record where your team has got to with this practice.
        </p>
      )}

      {status === 'not-member' && (
        <p className={styles.quiet}>
          You are signed in as {email}, but that account is not on the team list yet. Ask whoever looks after Partner Radar to add you.
        </p>
      )}

      {status === 'unavailable' && (
        <p className={styles.quiet} role="alert">
          {problem ?? 'The team database could not be reached.'}{' '}
          <button type="button" className={styles.retry} onClick={() => team.retry()}>
            Try again
          </button>
        </p>
      )}

      {status === 'ready' && me && (
        <>
          {!cityTeam.loaded ? (
            <div className={styles.placeholder} aria-busy="true" aria-label="Loading" />
          ) : (
            <>
              <div className={styles.field}>
                <label htmlFor={stageId}>Stage</label>
                <select
                  id={stageId}
                  className={styles.select}
                  value={tracking?.stage ?? 'new'}
                  onChange={(event) => void team.setStage(city, practiceKey, event.target.value as Stage)}
                >
                  {STAGES.map((stage) => (
                    <option key={stage.key} value={stage.key}>
                      {stage.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.field}>
                <span>Taken by</span>
                <span className={styles.owner}>
                  {owner ? owner.name : 'Nobody yet'}
                  {tracking?.ownerId === me.userId ? (
                    <button type="button" className={styles.link} onClick={() => void team.setOwner(city, practiceKey, null)}>
                      Hand back
                    </button>
                  ) : (
                    <button type="button" className={styles.link} onClick={() => void team.setOwner(city, practiceKey, me.userId)}>
                      {owner ? 'Take over' : 'Take it'}
                    </button>
                  )}
                </span>
              </div>

              {tracking && (
                <p className={styles.stamp}>
                  Last changed by {nameOf(tracking.updatedBy)}, <time dateTime={tracking.updatedAt}>{when.format(new Date(tracking.updatedAt))}</time>
                </p>
              )}

              <form className={styles.form} onSubmit={addNote}>
                <label htmlFor={noteId}>Add a note</label>
                <textarea
                  id={noteId}
                  className={styles.textarea}
                  rows={3}
                  maxLength={NOTE_MAX}
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  placeholder="What was said, and what happens next"
                />
                <button type="submit" className={styles.save} disabled={saving || draft.trim() === ''}>
                  {saving ? 'Saving' : 'Save note'}
                </button>
              </form>

              {problem && (
                <p className={styles.problem} role="alert">
                  {problem}
                </p>
              )}

              {notes.length > 0 && (
                <ol className={styles.notes} aria-label="Notes, newest first">
                  {notes.map((note) => (
                    <li key={note.id}>
                      <p className={styles.noteBody}>{note.body}</p>
                      <p className={styles.noteMeta}>
                        <span>
                          {nameOf(note.authorId)}, <time dateTime={note.createdAt}>{when.format(new Date(note.createdAt))}</time>
                        </span>
                        {note.authorId === me.userId && (
                          <button type="button" className={styles.link} onClick={() => void team.deleteNote(note)}>
                            Delete
                          </button>
                        )}
                      </p>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}
        </>
      )}
    </section>
  );
}
