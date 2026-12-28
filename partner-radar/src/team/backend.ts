import type { Member, Note, Session, Tracking } from './types';

/**
 * Everything the team layer needs from wherever its data lives. The store is written
 * against this, so it can be tested without a database and the database can change
 * without the store noticing.
 *
 * Every method that fails rejects with an `Error` whose message is fit to show a person.
 */
export interface TeamBackend {
  /** Reports the current session at once, and again whenever it changes. Returns a function that stops it. */
  watchSession(onChange: (session: Session | null) => void): () => void;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  /** The signed-in person's token, for the site's own server to check who is asking. Null when signed out. */
  accessToken(): Promise<string | null>;
  /** The team list. Empty for an account that is not on it. */
  members(): Promise<Member[]>;
  city(city: string): Promise<{ tracking: Tracking[]; notes: Note[] }>;
  saveTracking(change: Pick<Tracking, 'city' | 'practiceKey' | 'stage' | 'ownerId'>): Promise<Tracking>;
  addNote(note: Pick<Note, 'city' | 'practiceKey' | 'body'> & { authorId: string }): Promise<Note>;
  deleteNote(id: number): Promise<void>;
  /** Calls back when a teammate changes something in the city. Returns a function that stops it. */
  watchCity(city: string, onChange: () => void): () => void;
}
