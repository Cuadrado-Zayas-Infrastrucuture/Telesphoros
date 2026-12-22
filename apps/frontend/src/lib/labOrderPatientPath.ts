import type { Role } from '@telesphoros/shared-types';

/**
 * Where an order opens its patient. The patient page shows its lab orders to clinicians only until spec 066 S6, so anyone else goes to the top of
 * the page rather than to a section that is not there.
 */
export const labOrderPatientPath = (patientId: string, roles: readonly Role[]) => `/patients/${patientId}${roles.includes('clinician') ? '#patient-lab-orders-heading' : ''}`;
