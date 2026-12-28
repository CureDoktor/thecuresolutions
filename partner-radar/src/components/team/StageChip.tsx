'use client';

import { useCityTeam, useTeam } from '@/team';
import { initials, stageLabel } from '@/team/types';
import styles from './StageChip.module.css';

/** Where the team has got to with a practice, shown on its row once anything has been recorded. */
export function StageChip({ city, practiceKey }: { city: string; practiceKey: string }) {
  const { members } = useTeam();
  const tracking = useCityTeam(city).tracking[practiceKey];
  if (!tracking || (tracking.stage === 'new' && !tracking.ownerId)) return null;
  const owner = tracking.ownerId ? members[tracking.ownerId] : undefined;
  return (
    <span className={styles.chip} data-stage={tracking.stage} title={owner ? `Taken by ${owner.name}` : undefined}>
      {stageLabel(tracking.stage)}
      {owner && <span className={styles.owner}>{initials(owner.name)}</span>}
    </span>
  );
}
