/**
 * Required settings must come from the environment, with no built-in fallback.
 * Never connects to a database. Run: npx tsx tests/config-security.test.ts
 */
import assert from 'node:assert/strict'
import { getAuthSecret, getDatabaseUrl } from '../src/lib/env'

const logged: string[] = []
console.error = console.warn = (...args: unknown[]) => { logged.push(args.join(' ')) }

function check(name: string, run: () => void) {
  run()
  console.log(`PASS ${name}`)
}

const POOLED = 'postgresql://user:example@aws-0-x.pooler.supabase.com:6543/postgres'

check('missing or blank values have no fallback', () => {
  for (const value of [undefined, '', '   ']) {
    if (value === undefined) {
      delete process.env.DATABASE_URL
      delete process.env.NEXTAUTH_SECRET
    } else {
      process.env.DATABASE_URL = value
      process.env.NEXTAUTH_SECRET = value
    }
    assert.equal(getDatabaseUrl(), undefined)
    assert.equal(getAuthSecret(), undefined)
  }
})

check('the session secret is used as given, without stray whitespace', () => {
  process.env.NEXTAUTH_SECRET = ' example-value\n'
  assert.equal(getAuthSecret(), 'example-value')
})

check('pooled Supabase URLs get the pooling settings once', () => {
  const expected = `${POOLED}?pgbouncer=true&statement_cache_size=0`
  process.env.DATABASE_URL = POOLED
  assert.equal(getDatabaseUrl(), expected)
  process.env.DATABASE_URL = expected
  assert.equal(getDatabaseUrl(), expected)
})

check('other URLs are never swapped for a different database', () => {
  for (const url of [
    'postgresql://user:example@localhost:5432/dev',
    'postgresql://postgres:example@db.abc.supabase.co:5432/postgres',
  ]) {
    process.env.DATABASE_URL = url
    assert.equal(getDatabaseUrl(), url)
  }
})

check('messages name the setting but never its value', () => {
  assert.ok(logged.some(line => line.includes('DATABASE_URL')))
  assert.ok(!logged.some(line => line.includes('example-value') || line.includes('postgresql://')))
})
