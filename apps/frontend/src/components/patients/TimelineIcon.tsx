import { CalendarClock, ClipboardCheck, Dna, HeartPulse, Pill, UserRound } from 'lucide-react';
import type { TimelineEvent } from '@/lib/patientTimeline';

export const lanes = {
  medicationsLane: Pill,
  pgxLane: Dna,
  decisionsLane: ClipboardCheck,
  outcomesLane: HeartPulse,
  followupsLane: CalendarClock,
  patientLane: UserRound,
};

export function laneOf(event: TimelineEvent): keyof typeof lanes {
  switch (event.kind) {
    case 'medication':
      return 'medicationsLane';
    case 'report-attached':
    case 'report-link-verified':
    case 'evaluation-recorded':
      return 'pgxLane';
    case 'decision':
      return 'decisionsLane';
    case 'follow-up':
      return event.assessment ? 'outcomesLane' : 'followupsLane';
    case 'patient-added':
    case 'demographics':
      return 'patientLane';
  }
}

export function TimelineIcon({ event }: { event: TimelineEvent }) {
  const Icon = lanes[laneOf(event)];
  return <Icon aria-hidden="true" className="size-4 shrink-0 text-primary" />;
}
