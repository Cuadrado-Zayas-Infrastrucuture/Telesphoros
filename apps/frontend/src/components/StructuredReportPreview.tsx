import type { ReportDto } from '@telesphoros/shared-types';
import { structuredReviewMode } from '@/lib/storageMode';
import { StructuredPreviewContent } from './StructuredPreviewContent';

type PreviewReport = Pick<ReportDto, 'id' | 'patientId' | 'type' | 'sha256' | 'fileUploaded'> & Partial<Pick<ReportDto, 'updatedAt'>>;

/**
 * Two ways in: the owned-local build on a loopback address, or the synthetic staging build. The server repeats each gate (the owned-local checks, or its
 * SYNTHETIC_ASSESSMENT switch). A source preview never enables a clinical assessment.
 */
export function StructuredReportPreview({ report }: { report: PreviewReport }) {
  if (!structuredReviewMode() || report.type !== 'structured' || !report.fileUploaded) return null;
  return (
    <StructuredPreviewContent
      key={`${report.id}:${report.sha256}:${report.patientId}:${report.updatedAt}`}
      reportId={report.id}
      patientId={report.patientId}
      sha256={report.sha256}
    />
  );
}
