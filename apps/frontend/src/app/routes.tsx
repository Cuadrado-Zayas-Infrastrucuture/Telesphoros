import { ownedStorageMode, syntheticStagingMode } from '@/lib/storageMode';
import { languagePreviewEnabled } from '@/lib/languagePreview';
import { Navigate, type RouteObject } from 'react-router-dom';
import { ProtectedRoute } from '@/auth/ProtectedRoute';
import { RequireRole } from '@/auth/RequireRole';
import { ADMIN_ROLES, CLINICAL_READ_ROLES, FOLLOWUP_READ_ROLES, WRITER_ROLES } from '@/auth/roles';
import { AppLayout } from '@/components/layout/AppLayout';
import { RouteError } from '@/components/RouteError';
import { RouteLoading } from '@/components/RouteLoading';

/**
 * Every page is a lazy import, so each route ships as its own JavaScript chunk and the
 * browser only downloads the page being visited. scripts/check-chunks.mjs enforces this.
 *
 * Public: overview, sign-in, the sign-in callback, signed-out, not-found.
 * Signed-in only: everything under <ProtectedRoute>; and by role: under <RequireRole>.
 *
 * `handle.screen` names a screen for the language layer (spec 050 LS1-D2, `lib/words/screens.ts`). A route with none is not translated.
 */
// Read once at start-up so an invalid owned-storage setting fails here, before anything renders, rather than being taken for "off".
ownedStorageMode();
syntheticStagingMode();
languagePreviewEnabled();

