import type { Role } from './types'

/**
 * The only accounts that can be opened with one-click demo login.
 * Never add a Super Admin or Inspector here: demo login needs no password.
 */
export const DEMO_ACCOUNTS = {
  resident: { email: 'priya.sharma@gmail.com', role: 'TENANT' },
  owner: { email: 'rajesh@emeraldelite.com', role: 'OWNER' },
} as const satisfies Record<string, { email: string; role: Extract<Role, 'TENANT' | 'OWNER'> }>

export type DemoAccountKey = keyof typeof DEMO_ACCOUNTS

export function isDemoAccountKey(value: unknown): value is DemoAccountKey {
  return typeof value === 'string' && Object.hasOwn(DEMO_ACCOUNTS, value)
}
