import type { PatientAttention } from '@/lib/patientAttention';

/** Reports with held results (n) and overdue follow-ups (n) beside one roster row; nothing when the read failed or the patient has none. */
export function AttentionMarks({ attention, patientId }: { attention: PatientAttention | null; patientId: string }) {
  const marks = attention?.[patientId];
  if (!marks) return null;
  return (
    <>
      {marks.held > 0 && <span className="shrink-0 py-1 text-warning">Held ({marks.held})</span>}
      {marks.overdue > 0 && <span className="shrink-0 py-1 text-warning">Overdue follow-up ({marks.overdue})</span>}
    </>
  );
}
