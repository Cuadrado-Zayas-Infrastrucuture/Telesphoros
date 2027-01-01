import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { Alert } from '@/components/ui/Alert';
import { AlertDescription } from '@/components/ui/AlertDescription';
import { AlertTitle } from '@/components/ui/AlertTitle';
import { StructuredReportPreview } from '@/components/StructuredReportPreview';
import { Button } from '@/components/ui/Button';

/** The result that replaces the upload form. The form, and the Submit button that had focus, are gone: focus moves to the heading to say where the person is. */
export function UploadReceived({
  reference,
  busy,
  onStartOver,
  patientId,
  structuredHash,
}: {
  reference: string;
  busy: boolean;
  onStartOver: () => void;
  patientId?: string;
  structuredHash?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus();
  }, []);
  return (
    <div className="flex max-w-prose flex-col gap-4">
      <h1 ref={heading} tabIndex={-1} className="text-3xl leading-tight font-bold focus:outline-none">
        Report received
      </h1>
      <Alert variant="success">
        <AlertTitle>Upload complete</AlertTitle>
        <AlertDescription>
          Reference <strong className="break-all">{reference}</strong>. The server verified the stored file. This does not indicate clinical review or processing.
        </AlertDescription>
      </Alert>
      <div className="flex flex-col gap-2">
        <h2 className="text-lg font-medium">What happens next</h2>
        {structuredHash && patientId ? (
          <>
            <p className="text-sm">An independent reviewer confirms the patient match. You can inspect the lab file here or reopen it in Reports.</p>
            <StructuredReportPreview report={{ id: reference, patientId, type: 'structured', sha256: structuredHash, fileUploaded: true }} />
          </>
        ) : (
          <p className="text-sm">
            A second person confirms the report belongs to the patient. Until then, the patient page shows it as waiting for review and nothing from it is used. Then the report is
            evaluated and its results appear on the patient page.
          </p>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <Button disabled={busy} onClick={onStartOver}>
          Upload another report
        </Button>
        {/* Every build has /reports (b9b5307d), and every uploader holds a role that may read it. */}
        <Button asChild variant="outline">
          <Link to="/reports">View reports</Link>
        </Button>
        {patientId && (
          <Button asChild variant="outline">
            <Link to={`/patients/${patientId}`}>Open patient</Link>
          </Button>
        )}
      </div>
    </div>
  );
}
