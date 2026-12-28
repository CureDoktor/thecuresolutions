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