export const routes: RouteObject[] = [
  {
    element: <AppLayout />,
    errorElement: <RouteError />,
    // The first load of a lazy page: without it the router renders null in place of the whole app until the chunk arrives.
    HydrateFallback: RouteLoading,
    children: [
      { index: true, lazy: async () => ({ Component: (await import('@/pages/HomePage')).default }) },
      { path: 'signin', handle: { screen: 'sign-in' }, lazy: async () => ({ Component: (await import('@/pages/SignInPage')).default }) },
      { path: 'auth/callback', handle: { screen: 'sign-in' }, lazy: async () => ({ Component: (await import('@/pages/AuthCallbackPage')).default }) },
      { path: 'signed-out', handle: { screen: 'sign-in' }, lazy: async () => ({ Component: (await import('@/pages/SignedOutPage')).default }) },
      {
        element: <ProtectedRoute />,
        // Read by the site header: a signed-out visitor on one of these is about to be sent to sign in, and is shown the sign-in header already.
        handle: { signedInOnly: true },
        children: [
          // The signed-in pages, in every build, for any signed-in member. Spec 049: the home at /workspace is the worklist. Spec 052 RC1b: the chat
          // is gone; Help (spec 051, spec 053 C1b) answers how-to questions and Attach a report (/reports/upload) attaches reports.
          {
            children: [
              { path: 'workspace', handle: { screen: 'home' }, lazy: async () => ({ Component: (await import('@/pages/WorklistPage')).default }) },
              // RC-5, RC-D2: an old link or bookmark to the chat lands on the home, never on an error.
              { path: 'chat', element: <Navigate to="/workspace" replace /> },
              // Spec 053 C1b: Help (made a page) for every signed-in member, as Help was: it explains the product and reads nothing clinical.
              { path: 'assistant', lazy: async () => ({ Component: (await import('@/pages/AssistantPage')).default }) },
              // Every signed-in member, including one with no role: it shows their own account, roles and session, nothing clinical.
              { path: 'settings', lazy: async () => ({ Component: (await import('@/pages/SettingsPage')).default }) },
              // Every build: the API authorizes each read. Only file download is owned-storage only (ReportsPage).
              {
                element: <RequireRole anyOf={CLINICAL_READ_ROLES} />,
                children: [{ path: 'reports', lazy: async () => ({ Component: (await import('@/pages/ReportsPage')).default }) }],
              },
              // Specs/041 C2: the clinic's follow-ups as a page, for the roles that read them (it was a sidebar drawer).
              {
                element: <RequireRole anyOf={FOLLOWUP_READ_ROLES} />,
                children: [{ path: 'follow-ups', lazy: async () => ({ Component: (await import('@/pages/FollowupsPage')).default }) }],
              },
              // Spec 066 S1: the organization's open lab orders, for the two roles the API lets read them (CW-D5).
              {
                element: <RequireRole anyOf={FOLLOWUP_READ_ROLES} />,
                children: [{ path: 'lab-orders', lazy: async () => ({ Component: (await import('@/pages/LabOrdersPage')).default }) }],
              },
              // The clinic's held results as a queue page, for the roles that read them, like the follow-ups page.
              {
                element: <RequireRole anyOf={CLINICAL_READ_ROLES} />,
                children: [{ path: 'held-results', lazy: async () => ({ Component: (await import('@/pages/HeldResultsPage')).default }) }],
              },
              // Workflow item #4: the production review surface, reviewer only (admin is deliberately absent from clinical reads).
              {
                element: <RequireRole anyOf={['reviewer']} />,
                children: [{ path: 'review', handle: { screen: 'review' }, lazy: async () => ({ Component: (await import('@/pages/ReviewPage')).default }) }],
              },
              {
                element: <RequireRole anyOf={WRITER_ROLES} />,
                children: [
                  {
                    path: 'reports/upload',
                    lazy: async () => ({ Component: (await import('@/pages/UploadReportPage')).default }),
                  },
                ],
              },
              {
                element: <RequireRole anyOf={WRITER_ROLES} />,
                children: [{ path: 'patients/new', lazy: async () => ({ Component: (await import('@/pages/NewPatientPage')).default }) }],
              },
              {
                element: <RequireRole anyOf={CLINICAL_READ_ROLES} />,
                children: [
                  // Specs/034: the sidebar's Patients destination, the list the panel used to hold.
                  { path: 'patients', lazy: async () => ({ Component: (await import('@/pages/PatientsPage')).default }) },
                  { path: 'patients/:id', handle: { screen: 'patient' }, lazy: async () => ({ Component: (await import('@/pages/PatientPage')).default }) },
                ],
              },
            ],
          },
          // Administrators only: the organization's own counts. Nothing clinical, so admin needs no clinical role for it.
          {
            element: <RequireRole anyOf={ADMIN_ROLES} />,
            children: [
              { path: 'usage', lazy: async () => ({ Component: (await import('@/pages/UsagePage')).default }) },
              // Workflow item #12: the operations overview, counts and states only, beside Usage.
              { path: 'operations', lazy: async () => ({ Component: (await import('@/pages/OperationsPage')).default }) },
            ],
          },
          ...(import.meta.env.DEV
            ? [
                { path: 'local-upload', lazy: async () => ({ Component: (await import('@/pages/LocalUploadReportPage')).default }) },
                { path: 'local-review', lazy: async () => ({ Component: (await import('@/pages/LocalReviewPage')).default }) },
                { path: 'local-operations', lazy: async () => ({ Component: (await import('@/pages/LocalOperationsPage')).default }) },
              ]
            : []),
          // Spec 019 D02a: a test-only page of synthetic result ids, in the e2e build (`vite build --mode e2e`) alone. Vite replaces MODE at build time, so
          // a production build has no route and no chunk for it (scripts/check-chunks.mjs checks the route, scripts/check-foundation.mjs the chunk).
          ...(import.meta.env.MODE === 'e2e'
            ? [
                {
                  element: <RequireRole anyOf={CLINICAL_READ_ROLES} />,
                  children: [{ path: 'e2e/result-acknowledgements', lazy: async () => ({ Component: (await import('@/pages/ResultAcknowledgementsTestPage')).default }) }],
                },
              ]
            : []),
        ],
      },
      { path: '*', lazy: async () => ({ Component: (await import('@/pages/NotFoundPage')).default }) },
    ],
  },
];
