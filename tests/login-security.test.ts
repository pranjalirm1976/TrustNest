/**
 * Login security checks. Uses an in-memory fake instead of Prisma, so it never
 * connects to a database: npx tsx tests/login-security.test.ts
 */
import assert from 'node:assert/strict'
import bcrypt from 'bcryptjs'

const hash = (password: string) => bcrypt.hashSync(password, 4)
const makeUser = (id: string, email: string, role: string, passwordHash: string) =>
  ({ id, email, role, passwordHash, name: id, phone: null as string | null })

const users = [
  makeUser('admin', 'admin@trustnest.in', 'SUPER_ADMIN', hash('superadminpranjali')),
  makeUser('admin2', 'boss@example.com', 'SUPER_ADMIN', hash('a-Good-Password-1')),
  makeUser('owner', 'rajesh@emeraldelite.com', 'OWNER', hash('password123')),
  makeUser('resident', 'priya.sharma@gmail.com', 'TENANT', hash('password123')),
  makeUser('google', 'google@example.com', 'TENANT', ''),
]
const otps: any[] = []
let created = 0
let offline = false

const matches = (row: any, where: any) => Object.entries(where).every(([k, v]) => row[k] === v)
const table = (rows: any[]) => ({
  findUnique: async ({ where }: any) => {
    if (offline) throw new Error('cannot reach secret-host.example.com')
    return rows.find(r => matches(r, where)) ?? null
  },
  findFirst: async ({ where }: any) => rows.findLast(r => matches(r, where)) ?? null,
  create: async ({ data }: any) => {
    created++
    const row = { id: `new-${created}`, phone: null, ...data }
    rows.push(row)
    return row
  },
  upsert: async () => { throw new Error('upsert must not be called at login') },
  update: async ({ where, data }: any) => Object.assign(rows.find(r => matches(r, where)), data),
  updateMany: async ({ where, data }: any) => { rows.filter(r => matches(r, where)).forEach(r => Object.assign(r, data)) },
})
;(globalThis as any).prisma = {
  user: table(users),
  otpVerification: table(otps),
  auditLog: { create: async () => ({}) },
}

async function main() {
  process.env.OTP_MODE = 'DEMO'
  const { authOptions } = await import('../src/lib/auth')
  const { sendOtpAction, verifyOtpAction } = await import('../src/actions/otp.actions')
  const { prisma } = await import('../src/lib/prisma')
  assert.equal(prisma, (globalThis as any).prisma, 'must use the fake database')

  const provider = (id: string): any => authOptions.providers.find((p: any) => (p.options?.id ?? p.id) === id)
  const login = (credentials: any) => provider('credentials').options.authorize(credentials, {})
  const demo = (account: any) => provider('demo').options.authorize({ account }, {})
  const test = async (name: string, fn: () => Promise<void>) => { await fn(); console.log(`PASS ${name}`) }

  await test('correct password signs in with the stored role', async () => {
    assert.equal((await login({ email: ' Boss@Example.com ', password: 'a-Good-Password-1' })).role, 'SUPER_ADMIN')
  })
  await test('wrong, empty and missing passwords are refused', async () => {
    for (const password of ['wrong', '', undefined, { a: 1 }]) {
      assert.equal(await login({ email: 'boss@example.com', password }), null)
    }
  })
  await test('passwords published in the repository are refused', async () => {
    assert.equal(await login({ email: 'admin@trustnest.in', password: 'superadminpranjali' }), null)
    assert.equal(await login({ email: 'rajesh@emeraldelite.com', password: 'password123' }), null)
  })
  await test('accounts without a password cannot use password login', async () => {
    for (const password of ['', 'anything']) assert.equal(await login({ email: 'google@example.com', password }), null)
  })
  await test('unknown emails are refused and never created', async () => {
    for (const email of ['new-admin@example.com', 'pranjali@example.com', 'owner@example.com']) {
      assert.equal(await login({ email, password: 'superadminpranjali' }), null)
    }
    assert.equal(created, 0)
  })
  await test('database details do not reach the browser', async () => {
    offline = true
    const log = console.error
    console.error = () => {}
    try {
      await assert.rejects(login({ email: 'boss@example.com', password: 'x' }), /temporarily unavailable/)
    } finally {
      console.error = log
      offline = false
    }
  })
  await test('demo login opens only the resident and the owner', async () => {
    assert.equal((await demo('resident')).role, 'TENANT')
    assert.equal((await demo('owner')).role, 'OWNER')
    for (const key of ['admin', 'SUPER_ADMIN', 'admin@trustnest.in', 'constructor', '__proto__', '', undefined]) {
      assert.equal(await demo(key), null)
    }
  })
  await test('demo login is refused if the account was given a privileged role', async () => {
    const owner = users.find(u => u.id === 'owner')!
    owner.role = 'SUPER_ADMIN'
    assert.equal(await demo('owner'), null)
    owner.role = 'OWNER'
  })

  const otpLogin = async (email: string) => {
    await sendOtpAction(email, 'EMAIL')
    return verifyOtpAction(email, 'EMAIL', '123456')
  }
  await test('demo OTP still signs in residents', async () => {
    const result = await otpLogin('priya.sharma@gmail.com')
    assert.equal(result.success, true)
    assert.equal((await login({ otpAuthToken: result.authToken })).role, 'TENANT')
  })
  await test('demo OTP cannot open owner or admin accounts', async () => {
    for (const email of ['boss@example.com', 'rajesh@emeraldelite.com']) {
      const result = await otpLogin(email)
      assert.equal(result.success, false)
      assert.equal(result.authToken, undefined)
      assert.equal(result.user, undefined)
      // Even with the token from the database, sign-in itself refuses
      const token = otps.findLast(o => o.target === email).authToken
      assert.ok(token)
      const log = console.error
      console.error = () => {}
      try {
        await assert.rejects(login({ otpAuthToken: token }), /resident accounts/)
      } finally {
        console.error = log
      }
    }
  })
  console.log('\nAll login security checks passed.')
}

main().catch(error => { console.error('FAIL', error); process.exit(1) })
