import { describe, expect, it } from 'vitest';
import type { TeamBackend } from '@/team/backend';
import { TeamStore } from '@/team/store';
import { accountName, initials, signInAddress, type Member, type Note, type Session, type Tracking } from '@/team/types';

const ana: Member = { userId: 'user-ana', name: 'Ana Kovač' };
const ben: Member = { userId: 'user-ben', name: 'Ben Hart' };

/** A team database in memory, with switches to make it refuse things. */
function fakeBackend(options: { members?: Member[] } = {}) {
  const teamList = { down: false };
  const tracking = new Map<string, Tracking>();
  const notes: Note[] = [];
  let report: (session: Session | null) => void = () => {};
  const feeds = new Map<string, () => void>();
  const state = { failWrites: false, nextNoteId: 1 };

  const backend: TeamBackend = {
    watchSession(onChange) {
      report = onChange;
      onChange(null);
      return () => {};
    },
    async signIn() {},
    async signOut() {
      report(null);
    },
    async accessToken() {
      return null;
    },
    async members() {
      if (teamList.down) throw new Error('Could not reach the team database.');
      return options.members ?? [ana, ben];
    },
    async city(city) {
      return { tracking: [...tracking.values()].filter((t) => t.city === city), notes: notes.filter((n) => n.city === city) };
    },
    async saveTracking(practice, change) {
      if (state.failWrites) throw new Error('The team database refused that.');
      const key = `${practice.city}|${practice.practiceKey}`;
      // Like the table: only the fields given are written, the rest keep what is stored or take the defaults.
      const stored = tracking.get(key);
      const saved: Tracking = {
        ...practice,
        stage: stored?.stage ?? 'new',
        ownerId: stored?.ownerId ?? null,
        ...change,
        updatedBy: 'user-ana',
        updatedAt: '2026-12-28T10:00:00.000Z',
      };
      tracking.set(key, saved);
      return saved;
    },
    async addNote(note) {
      if (state.failWrites) throw new Error('The team database refused that.');
      const saved: Note = {
        id: state.nextNoteId++,
        city: note.city,
        practiceKey: note.practiceKey,
        body: note.body,
        authorId: note.authorId,
        createdAt: `2026-12-28T10:0${state.nextNoteId}:00.000Z`,
      };
      notes.push(saved);
      return saved;
    },
    async deleteNote(id) {
      if (state.failWrites) throw new Error('The team database refused that.');
      notes.splice(
        notes.findIndex((n) => n.id === id),
        1,
      );
    },
    watchCity(city, onChange) {
      feeds.set(city, onChange);
      return () => feeds.delete(city);
    },
  };

  return {
    backend,
    state,
    teamList,
    tracking,
    notes,
    signInAs: (member: Member) => report({ userId: member.userId, email: `${member.name.split(' ')[0]?.toLowerCase()}@example.test` }),
    /** A teammate changed something: the live feed fires. */
    teammateChanged: (city: string) => feeds.get(city)?.(),
    feeds,
  };
}

