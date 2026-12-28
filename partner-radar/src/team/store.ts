import type { TeamBackend } from './backend';
import { signInAddress, type Member, type Note, type Session, type Stage, type Tracking } from './types';

/**
 * - `off`: no team database is configured; the app shows the list alone.
 * - `loading`: finding out whether anyone is signed in.
 * - `signed-out`: nobody is signed in.
 * - `not-member`: signed in, but the account is not on the team list.
 * - `unavailable`: signed in, but the team list could not be read, so nothing is known about the account. See `problem`.
 * - `ready`: a team member is signed in.
 */
export type TeamStatus = 'off' | 'loading' | 'signed-out' | 'not-member' | 'unavailable' | 'ready';

export interface CityTeam {
  loaded: boolean;
  /** By practice key. */
  tracking: Record<string, Tracking>;
  /** By practice key, newest first. */
  notes: Record<string, Note[]>;
}

export interface TeamState {
  status: TeamStatus;
  email: string | null;
  me: Member | null;
  /** By user id. */
  members: Record<string, Member>;
  /** By city slug. */
  cities: Record<string, CityTeam>;
  /** The last thing that went wrong, worded for a person. Cleared by the next success. */
  problem: string | null;
}

const EMPTY_CITY: CityTeam = { loaded: false, tracking: {}, notes: {} };

const initialState = (status: TeamStatus): TeamState => ({ status, email: null, me: null, members: {}, cities: {}, problem: null });

const message = (error: unknown): string => (error instanceof Error ? error.message : 'Something went wrong. Try again.');

/**
 * The team layer's state, held outside React so the list, the dossier and the top bar
 * all read one copy. Changes are applied at once and undone if the database refuses
 * them, so the interface never waits on the network to respond to a click.
 */
export class TeamStore {
  private state: TeamState;
  private readonly initial: TeamState;
  private readonly listeners = new Set<() => void>();
  private backend: TeamBackend | null = null;
  private userId: string | null = null;
  private session: Session | null = null;
  /** City slug → how many components are watching it, and how to stop the live feed. */
  private readonly watched = new Map<string, { count: number; stop: (() => void) | null }>();

  constructor(private readonly connect: (() => TeamBackend) | null) {
    this.initial = initialState(connect ? 'loading' : 'off');
    this.state = this.initial;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    this.start();
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): TeamState => this.state;
  /** What the server renders: nothing is known about the visitor there. */
  getServerSnapshot = (): TeamState => this.initial;

