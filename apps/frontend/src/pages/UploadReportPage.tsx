import { Link } from 'react-router-dom';
import { ownedStorageMode, structuredReviewMode } from '@/lib/storageMode';
import { cancelOwnedUpload, restoreProgress, retireOwnedUpload } from '@/lib/ownedStorageApi';
import { announceReportsChanged } from '@/lib/workspaceEvents';
import { clearRecovery, readRecovery } from '@/lib/uploadRecovery';
import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useRef, useState } from 'react';
import type { PatientDto } from '@telesphoros/shared-types';
import { SessionEndedError, useAuth } from '@/auth/AuthProvider';
import { useForm, useWatch, type FieldErrors } from 'react-hook-form';
import { QuestionnaireProgress } from '@/components/ui/QuestionnaireProgress';
import { Alert } from '@/components/ui/Alert';
import { AlertDescription } from '@/components/ui/AlertDescription';
import { AlertTitle } from '@/components/ui/AlertTitle';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { CardContent } from '@/components/ui/CardContent';
import { CardDescription } from '@/components/ui/CardDescription';
import { CardHeader } from '@/components/ui/CardHeader';
import { CardTitle } from '@/components/ui/CardTitle';
import { Checkbox } from '@/components/ui/Checkbox';
import { Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage } from '@/components/ui/Form';
import { Input } from '@/components/ui/Input';
import { NativeSelect } from '@/components/ui/NativeSelect';
import { usePageTitle } from '@/hooks/usePageTitle';
import { usePatientSearch } from '@/hooks/usePatientSearch';
import { PatientPicker } from '@/components/PatientPicker';
import { BackToHomeLink } from '@/components/layout/BackToHomeLink';
import { PatientSearchField } from '@/components/patients/PatientSearchField';
import { AddPatientPanel } from '@/components/upload/AddPatientPanel';
import { PatientPaging } from '@/components/upload/PatientPaging';
import { UploadReceived } from '@/components/upload/UploadReceived';
import { UploadSummary } from '@/components/upload/UploadSummary';
import { useAddPatient } from '@/hooks/useAddPatient';
import { useInterruptedUpload } from '@/hooks/useInterruptedUpload';
import { usePatientPages } from '@/hooks/usePatientPages';
import { INCOMPLETE_PROMPT } from '@/components/patients/IncompleteWord';
import { describeSize } from '@/lib/describeSize';
import { cn } from '@/lib/utils';
import { incompleteness } from '@/lib/demographicsDraft';
import { SubmitError, submitReport, type UploadProgress } from '@/lib/api';
import { productUploadSchema, type ProductUploadValues } from '@/lib/productUploadSchema';
import { REPORT_TYPE_LABELS, REPORT_TYPES } from '@/types/report';

/** Nothing is left on the server to resume: no upload was declared, or it reached a final state. */
const uploadSettled = (progress: UploadProgress) => !progress.declaration || ['cancelled', 'cleaned', 'committed'].includes(progress.attempt?.state ?? '');

// The file starts unset; the schema reports "Choose a report file." until one is picked.
const emptyValues = {
  patientId: '',
  reportType: '',
  file: undefined,
  syntheticConfirmed: false,
} as unknown as ProductUploadValues;

const GUIDE_STEPS = ['Choose patient', 'Choose file', 'Review upload'] as const;
const STEP_FIELDS = [['patientId'], ['reportType', 'file'], ['syntheticConfirmed']] as const;

