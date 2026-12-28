/** Where the team has got to with a practice. The tool records this; it never acts on it. */
export const STAGES = [
  { key: 'new', label: 'Not started' },
  { key: 'contacted', label: 'Contacted' },
  { key: 'talking', label: 'In conversation' },
  { key: 'partner', label: 'Signed up' },
  { key: 'parked', label: 'Not now' },
] as const;

export type Stage = (typeof STAGES)[number]['key'];

export const stageLabel = (stage: Stage): string => STAGES.find((s) => s.key === stage)?.label ?? stage;

export interface Session {
  userId: string;
  email: string;
}

/**
 * The auth service knows people by email address only. A sign-in name with no "@" is a
 * username, kept as an address at a reserved domain that can never receive mail.
 */
export const USERNAME_DOMAIN = 'partner-radar.invalid';

/** The address the auth service holds for what somebody typed into the sign-in form. */
export function signInAddress(typed: string): string {
  const name = typed.trim();
  return name.includes('@') ? name : `${name.toLowerCase()}@${USERNAME_DOMAIN}`;
}

/** How to show an account's address: a username as the username, an email as it is. */
export function accountName(email: string): string {
  return email.endsWith(`@${USERNAME_DOMAIN}`) ? email.slice(0, -USERNAME_DOMAIN.length - 1) : email;
}

/** Someone allowed to see and record tracking. */
export interface Member {
  userId: string;
  name: string;
}

export interface Tracking {
  city: string;
  /** The practice's company number, or its slug when it has no company record. Stable across runs. */
  practiceKey: string;
  stage: Stage;
  /** The teammate who has taken the practice, if anyone. */
  ownerId: string | null;
  updatedBy: string | null;
  updatedAt: string;
}

export interface Note {
  id: number;
  city: string;
  practiceKey: string;
  body: string;
  /** Null once the author has left the team. */
  authorId: string | null;
  createdAt: string;
}

/** "Ana Kovač" → "AK". */
export function initials(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  return (words.length > 1 ? [words[0], words.at(-1)] : words).map((w) => w?.charAt(0).toUpperCase() ?? '').join('');
}
