import type { Role } from '@telesphoros/shared-types';
import { ADMIN_ROLES, CLINICAL_READ_ROLES, WRITER_ROLES } from '@/auth/roles';

/** The signed-in home: the worklist (spec 049). */
export const WORKSPACE_PATH = '/workspace';

const canUseHome = (roles: readonly Role[]) => roles.some((role) => CLINICAL_READ_ROLES.includes(role) || WRITER_ROLES.includes(role));

/**
 * Where "Open workspace" goes: writer and clinical read roles open the worklist home (spec 049 W-D5), an administrator with no clinical
 * role the usage page, and anyone else their settings.
 */
export function signedInHome(roles: readonly Role[]): string {
  if (canUseHome(roles)) return WORKSPACE_PATH;
  if (roles.some((role) => ADMIN_ROLES.includes(role))) return '/usage';
  return '/settings';
}

/** Where signing in lands. Signing in from the bare home page opens the worklist for clinical roles; any deeper path is kept. */
export function landingAfterSignIn(returnTo: string, roles: readonly Role[]): string {
  if (returnTo !== '/') return returnTo;
  return canUseHome(roles) ? WORKSPACE_PATH : returnTo;
}