export default function UploadReportPage() {
  usePageTitle('Attach a report');
  const { apiFetch, recoverySession } = useAuth();
  // After a reload the browser may still hold an interrupted upload of this tab: offer to finish or cancel it.
  const [interrupted, setInterrupted] = useInterruptedUpload(recoverySession);
  const [startingProgress] = useState<UploadProgress>(() => (interrupted && recoverySession ? restoreProgress(interrupted, recoverySession) : {}));
  const progress = useRef<UploadProgress>(startingProgress);
  const transfer = useRef<AbortController | null>(null);
  const [cancelling, setCancelling] = useState(false);
  const [canStartOver, setCanStartOver] = useState(true);
  const owned = ownedStorageMode();
  useEffect(
    () => () => {
      retireOwnedUpload(progress.current);
      transfer.current?.abort();
    },
    [],
  );
  const { patients, loading: patientsLoading, error: patientError, requestedPage, load: loadPatients } = usePatientPages();
  const [selectedPatient, setSelectedPatient] = useState<PatientDto | null>(null);
  // Spec 040 slice C (PS-11): while a search of every patient holds, the choices are its matches; the chosen patient stays a choice.
  const { state: patientSearch, search: searchPatients, more: moreMatches, reset: resetSearch } = usePatientSearch();
  const matches = patientSearch.status === 'found' ? patientSearch.patients : null;
  const choices = matches ?? patients?.data ?? null;
  const searchOffered = (patients?.meta.totalPages ?? 0) > 1 || patientSearch.status !== 'idle';
  // Whether the search is offered depends on how many pages the list has, which is not known until the first load answers. Its place is held
  // until then (the field shows switched off), so the patient choice and everything under it stay where they are when the list arrives.
  const searchPending = patients === null && !patientError;

  const [serverError, setServerError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{ reference: string; patientId: string; structuredHash?: string } | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  // Changing the key remounts the file input, the only way to clear a native file control.
  const [formKey, setFormKey] = useState(0);
  // Drag-and-drop for the report file. The depth counts nested dragenter/dragleave events, so the highlight does not flicker over the field's children.
  const [fileDragOver, setFileDragOver] = useState(false);
  const fileDragDepth = useRef(0);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [guided, setGuided] = useState(false);
  const form = useForm<ProductUploadValues>({
    resolver: zodResolver(productUploadSchema),
    defaultValues: emptyValues,
    // In the guide, clear an error on change so blur cannot move Next during a pointer click.
    mode: guided ? 'onChange' : 'onTouched',
  });
  const { isSubmitting } = form.formState;

  // Adding a synthetic patient from this page. The panel opens by itself when the roster is empty, so nobody is left without a way forward.
  const [addOpen, setAddOpen] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  // Spec 025 T301: the label and the demographics, in two requests that each replay their first request id on a retry (`useAddPatient`).
  const addForm = useAddPatient((created) => {
    setSelectedPatient(created);
    form.setValue('patientId', created.id, { shouldValidate: true, shouldTouch: true });
  });
  const focusPatientAfterLoad = useRef(false);
  const rosterEmpty = !patientsLoading && patients?.meta.total === 0;
  const addVisible = addOpen || rosterEmpty || addForm.pending !== null;
  useEffect(() => {
    if (patientsLoading || !focusPatientAfterLoad.current) return;
    focusPatientAfterLoad.current = false;
    form.setFocus('patientId');
  }, [patientsLoading, form]);
  // The list row of the chosen patient carries `demographicsComplete`; a just-created patient gets it once the page reloads.
  const chosenPatientId = useWatch({ control: form.control, name: 'patientId' });
  const chosenRow = choices?.find((patient) => patient.id === chosenPatientId);

  async function addPatient() {
    setAdded(null);
    const outcome = await addForm.submit();
    if (!outcome) return;
    setAddOpen(false);
    setAdded(`Added ${outcome.patient.label} and selected it.`);
    focusPatientAfterLoad.current = true;
    loadPatients(patients?.meta.page ?? 1);
  }

  const [step, setStep] = useState(0);
  const stepHeading = useRef<HTMLHeadingElement>(null);
  const pendingField = useRef<keyof ProductUploadValues | null>(null);
  const values = useWatch({ control: form.control });
  useEffect(() => {
    if (!guided) return;
    if (pendingField.current) {
      form.setFocus(pendingField.current);
      pendingField.current = null;
    } else stepHeading.current?.focus();
  }, [guided, step, form]);

  async function nextStep() {
    if (await form.trigger([...STEP_FIELDS[step]], { shouldFocus: true })) setStep((current) => (current === step ? Math.min(step + 1, 2) : current));
  }
  function showInvalidStep(errors: FieldErrors<ProductUploadValues>) {
    if (!guided) return;
    const firstInvalid = STEP_FIELDS.findIndex((fields) => fields.some((field) => errors[field]));
    if (firstInvalid >= 0 && firstInvalid !== step) {
      pendingField.current = STEP_FIELDS[firstInvalid].find((field) => errors[field]) ?? null;
      setStep(firstInvalid);
    }
  }

  async function onSubmit(values: ProductUploadValues) {
    setServerError(null);
    transfer.current = new AbortController();
    try {
      const result = await submitReport(values, apiFetch, progress.current, transfer.current.signal, recoverySession ?? undefined);
      setReceipt({
        reference: result.reference,
        patientId: values.patientId,
        structuredHash: values.reportType === 'structured' && structuredReviewMode() ? progress.current.facts?.sha256 : undefined,
      });
    } catch (error) {
      // Values stay in the form so the user can retry without retyping.
      if (error instanceof SessionEndedError) return;
      setServerError(error instanceof SubmitError ? error.message : 'The upload was interrupted. Your entries are kept; please retry.');
    } finally {
      transfer.current = null;
      if (progress.current.cancelRequested) await cancelUpload();
      else announceReportsChanged();
      setCanStartOver(uploadSettled(progress.current));
      setInterrupted(readRecovery(recoverySession));
    }
  }

  async function cancelUpload() {
    setCancelling(true);
    try {
      await cancelOwnedUpload(apiFetch, progress.current);
      setServerError('Upload cancelled. Start a new upload when ready.');
      setInterrupted(readRecovery(recoverySession));
    } catch (error) {
      setServerError(error instanceof SubmitError ? error.message : 'Cancellation could not be confirmed. Retry cancellation before starting over.');
    } finally {
      setCancelling(false);
      setCanStartOver(uploadSettled(progress.current));
      announceReportsChanged();
    }
  }

  function requestCancel() {
    progress.current.cancelRequested = true;
    if (transfer.current) {
      setCancelling(true);
      transfer.current.abort();
    } else void cancelUpload();
  }

  /** Cancels the upload that a reload interrupted; the server must acknowledge it before the page lets go of it. */
  async function cancelInterrupted() {
    setCancelling(true);
    setServerError(null);
    try {
      await cancelOwnedUpload(apiFetch, progress.current);
      progress.current = {};
      setInterrupted(undefined);
      setNotice('The interrupted upload was cancelled. You can start a new one.');
    } catch (error) {
      if (!(error instanceof SessionEndedError))
        setServerError(error instanceof SubmitError ? error.message : 'Cancellation could not be confirmed. Retry cancellation before starting over.');
    } finally {
      setCancelling(false);
      announceReportsChanged();
    }
  }

  function startOver() {
    clearRecovery();
    setInterrupted(undefined);
    setNotice(null);
    progress.current = {};
    setCanStartOver(true);
    setSelectedPatient(null);
    setStep(0);
    form.reset(emptyValues);
    setReceipt(null);
    setServerError(null);
    setFormKey((key) => key + 1);
  }

  if (receipt) return <UploadReceived {...receipt} busy={isSubmitting || cancelling} onStartOver={startOver} />;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-2">
        {/* A page in the main area (spec 052 RC-3), named as the home's quick action names it (RC-D3). */}
        <BackToHomeLink />
        <h1 className="text-3xl leading-tight font-bold">Attach a report</h1>
        <p className="text-muted-foreground">Synthetic test reports only. Fields marked required must be completed.</p>
      </div>

      <div className="grid items-start gap-6 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-6 lg:col-span-2">
          {notice && (
            <Alert>
              <AlertDescription>{notice}</AlertDescription>
            </Alert>
          )}

          {interrupted && !serverError && !isSubmitting && (
            <Alert>
              <AlertTitle>An upload was interrupted</AlertTitle>
              <AlertDescription>
                <p>
                  <strong>The file you chose earlier</strong> ({describeSize(interrupted.file.sizeBytes)}) was not finished. Choose the same patient and the same file again and
                  press Upload report to finish it, or cancel it.
                </p>
                <Button type="button" variant="outline" className="mt-2" disabled={cancelling} onClick={() => void cancelInterrupted()}>
                  {cancelling ? 'Cancelling…' : 'Cancel the interrupted upload'}
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {serverError && (
            <Alert variant="destructive">
              <AlertTitle>Upload failed</AlertTitle>
              <AlertDescription>{serverError}</AlertDescription>
            </Alert>
          )}

          <Card className="bg-panel shadow-panel">
            <CardHeader>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <CardTitle>Report details</CardTitle>
                <Button
                  variant="outline"
                  size="sm"
                  aria-pressed={guided}
                  disabled={isSubmitting || cancelling}
                  onClick={() => {
                    setGuided((current) => !current);
                    setStep(0);
                  }}
                >
                  <span className="grid">
                    <span aria-hidden={guided} className={cn('col-start-1 row-start-1', guided && 'invisible')}>
                      Guide me step by step
                    </span>
                    <span aria-hidden={!guided} className={cn('col-start-1 row-start-1', !guided && 'invisible')}>
                      Show full form
                    </span>
                  </span>
                </Button>
              </div>
              <CardDescription>The file is checked in your browser before anything is submitted.</CardDescription>
            </CardHeader>
            <CardContent>
              <Form {...form}>
                <form
                  key={formKey}
                  onSubmit={(event) => {
                    if (guided && step < 2) {
                      event.preventDefault();
                      void nextStep();
                    } else void form.handleSubmit(onSubmit, showInvalidStep)(event);
                  }}
                  noValidate
                  className="flex flex-col gap-6"
                >
                  {guided && (
                    <>
                      <QuestionnaireProgress steps={GUIDE_STEPS} active={step} />
                      <h2 ref={stepHeading} tabIndex={-1} className="text-xl">
                        {GUIDE_STEPS[step]}
                      </h2>
                    </>
                  )}
                  <fieldset disabled={isSubmitting || cancelling} className={guided ? 'grid min-w-0 grid-cols-1 gap-6' : 'flex min-w-0 flex-col gap-6'}>
                    <legend className="sr-only">Report details</legend>
                    {/* In guided mode the tallest step sizes the shared grid row. Inactive steps keep their file and layout but cannot receive input. */}

                    <div
                      inert={guided && step !== 0}
                      aria-hidden={guided && step !== 0}
                      className={cn('flex min-w-0 flex-col gap-2', guided && 'col-start-1 row-start-1', guided && step !== 0 && 'invisible')}
                    >
                      {(searchOffered || searchPending) && (
                        <PatientSearchField state={patientSearch} onSearch={searchPatients} onMore={moreMatches} onReset={resetSearch} disabled={!searchOffered} />
                      )}
                      <FormField
                        control={form.control}
                        name="patientId"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Synthetic patient (required)</FormLabel>
                            <FormControl>
                              <PatientPicker
                                {...field}
                                patients={choices}
                                selectedPatient={selectedPatient}
                                loading={patientsLoading}
                                error={patientError}
                                emptyMessage="No patients yet. Add a synthetic patient to continue."
                                disabled={isSubmitting}
                                onRetry={() => loadPatients(requestedPage)}
                                onValueChange={(id) => {
                                  field.onChange(id);
                                  setSelectedPatient(choices?.find((patient) => patient.id === id) ?? null);
                                }}
                              />
                            </FormControl>
                            <FormDescription className="min-h-20 sm:min-h-10 lg:min-h-15 xl:min-h-10">
                              {chosenRow && incompleteness(chosenRow) === 'incomplete' ? (
                                <span className="text-warning">
                                  {INCOMPLETE_PROMPT}{' '}
                                  <Link to={`/patients/${chosenRow.id}`} className="underline underline-offset-2 wrap-anywhere">
                                    Open {chosenRow.label}
                                  </Link>
                                </span>
                              ) : (
                                'Select a synthetic patient, or add a new one.'
                              )}
                            </FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      {!matches && <PatientPaging patients={patients} loading={patientsLoading} error={patientError} busy={isSubmitting} onPage={loadPatients} />}
                      {added && (
                        <p role="status" className="text-sm text-muted-foreground">
                          {added}
                        </p>
                      )}
                      <AddPatientPanel
                        addForm={addForm}
                        visible={addVisible}
                        rosterEmpty={rosterEmpty}
                        rosterLoading={patientsLoading}
                        submitting={isSubmitting}
                        onAdd={() => void addPatient()}
                        onOpen={() => {
                          setAddOpen(true);
                          setAdded(null);
                        }}
                        onCancel={() => {
                          setAddOpen(false);
                          addForm.reset();
                        }}
                      />
                    </div>

                    <div
                      inert={guided && step !== 1}
                      aria-hidden={guided && step !== 1}
                      className={cn(
                        'flex min-w-0 flex-col gap-6',
                        guided && 'col-start-1 row-start-1',
                        guided && step !== 1 && 'invisible',
                        fileDragOver && 'rounded-lg outline-2 outline-dashed outline-ring',
                      )}
                      onDragEnter={(event) => {
                        event.preventDefault();
                        fileDragDepth.current += 1;
                        setFileDragOver(true);
                      }}
                      onDragOver={(event) => event.preventDefault()}
                      onDragLeave={() => {
                        fileDragDepth.current = Math.max(0, fileDragDepth.current - 1);
                        if (fileDragDepth.current === 0) setFileDragOver(false);
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        fileDragDepth.current = 0;
                        setFileDragOver(false);
                        if (isSubmitting || cancelling) return;
                        const file = event.dataTransfer.files?.[0];
                        if (!file) return;
                        // Show the dropped file in the native control too, where the browser allows it; the form value below is what submits.
                        try {
                          if (typeof DataTransfer !== 'undefined' && fileInputRef.current) {
                            const transfer = new DataTransfer();
                            transfer.items.add(file);
                            fileInputRef.current.files = transfer.files;
                          }
                        } catch {
                          // The form value below is what submits; the native control showing the name is only a convenience.
                        }
                        form.setValue('file', file, { shouldValidate: true, shouldTouch: true });
                      }}
                    >
                      <FormField
                        control={form.control}
                        name="reportType"
                        render={({ field }) => (
                          <FormItem>
                            <FormLabel>Report type (required)</FormLabel>
                            <FormControl>
                              <NativeSelect {...field}>
                                <option value="">Choose a type…</option>
                                {(owned ? ([...REPORT_TYPES, 'lab-pdf'] as const) : REPORT_TYPES).map((type) => (
                                  <option key={type} value={type}>
                                    {REPORT_TYPE_LABELS[type]}
                                  </option>
                                ))}
                              </NativeSelect>
                            </FormControl>
                            <FormMessage />
                          </FormItem>
                        )}
                      />

                      <FormField
                        control={form.control}
                        name="file"
                        render={({ field: { onChange, onBlur, name, ref } }) => (
                          <FormItem>
                            <FormLabel>Report file (required)</FormLabel>
                            <FormControl>
                              <Input
                                type="file"
                                className="max-sm:px-1 max-sm:file:mr-1 max-sm:file:px-2"
                                accept={owned ? '.json,.pdf' : '.json'}
                                name={name}
                                ref={(element) => {
                                  ref(element);
                                  fileInputRef.current = element;
                                }}
                                onBlur={onBlur}
                                onChange={(event) => onChange(event.target.files?.[0])}
                              />
                            </FormControl>
                            <FormDescription>{owned ? '.pdf or .json' : '.json'}, up to 10 MiB. You can also drop a file here.</FormDescription>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div
                      inert={guided && step !== 2}
                      aria-hidden={guided && step !== 2}
                      className={cn('flex min-w-0 flex-col gap-6', guided && 'col-start-1 row-start-1', guided && step !== 2 && 'invisible')}
                    >
                      {guided && <UploadSummary patientLabel={selectedPatient?.label} values={values} />}
                      <FormField
                        control={form.control}
                        name="syntheticConfirmed"
                        render={({ field: { value, onChange, onBlur, name, ref } }) => (
                          <FormItem>
                            <div className="flex items-center gap-3">
                              <FormControl>
                                <Checkbox name={name} ref={ref} checked={value} onBlur={onBlur} onChange={(event) => onChange(event.target.checked)} />
                              </FormControl>
                              <FormLabel className="flex min-h-control items-center leading-normal">I confirm this file contains synthetic data only (required)</FormLabel>
                            </div>
                            <FormMessage />
                          </FormItem>
                        )}
                      />
                    </div>
                    <div className={cn('flex flex-wrap items-center gap-3', guided && 'min-h-14 justify-end')}>
                      {guided && step > 0 && (
                        <Button className="mr-auto" variant="outline" onClick={() => setStep((current) => current - 1)}>
                          Previous step
                        </Button>
                      )}
                      {guided && step < 2 && <Button onClick={() => void nextStep()}>Next step</Button>}
                      <Button
                        hidden={guided && step < 2}
                        type="submit"
                        pending={isSubmitting}
                        pendingLabel="Uploading…"
                        size="lg"
                        disabled={isSubmitting || cancelling}
                        className={guided ? (step < 2 ? 'hidden' : 'max-sm:flex-1 max-sm:px-2 max-sm:text-sm') : 'w-full sm:w-auto'}
                      >
                        Upload report
                      </Button>
                      {serverError && (
                        <Button
                          type="button"
                          variant="outline"
                          disabled={isSubmitting || cancelling || !canStartOver}
                          onClick={startOver}
                          className="mt-2 w-full sm:ml-2 sm:mt-0 sm:w-auto"
                        >
                          Start a new upload
                        </Button>
                      )}
                    </div>
                  </fieldset>
                  {(!guided || step === 2 || isSubmitting || serverError) && (
                    <div className="flex min-h-12 flex-col">
                      {(isSubmitting || serverError) && (
                        <Button type="button" variant="outline" disabled={cancelling} onClick={requestCancel}>
                          {cancelling ? 'Cancelling…' : 'Cancel upload'}
                        </Button>
                      )}
                    </div>
                  )}
                </form>
              </Form>
            </CardContent>
          </Card>
        </div>
        <aside aria-labelledby="upload-guide-heading" className="rounded-lg border border-divider bg-panel p-5 shadow-panel">
          <h2 id="upload-guide-heading" className="text-lg">
            Before you upload
          </h2>
          <ul className="mt-3 flex list-disc flex-col gap-3 pl-5 text-sm">
            <li>Use synthetic records only. Real patient information must not be uploaded.</li>
            <li>The server verifies the stored file. Verification confirms storage; it is not clinical review.</li>
            <li>
              Afterwards, find the report on the{' '}
              <Link className="inline-flex min-h-control items-center underline" to="/reports">
                Reports page
              </Link>
              .
            </li>
          </ul>
          <h3 className="mt-5 text-base font-medium">What happens next</h3>
          <p className="mt-2 text-sm">
            A second person confirms the report belongs to the patient. Until then, the patient page shows it as waiting for review and nothing from it is used. Then the report is
            evaluated and its results appear on the patient page.
          </p>
        </aside>
      </div>
    </div>
  );
}
