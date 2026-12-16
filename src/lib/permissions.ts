import { getServerSession } from 'next-auth'
import { authOptions } from './auth'

/**
 * The shared answer to "who is calling, and may they do this?".
 * Everything exported from a 'use server' file can be called by anyone on the
 * internet, whatever the UI shows, so each one must check for itself.
 * tests/permissions.test.ts calls them all as a signed-out visitor.
 */

export interface CurrentUser {
  id: string
  email: string
  name: string
  role: string
}

/** The signed-in user, or null. Callers must treat null as "refuse". */
export async function getCurrentUser(): Promise<CurrentUser | null> {
  try {
    const session = await getServerSession(authOptions)
    return session?.user?.id ? session.user : null
  } catch {
    return null
  }
}

/** Platform staff can act on every property */
export function isStaff(user: CurrentUser | null): boolean {
  return user?.role === 'SUPER_ADMIN' || user?.role === 'INSPECTOR'
}

export function isOwner(user: CurrentUser | null): boolean {
  return user?.role === 'OWNER' || user?.role === 'PG_OWNER'
}

export function isResident(user: CurrentUser | null): boolean {
  return user?.role === 'TENANT' || user?.role === 'USER'
}

/** Staff, or the owner of this particular property */
export function canManageProperty(
  user: CurrentUser | null,
  property: { ownerId: string } | null | undefined
): boolean {
  if (!user || !property) return false
  return isStaff(user) || (isOwner(user) && property.ownerId === user.id)
}

/** Anyone who manages the property, or the resident who raised the complaint */
export function canAccessComplaint(
  user: CurrentUser | null,
  complaint: { tenantId: string; property: { ownerId: string } } | null | undefined
): boolean {
  if (!user || !complaint) return false
  return canManageProperty(user, complaint.property) || complaint.tenantId === user.id
}
