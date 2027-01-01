import type { StructuredPreview } from '@telesphoros/shared-types';

export function LaboratorySource({ preview }: { preview: StructuredPreview }) {
  const lab = preview.laboratoryReport;
  return (
    <div className="space-y-2 border-t border-divider pt-3">
      <h3 className="text-base font-semibold">Laboratory source</h3>
      <p className="break-words text-muted-foreground">
        {lab.laboratoryId} / {lab.accession} / Revision {lab.revision} ({lab.status})
      </p>
      {lab.previousRevisionId && <p className="break-words">Declared predecessor: {lab.previousRevisionId}.</p>}
      <ul aria-label="Laboratory findings" className="divide-y divide-divider">
        {lab.findings.map((finding) => (
          <li key={finding.id} className="space-y-1 break-words py-3">
            <p className="font-semibold">
              {finding.gene} — {finding.reportedCall?.originalText ?? 'No reported call'}
            </p>
            <p>
              {finding.coverage.replaceAll('-', ' ')} / {finding.analyticalState.replaceAll('-', ' ')} / {finding.interpretationState.replaceAll('-', ' ')}
            </p>
            {finding.reportedCall?.kind === 'unresolved' && <p>Candidates: {finding.reportedCall.candidates.join(', ')}</p>}
            {finding.laboratoryInterpretation && (
              <p>
                Laboratory interpretation: {finding.laboratoryInterpretation.phenotype ?? 'No phenotype'}
                {finding.laboratoryInterpretation.activityScore !== null && ` / Activity score ${finding.laboratoryInterpretation.activityScore}`}
              </p>
            )}
            {finding.limitations.map((limitation, i) => (
              <p key={i} className="text-muted-foreground">
                {limitation}
              </p>
            ))}
          </li>
        ))}
      </ul>
      {lab.findings.length === 0 && <p>No findings supplied.</p>}
      {lab.limitations.map((limitation, i) => (
        <p key={i} className="text-muted-foreground">
          {limitation}
        </p>
      ))}
      <details>
        <summary className="min-h-control cursor-pointer py-3 font-semibold">Assay and source details</summary>
        <div className="space-y-2 break-words">
          <p>Report: {lab.id}</p>
          <p>
            Specimen: {lab.specimen.type} / {lab.specimen.collectedAt}
          </p>
          <p>Issued: {lab.issuedAt}</p>
          {lab.assay.state === 'provided' ? (
            <>
              <p>
                Assay: {lab.assay.manifest.id} / {lab.assay.manifest.version}
              </p>
              <p>{lab.assay.manifest.method}</p>
              {lab.assay.manifest.limitations.map((l, i) => (
                <p key={i}>{l}</p>
              ))}
            </>
          ) : (
            <p>Assay unavailable: {lab.assay.reason}</p>
          )}
          <p className="break-all text-xs">SHA-256: {preview.source.sha256}</p>
          <p className="break-all text-xs">File version: {preview.source.objectVersion}</p>
        </div>
      </details>
    </div>
  );
}
