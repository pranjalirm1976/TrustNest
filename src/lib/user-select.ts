import type { Prisma } from '@prisma/client'

/**
 * The only user fields a query should load alongside another record.
 * Including the whole relation also loads the password hash, email and phone, and
 * anything passed to a client component or returned from a server action is
 * readable in the browser.
 * tests/user-data-exposure.test.ts enforces this.
 */

/** Safe to show to anyone, e.g. next to a public review */
export const userNameSelect = { name: true } satisfies Prisma.UserSelect

/** Complaint discussions also label each author's role */
export const userAuthorSelect = { name: true, role: true } satisfies Prisma.UserSelect

/** Server-side email sending only: do not pass to a page or return to the browser */
export const userContactSelect = { name: true, email: true } satisfies Prisma.UserSelect
