/**
 * Server-only settings that must never have a built-in fallback.
 * A missing value is reported by name and the feature stops working, rather
 * than quietly using a default that anyone can read in the source code.
 * Never log the values themselves.
 */

function readEnv(name: string, value: string | undefined): string | undefined {
  const trimmed = value?.trim()
  if (!trimmed) {
    console.error(`[Config] ${name} is not set. See .env.example.`)
    return undefined
  }
  return trimmed
}

/**
 * Signs and checks login sessions. Used by both NextAuth and the middleware so
 * the two can never disagree. Without it, NextAuth refuses sign-in in production.
 */
export function getAuthSecret(): string | undefined {
  return readEnv('NEXTAUTH_SECRET', process.env.NEXTAUTH_SECRET)
}

/**
 * Connection string for the app. (DIRECT_URL is only used by the Prisma CLI,
 * which reads it through prisma/schema.prisma.)
 */
export function getDatabaseUrl(): string | undefined {
  const url = readEnv('DATABASE_URL', process.env.DATABASE_URL)
  if (!url) return undefined

  if (/@db\.[^/]+\.supabase\.co\b/.test(url)) {
    console.warn(
      '[Config] DATABASE_URL is the direct Supabase address, which usually cannot be reached from Vercel. Use the pooled connection string (port 6543).'
    )
    return url
  }

  if (!url.includes('pooler.supabase.com')) return url

  // Transaction pooling cannot use prepared statements
  let pooled = url
  for (const [key, setting] of [
    ['pgbouncer=true', 'pgbouncer=true'],
    ['statement_cache_size', 'statement_cache_size=0'],
  ]) {
    if (!pooled.includes(key)) {
      pooled += `${pooled.includes('?') ? '&' : '?'}${setting}`
    }
  }
  return pooled
}