  private set(change: Partial<TeamState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  private start(): void {
    if (this.backend || !this.connect) return;
    this.backend = this.connect();
    this.backend.watchSession((session) => void this.onSession(session));
  }

  private async onSession(session: Session | null): Promise<void> {
    const backend = this.backend;
    if (!backend) return;
    // A refreshed token for the same person changes nothing, unless the last attempt to read the team list failed.
    if (session && session.userId === this.userId && this.state.status !== 'loading' && this.state.status !== 'unavailable') return;
    this.session = session;
    this.userId = session?.userId ?? null;
    this.stopFeeds();
    if (!session) {
      this.set({ ...initialState('signed-out') });
      return;
    }
    try {
      const members = await backend.members();
      if (this.userId !== session.userId) return; // signed out, or someone else signed in, while this was in flight
      const byId = Object.fromEntries(members.map((m) => [m.userId, m]));
      const me = byId[session.userId] ?? null;
      this.set({ status: me ? 'ready' : 'not-member', email: session.email, me, members: byId, cities: {}, problem: null });
      if (me) for (const city of this.watched.keys()) this.follow(city);
    } catch (error) {
      // Not `not-member`: the list was not read, so that would be a claim about the account that nobody checked.
      if (this.userId === session.userId) this.set({ status: 'unavailable', email: session.email, me: null, members: {}, cities: {}, problem: message(error) });
    }
  }

  /** Reads the team list again after it could not be read. */
  retry(): void {
    if (this.state.status !== 'unavailable' || !this.session) return;
    this.set({ status: 'loading', problem: null });
    void this.onSession(this.session);
  }

  /** Signs in with an email address or a username. */
  signIn(name: string, password: string): Promise<void> {
    this.start();
    if (!this.backend) return Promise.reject(new Error('Team tracking is not set up for this site.'));
    return this.backend.signIn(signInAddress(name), password);
  }

  async signOut(): Promise<void> {
    await this.backend?.signOut();
  }

  /** The signed-in person's token, to send to this site's own server. */
  async accessToken(): Promise<string | null> {
    return (await this.backend?.accessToken()) ?? null;
  }

  /** Keeps a city's tracking loaded and live while something on screen needs it. Returns a function to stop. */
  watch(city: string): () => void {
    const entry = this.watched.get(city) ?? { count: 0, stop: null };
    entry.count++;
    this.watched.set(city, entry);
    if (entry.count === 1 && this.state.status === 'ready') this.follow(city);
    return () => {
      entry.count--;
      if (entry.count > 0) return;
      entry.stop?.();
      this.watched.delete(city);
    };
  }

  private follow(city: string): void {
    const entry = this.watched.get(city);
    if (!entry || !this.backend) return;
    entry.stop?.();
    entry.stop = this.backend.watchCity(city, () => void this.load(city));
    void this.load(city);
  }

  private stopFeeds(): void {
    for (const entry of this.watched.values()) {
      entry.stop?.();
      entry.stop = null;
    }
  }

  private async load(city: string): Promise<void> {
    if (!this.backend || this.state.status !== 'ready') return;
    const userId = this.userId;
    try {
      const { tracking, notes } = await this.backend.city(city);
      if (this.userId !== userId) return;
      const byPractice: Record<string, Note[]> = {};
      for (const note of [...notes].sort((a, b) => b.createdAt.localeCompare(a.createdAt) || b.id - a.id)) {
        (byPractice[note.practiceKey] ??= []).push(note);
      }
      this.putCity(city, { loaded: true, tracking: Object.fromEntries(tracking.map((t) => [t.practiceKey, t])), notes: byPractice });
    } catch (error) {
      this.set({ problem: message(error) });
    }
  }

  private city(city: string): CityTeam {
    return this.state.cities[city] ?? EMPTY_CITY;
  }

  private putCity(city: string, next: CityTeam): void {
    this.set({ cities: { ...this.state.cities, [city]: next } });
  }

  private putTracking(city: string, practiceKey: string, tracking: Tracking | null): void {
    const current = this.city(city);
    const { [practiceKey]: _removed, ...rest } = current.tracking;
    this.putCity(city, { ...current, tracking: tracking ? { ...rest, [practiceKey]: tracking } : rest });
  }

  setStage(city: string, practiceKey: string, stage: Stage): Promise<void> {
    return this.change(city, practiceKey, { stage });
  }

  /** Assigns the practice to a teammate, or to nobody. */
  setOwner(city: string, practiceKey: string, ownerId: string | null): Promise<void> {
    return this.change(city, practiceKey, { ownerId });
  }

  private async change(city: string, practiceKey: string, change: Partial<Pick<Tracking, 'stage' | 'ownerId'>>): Promise<void> {
    const me = this.state.me;
    if (!this.backend || !me) return;
    const before = this.city(city).tracking[practiceKey] ?? null;
    const next: Tracking = {
      city,
      practiceKey,
      stage: before?.stage ?? 'new',
      ownerId: before?.ownerId ?? null,
      ...change,
      updatedBy: me.userId,
      updatedAt: new Date().toISOString(),
    };
    this.putTracking(city, practiceKey, next);
    this.set({ problem: null });
    try {
      this.putTracking(city, practiceKey, await this.backend.saveTracking({ city, practiceKey }, change));
    } catch (error) {
      this.putTracking(city, practiceKey, before);
      this.set({ problem: message(error) });
    }
  }

  /** Adds a note. Resolves to whether it was saved, so a form knows whether to clear itself. */
  async addNote(city: string, practiceKey: string, text: string): Promise<boolean> {
    const me = this.state.me;
    const body = text.trim();
    if (!this.backend || !me || !body) return false;
    try {
      const note = await this.backend.addNote({ city, practiceKey, body, authorId: me.userId });
      const current = this.city(city);
      // The live feed may have delivered the same note already.
      const others = (current.notes[practiceKey] ?? []).filter((n) => n.id !== note.id);
      this.putCity(city, { ...current, notes: { ...current.notes, [practiceKey]: [note, ...others] } });
      this.set({ problem: null });
      return true;
    } catch (error) {
      this.set({ problem: message(error) });
      return false;
    }
  }

  async deleteNote(note: Note): Promise<void> {
    if (!this.backend) return;
    const current = this.city(note.city);
    const before = current.notes[note.practiceKey] ?? [];
    this.putCity(note.city, { ...current, notes: { ...current.notes, [note.practiceKey]: before.filter((n) => n.id !== note.id) } });
    try {
      await this.backend.deleteNote(note.id);
      this.set({ problem: null });
    } catch (error) {
      const now = this.city(note.city);
      this.putCity(note.city, { ...now, notes: { ...now.notes, [note.practiceKey]: before } });
      this.set({ problem: message(error) });
    }
  }
}
