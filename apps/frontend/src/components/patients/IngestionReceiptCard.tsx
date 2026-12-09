import { useId } from 'react';
import { when } from '@/lib/formatWhen';
import type { IngestionReceiptDto } from '@/lib/labOrders';
import { INGESTION_WORDS, RECEIPT_CHANNEL_LABELS, RECEIPT_STATUS_LABELS, REFERENCE_CERTAINTY_LABELS, RESIDUAL_RISK_BAND_LABELS } from '@/lib/labOrdersWords';

/**
 * Spec 058 Slice 2 + ACM v1.0: renders one immutable `pgx_ingestion_receipts` record (`Ready` vs `Held`), displaying every
 * fail-closed `holdReasons` entry verbatim in warning amber (`bg-warning-surface`), correlation IDs, SHA-256 digest,
 * ACM manifest provenance, and parsed canonical gene/diplotype/phenotype findings with reference certainty and residual risk.
 */
export function IngestionReceiptCard({ receipt }: { receipt: IngestionReceiptDto }) {
  const id = useId();
  const findings = receipt.canonicalResult.findings ?? [];
  const assayManifest = receipt.canonicalResult.assay;
  const isHeld = receipt.status === 'held' || receipt.holdReasons.length > 0;

  return (
    <article aria-labelledby={`${id}-heading`} className="flex flex-col gap-2.5 rounded-lg border border-border bg-surface p-3.5 text-sm">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h4 id={`${id}-heading`} className="text-sm font-semibold text-foreground">
            {INGESTION_WORDS.receiptHeading}
          </h4>
          <span className="rounded border border-divider bg-panel px-2 py-0.5 text-xs font-medium text-muted-foreground">{RECEIPT_CHANNEL_LABELS[receipt.channel]}</span>
        </div>
        <span className={`font-semibold ${receipt.status === 'ready' ? 'text-success' : 'text-warning'}`}>{RECEIPT_STATUS_LABELS[receipt.status]}</span>
      </div>

      {isHeld && (
        <div role="alert" className="flex flex-col gap-1.5 rounded-md border border-warning bg-warning-surface p-3 text-xs text-foreground">
          <p className="font-semibold text-warning">{INGESTION_WORDS.holdBanner}</p>
          {receipt.holdReasons.length > 0 && (
            <ul className="flex flex-col gap-1 pl-4">
              {receipt.holdReasons.map((reason, index) => (
                <li key={`${reason.code}-${index}`} className="list-disc">
                  <span className="font-mono font-semibold">{reason.code}</span>
                  {reason.path ? <span className="font-mono text-muted-foreground"> ({reason.path})</span> : null}: {reason.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span>
          {INGESTION_WORDS.receivedPrefix} {when(receipt.receivedAt)}
        </span>
        {receipt.placerOrderNumber && (
          <span className="font-mono">
            {INGESTION_WORDS.placerLabel} {receipt.placerOrderNumber}
          </span>
        )}
        {receipt.fillerOrderNumber && (
          <span className="font-mono">
            {INGESTION_WORDS.fillerLabel} {receipt.fillerOrderNumber}
          </span>
        )}
        {receipt.sourceReportId && (
          <span className="font-mono">
            {INGESTION_WORDS.reportLabel} {receipt.sourceReportId}
          </span>
        )}
      </div>

      <p className="font-mono text-xs text-muted-foreground">
        {INGESTION_WORDS.shaLabel} {receipt.rawPayloadSha256.slice(0, 16)}… ({receipt.rawPayloadBytes} B)
      </p>

      {assayManifest?.manifestId && (
        <p className="font-mono text-xs text-muted-foreground">
          {INGESTION_WORDS.acmManifestLabel} {assayManifest.manifestId}
          {assayManifest.manifestSha256 ? ` (${assayManifest.manifestSha256.slice(0, 12)}…)` : ''}
        </p>
      )}

      {findings.length > 0 ? (
        <div className="flex flex-col gap-1.5 border-t border-divider pt-2">
          <p className="text-xs font-medium text-muted-foreground">{INGESTION_WORDS.findingsLabel}</p>
          <ul className="flex flex-col gap-1.5">
            {findings.map((finding) => {
              const certaintyNeedsCaution =
                finding.referenceCertainty === 'assumed-reference-not-assayed' ||
                finding.referenceCertainty === 'confirmed-variant-unphased-cnv' ||
                finding.referenceCertainty === 'no-call';
              const riskNeedsCaution = finding.residualRisk?.residualRiskBand === 'elevated' || finding.residualRisk?.residualRiskBand === 'moderate';

              return (
                <li key={finding.findingId} className="flex flex-wrap items-center gap-2 rounded border border-divider bg-panel px-2.5 py-1.5 text-xs">
                  <span className="font-mono font-semibold text-foreground">{finding.gene}</span>
                  <span className="font-mono text-muted-foreground">({finding.hgncId})</span>
                  {finding.reportedCall?.originalText && <span className="font-mono font-medium text-foreground">{finding.reportedCall.originalText}</span>}
                  {finding.labPhenotype && <span className="text-foreground">{finding.labPhenotype}</span>}
                  <span className="rounded border border-divider bg-surface px-1.5 py-0.5 text-muted-foreground">{finding.analyticalState}</span>
                  {finding.referenceCertainty && (
                    <span
                      className={`rounded border px-1.5 py-0.5 font-medium ${
                        certaintyNeedsCaution ? 'border-warning bg-warning-surface text-foreground' : 'border-divider bg-surface text-foreground'
                      }`}
                    >
                      {REFERENCE_CERTAINTY_LABELS[finding.referenceCertainty]}
                    </span>
                  )}
                  {finding.hybridDetectionDegraded && (
                    <span className="rounded border border-warning bg-warning-surface px-1.5 py-0.5 font-medium text-foreground">{INGESTION_WORDS.hybridDegradedNotice}</span>
                  )}
                  {finding.residualRisk && (
                    <span
                      className={`rounded border px-1.5 py-0.5 ${
                        riskNeedsCaution ? 'border-warning bg-warning-surface font-medium text-foreground' : 'border-divider bg-surface text-muted-foreground'
                      }`}
                    >
                      {RESIDUAL_RISK_BAND_LABELS[finding.residualRisk.residualRiskBand]} ({finding.residualRisk.group}
                      {finding.residualRisk.topMissedAlleles.length > 0 ? `; ${INGESTION_WORDS.missedAllelesPrefix} ${finding.residualRisk.topMissedAlleles.join(', ')}` : ''})
                    </span>
                  )}
                  {finding.limitations && finding.limitations.length > 0 && <span className="text-warning">{finding.limitations.join('; ')}</span>}
                </li>
              );
            })}
          </ul>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">{INGESTION_WORDS.findingsEmpty}</p>
      )}
    </article>
  );
}
