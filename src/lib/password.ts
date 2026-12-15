import bcrypt from 'bcryptjs'

/**
 * Passwords that were published in this repository's history. They are refused
 * even when the stored hash matches, so an account that still has one of them
 * must be reset before password login works again.
 */
const PUBLISHED_PASSWORDS = new Set(['superadminpranjali', 'password123'])

// Compared against when there is no usable hash, so a missing account takes
// about as long to reject as a wrong password. Matches seeded hashes' cost.
const PLACEHOLDER_HASH = bcrypt.hashSync('placeholder-never-matches', 12)

/**
 * Checks a password against a stored bcrypt hash. Accounts created through
 * Google or OTP have an empty hash and can never sign in with a password.
 */
export async function verifyPassword(password: unknown, storedHash: string | null | undefined): Promise<boolean> {
  const candidate = typeof password === 'string' ? password : ''
  const matches = await bcrypt.compare(candidate, storedHash || PLACEHOLDER_HASH)
  return matches && Boolean(storedHash) && candidate !== '' && !PUBLISHED_PASSWORDS.has(candidate)
}