/** Lets every promise already queued run. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function readyStore(fake = fakeBackend()) {
  const store = new TeamStore(() => fake.backend);
  store.subscribe(() => {});
  store.watch('liverpool');
  fake.signInAs(ana);
  await settle();
  return { store, fake };
}

describe('who can use the team layer', () => {
  it('is off, and never connects, when no team database is configured', () => {
    const store = new TeamStore(null);
    store.subscribe(() => {});
    expect(store.getSnapshot().status).toBe('off');
    expect(store.getServerSnapshot().status).toBe('off');
  });

  it('starts by not knowing, then learns that nobody is signed in', async () => {
    const fake = fakeBackend();
    const store = new TeamStore(() => fake.backend);
    expect(store.getSnapshot().status).toBe('loading');
    store.subscribe(() => {});
    await settle();
    expect(store.getSnapshot().status).toBe('signed-out');
  });

  it('lets a team member in, and loads the city they are looking at', async () => {
    const { store, fake } = await readyStore();
    const state = store.getSnapshot();
    expect(state.status).toBe('ready');
    expect(state.me).toEqual(ana);
    expect(state.cities.liverpool?.loaded).toBe(true);
    expect(fake.feeds.has('liverpool')).toBe(true);
  });

  it('keeps out an account that is not on the team list', async () => {
    const fake = fakeBackend({ members: [] });
    const store = new TeamStore(() => fake.backend);
    store.subscribe(() => {});
    store.watch('liverpool');
    fake.signInAs(ana);
    await settle();
    expect(store.getSnapshot().status).toBe('not-member');
    expect(store.getSnapshot().cities.liverpool).toBeUndefined();
    await store.setStage('liverpool', '08299867', 'contacted');
    expect(fake.tracking.size).toBe(0);
  });

  it('says the team list could not be read, not that the account is off it, and tries again when asked', async () => {
    const fake = fakeBackend();
    fake.teamList.down = true;
    const store = new TeamStore(() => fake.backend);
    store.subscribe(() => {});
    fake.signInAs(ana);
    await settle();
    expect(store.getSnapshot()).toMatchObject({ status: 'unavailable', me: null, problem: 'Could not reach the team database.' });

    fake.teamList.down = false;
    store.retry();
    await settle();
    expect(store.getSnapshot()).toMatchObject({ status: 'ready', me: ana, problem: null });
  });

  it('forgets everything on sign-out', async () => {
    const { store } = await readyStore();
    await store.setStage('liverpool', '08299867', 'contacted');
    await store.signOut();
    await settle();
    const state = store.getSnapshot();
    expect(state.status).toBe('signed-out');
    expect(state.cities).toEqual({});
    expect(state.me).toBeNull();
  });
});

describe('recording a stage and an owner', () => {
  it('shows the change at once, then keeps what the database stored', async () => {
    const { store } = await readyStore();
    const saving = store.setStage('liverpool', '08299867', 'contacted');
    expect(store.getSnapshot().cities.liverpool?.tracking['08299867']?.stage).toBe('contacted');
    await saving;
    expect(store.getSnapshot().cities.liverpool?.tracking['08299867']).toMatchObject({
      stage: 'contacted',
      ownerId: null,
      updatedAt: '2026-12-28T10:00:00.000Z',
    });
  });

  it('changes the owner without touching the stage', async () => {
    const { store } = await readyStore();
    await store.setStage('liverpool', '08299867', 'talking');
    await store.setOwner('liverpool', '08299867', ana.userId);
    expect(store.getSnapshot().cities.liverpool?.tracking['08299867']).toMatchObject({ stage: 'talking', ownerId: ana.userId });
  });

  it('does not undo a teammate’s change that it has not seen yet', async () => {
    const { store, fake } = await readyStore();
    await store.setStage('liverpool', '08299867', 'contacted');
    // Ben moves the practice on; the live feed has not delivered it to this screen yet.
    fake.tracking.set('liverpool|08299867', { ...(fake.tracking.get('liverpool|08299867') as Tracking), stage: 'talking' });
    await store.setOwner('liverpool', '08299867', ana.userId);
    expect(fake.tracking.get('liverpool|08299867')).toMatchObject({ stage: 'talking', ownerId: ana.userId });
    expect(store.getSnapshot().cities.liverpool?.tracking['08299867']).toMatchObject({ stage: 'talking', ownerId: ana.userId });
  });

  it('puts things back and says why when the database refuses', async () => {
    const { store, fake } = await readyStore();
    await store.setStage('liverpool', '08299867', 'contacted');
    fake.state.failWrites = true;
    await store.setStage('liverpool', '08299867', 'partner');
    const state = store.getSnapshot();
    expect(state.cities.liverpool?.tracking['08299867']?.stage).toBe('contacted');
    expect(state.problem).toBe('The team database refused that.');
  });

  it('leaves no trace of a first change that was refused', async () => {
    const { store, fake } = await readyStore();
    fake.state.failWrites = true;
    await store.setOwner('liverpool', '08299867', ana.userId);
    expect(store.getSnapshot().cities.liverpool?.tracking['08299867']).toBeUndefined();
  });

  it('picks up a teammate’s change from the live feed', async () => {
    const { store, fake } = await readyStore();
    fake.tracking.set('liverpool|05068799', {
      city: 'liverpool',
      practiceKey: '05068799',
      stage: 'partner',
      ownerId: ben.userId,
      updatedBy: ben.userId,
      updatedAt: '2026-12-28T11:00:00.000Z',
    });
    fake.teammateChanged('liverpool');
    await settle();
    expect(store.getSnapshot().cities.liverpool?.tracking['05068799']).toMatchObject({ stage: 'partner', ownerId: ben.userId });
  });
});

describe('notes', () => {
  it('saves a trimmed note and lists the newest first', async () => {
    const { store } = await readyStore();
    expect(await store.addNote('liverpool', '08299867', '  Called. Asked for an email.  ')).toBe(true);
    expect(await store.addNote('liverpool', '08299867', 'Emailed the details.')).toBe(true);
    expect(store.getSnapshot().cities.liverpool?.notes['08299867']?.map((n) => n.body)).toEqual(['Emailed the details.', 'Called. Asked for an email.']);
  });

  it('refuses an empty note without asking the database', async () => {
    const { store, fake } = await readyStore();
    expect(await store.addNote('liverpool', '08299867', '   ')).toBe(false);
    expect(fake.notes).toHaveLength(0);
  });

  it('tells the form when a note was not saved, so the text is not lost', async () => {
    const { store, fake } = await readyStore();
    fake.state.failWrites = true;
    expect(await store.addNote('liverpool', '08299867', 'Called.')).toBe(false);
    expect(store.getSnapshot().problem).toBe('The team database refused that.');
  });

  it('brings a note back if deleting it fails', async () => {
    const { store, fake } = await readyStore();
    await store.addNote('liverpool', '08299867', 'Called.');
    const note = store.getSnapshot().cities.liverpool?.notes['08299867']?.[0];
    if (!note) throw new Error('note missing');
    fake.state.failWrites = true;
    await store.deleteNote(note);
    expect(store.getSnapshot().cities.liverpool?.notes['08299867']).toHaveLength(1);
    fake.state.failWrites = false;
    await store.deleteNote(note);
    expect(store.getSnapshot().cities.liverpool?.notes['08299867']).toHaveLength(0);
  });
});

describe('signing in with a username', () => {
  it('keeps an email address as typed and turns a username into an address that cannot receive mail', () => {
    expect(signInAddress(' ana@capzy.example ')).toBe('ana@capzy.example');
    expect(signInAddress('Admin')).toBe('admin@partner-radar.invalid');
  });

  it('shows a username account by its username', () => {
    expect(accountName('admin@partner-radar.invalid')).toBe('admin');
    expect(accountName('ana@capzy.example')).toBe('ana@capzy.example');
  });

  it('passes the address, not what was typed, to the auth service', async () => {
    const seen: string[] = [];
    const unused = (): never => {
      throw new Error('not used');
    };
    const backend: TeamBackend = {
      watchSession(onChange) {
        onChange(null);
        return () => {};
      },
      async signIn(email) {
        seen.push(email);
      },
      async signOut() {},
      accessToken: async () => null,
      members: async () => [],
      city: async () => ({ tracking: [], notes: [] }),
      saveTracking: unused,
      addNote: unused,
      deleteNote: unused,
      watchCity: () => () => {},
    };
    const store = new TeamStore(() => backend);
    await store.signIn('admin', 'secret');
    expect(seen).toEqual(['admin@partner-radar.invalid']);
  });
});

describe('initials', () => {
  it('takes the first and last name', () => {
    expect(initials('Ana Kovač')).toBe('AK');
    expect(initials('Mary Jane Hart')).toBe('MH');
    expect(initials('Cher')).toBe('C');
  });
});
