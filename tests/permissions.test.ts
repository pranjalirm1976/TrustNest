/**
 * Who may change what. Uses a fake database and fake sessions, so it never
 * connects to anything: npx tsx tests/permissions.test.ts
 */
import assert from 'node:assert/strict'
import crypto from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import bcrypt from 'bcryptjs'

// --- Fakes -----------------------------------------------------------------
type FakeUser = { id: string; role: string; name: string; email: string }
let currentUser: FakeUser | null = null
const as = (id: string, role: string): FakeUser => ({ id, role, name: id, email: `${id}@example.com` })
const ownerA = as('owner-a', 'OWNER')
const ownerB = as('owner-b', 'OWNER')
const residentA = as('resident-a', 'TENANT')
const residentB = as('resident-b', 'TENANT')
const admin = as('admin', 'SUPER_ADMIN')

function replaceModule(name: string, overrides: Record<string, unknown>) {
  const path = require.resolve(name)
  const real = require(path)
  require.cache[path]!.exports = { ...real, ...overrides }
}
replaceModule('next-auth', { getServerSession: async () => (currentUser ? { user: currentUser } : null) })
replaceModule('next/cache', { revalidatePath: () => {} })

// Every record belongs to owner A and resident A
const property = { id: 'property-a', ownerId: 'owner-a', name: 'PG A', priceFrom: 1, floors: [], gender: 'UNISEX' }
const room = { id: 'room-a', floorId: 'floor-a', roomNumber: '1', capacity: 2, floor: { id: 'floor-a', propertyId: property.id, property } }
const record = {
  id: 'record-a', ownerId: 'owner-a', tenantId: 'resident-a', userId: 'resident-a', role: 'TENANT',
  propertyId: property.id, property, room, floor: room.floor, stays: [], status: 'PENDING', totalAmount: 1,
  stay: { tenantId: 'resident-a', bed: { room } }, user: residentA, selectedBeds: '[]', title: 't', payments: [],
}
const registered = { id: 'resident-a', email: 'taken@example.com', name: 'A', role: 'TENANT', passwordHash: bcrypt.hashSync('right-Password-1', 4) }

let writes: { table: string; method: string; args: any }[] = []
const tables: Record<string, any> = {
  property: { findUnique: async () => property },
  room: { findUnique: async () => room, findMany: async () => [] },
  residentStay: { findFirst: async ({ where }: any) => (where.tenantId === 'resident-a' ? record : null) },
  user: { findUnique: async ({ where }: any) => (where.email === registered.email ? registered : null), count: async () => 1 },
}
const READS = /^(find|count|aggregate|groupBy)/
const db: any = new Proxy({}, {
  get: (_t, table: string) => {
    if (table === 'then') return undefined
    if (table === '$transaction') return async (work: any) => (typeof work === 'function' ? work(db) : Promise.all(work))
    return new Proxy({}, {
      get: (_m, method: string) => async (args: any) => {
        if (!READS.test(method)) {
          writes.push({ table, method, args })
          return { ...record, ...args?.data, count: 1 }
        }
        if (tables[table]?.[method]) return tables[table][method](args ?? {})
        return method === 'findMany' ? [] : method === 'count' ? 0 : record
      },
    })
  },
})
;(globalThis as any).prisma = db

// Runs an action and returns what it wrote. Refusals may throw or return an error.
async function writesBy(user: FakeUser | null, run: () => Promise<unknown>) {
  currentUser = user
  writes = []
  let result: any
  try { result = await run() } catch (error: any) { result = { success: false, error: error.message } }
  return { result, writes: writes.filter(w => w.table !== 'auditLog') }
}

const quiet = () => {}
console.error = console.warn = quiet
const log = console.log
console.log = (...args: unknown[]) => { if (String(args[0]).startsWith('PASS')) log(...args) }

async function main() {
  const actionsDir = join(__dirname, '..', 'src', 'actions')
  const actions: Record<string, any> = {}
  for (const file of readdirSync(actionsDir)) {
    if (readFileSync(join(actionsDir, file), 'utf8').includes("'use server'")) actions[file] = require(join(actionsDir, file))
  }
  const a: Record<string, (...args: any[]) => Promise<any>> = Object.assign({}, ...Object.values(actions))

  async function allow(user: FakeUser, run: () => Promise<unknown>, label: string) {
    const outcome = await writesBy(user, run)
    assert.ok(outcome.writes.length > 0, `${label}: should be allowed for ${user.id}, got ${JSON.stringify(outcome.result)}`)
  }
  async function refuse(user: FakeUser | null, run: () => Promise<unknown>, label: string) {
    const outcome = await writesBy(user, run)
    assert.deepEqual(outcome.writes, [], `${label}: ${user?.id ?? 'a visitor'} must not change anything`)
    assert.ok(!outcome.result?.success, `${label}: must report failure`)
  }

  // Signing up and one-time codes have to work before login
  const publicActions = new Set(['registerResident', 'sendOtpAction', 'verifyOtpAction', 'bookBed', 'getOtpConfigAction'])
  let checked = 0
  for (const [file, exported] of Object.entries(actions)) {
    for (const [name, action] of Object.entries(exported) as [string, any][]) {
      if (typeof action !== 'function' || publicActions.has(name)) continue
      const { writes: made } = await writesBy(null, () => action('record-a', 'PUBLISHED', 'x'))
      assert.deepEqual(made, [], `${file} ${name} changed data for a signed-out visitor`)
      checked++
    }
  }
  assert.ok(checked > 40, `only ${checked} actions found`)
  console.log(`PASS signed-out visitors cannot change anything through ${checked} server actions`)

  for (const [label, run] of Object.entries({
    verifyProperty: () => a.verifyProperty('property-a', 'PUBLISHED'),
    suspendProperty: () => a.suspendProperty('property-a'),
    restoreProperty: () => a.restoreProperty('property-a'),
    moderateReview: () => a.moderateReview('review-a', 'REMOVE'),
  })) {
    for (const user of [null, residentA, ownerA]) await refuse(user, run, label)
    await allow(admin, run, label)
  }
  console.log('PASS only platform staff can verify, suspend or moderate')

  await refuse(residentB, () => a.processRentPayment('rent-a'), 'processRentPayment')
  await allow(residentA, () => a.processRentPayment('rent-a'), 'processRentPayment')
  await refuse(residentB, () => a.processBookingPaymentDemo({ bookingId: 'booking-a' }), 'processBookingPaymentDemo')
  await allow(residentA, () => a.processBookingPaymentDemo({ bookingId: 'booking-a' }), 'processBookingPaymentDemo')
  console.log('PASS residents can only pay their own rent and bookings')

  for (const [label, run] of Object.entries({
    addComplaintComment: () => a.addComplaintComment('complaint-a', 'hello'),
    addComplaintReply: () => a.addComplaintReply('complaint-a', 'hello'),
  })) {
    for (const user of [residentB, ownerB]) await refuse(user, run, label)
    for (const user of [residentA, ownerA, admin]) await allow(user, run, label)
  }
  await refuse(ownerB, () => a.updateComplaintStatus('complaint-a', 'RESOLVED'), 'updateComplaintStatus')
  await refuse(residentA, () => a.updateComplaintStatus('complaint-a', 'RESOLVED'), 'updateComplaintStatus')
  const form = new FormData()
  for (const [key, value] of Object.entries({ category: 'FOOD', description: 'd', propertyId: 'property-a' })) form.set(key, value)
  await refuse(residentB, () => a.submitComplaint(form), 'submitComplaint')
  await allow(residentA, () => a.submitComplaint(form), 'submitComplaint')
  console.log('PASS complaints are limited to the resident, the owner and staff')

  const menu = { propertyId: 'property-a', mealType: 'LUNCH', isVeg: true, items: ['Dal'], imageUrl: '/x.jpg' }
  await refuse(ownerB, () => a.createFoodMenu(menu), 'createFoodMenu')
  await allow(ownerA, () => a.createFoodMenu(menu), 'createFoodMenu')
  await refuse(ownerB, () => a.addFloor('property-a', 1, 'First'), 'addFloor')
  await allow(ownerA, () => a.addFloor('property-a', 1, 'First'), 'addFloor')
  await refuse(ownerA, () => a.bulkUpdatePropertyInventoryAllocation('property-a', [{ bedId: 'bed-of-b', isTrustNestInventory: true }]), 'bulk allocation')
  await refuse(ownerA, () => a.apply3DTemplateToRooms('capture-a', ['room-of-b'], true), 'apply3DTemplateToRooms')
  console.log("PASS owners cannot change another owner's property, rooms or menu")

  const saved = tables.chatThread
  tables.chatThread = { findUnique: async () => null }
  const chat = await writesBy(residentB, () => a.getOrCreateChatThread({ propertyId: 'property-a', ownerId: 'victim' }))
  assert.equal(chat.writes[0].args.data.ownerId, 'owner-a')
  tables.chatThread = saved
  console.log('PASS a chat always goes to the real owner of the property')

  const book = (email: string, password?: string) => a.bookBed({
    propertyId: 'property-a', roomId: 'room-a', bedId: 'bed-a', moveInDate: '2030-01-01', termsAccepted: true,
    simulateFailure: true, guestInfo: { name: 'Guest', email, password },
  })
  for (const password of [undefined, '', 'wrong']) {
    const { writes: made, result } = await writesBy(null, () => book(' Taken@example.com ', password))
    assert.deepEqual(made, [])
    assert.match(result.error, /sign in/i)
  }
  assert.ok((await writesBy(null, () => book('taken@example.com', 'right-Password-1'))).writes.some(w => w.table === 'booking'))
  registered.role = 'SUPER_ADMIN'
  assert.deepEqual((await writesBy(null, () => book('taken@example.com', 'right-Password-1'))).writes, [])
  registered.role = 'TENANT'
  const fresh = await writesBy(null, () => book('new@example.com'))
  assert.equal(fresh.writes.find(w => w.table === 'user')?.args.data.passwordHash, '')
  assert.ok(fresh.writes.some(w => w.table === 'booking'))
  console.log("PASS a guest cannot book on someone else's account, and new guests still can book")

  const { POST: webhook } = require('../src/app/api/payments/webhook/route')
  const body = JSON.stringify({ type: 'PAYMENT_SUCCESS_WEBHOOK', data: { order: { order_id: 'txn-a' } } })
  const sign = (secret: string, text = body) => crypto.createHmac('sha256', secret).update('1700000000' + text).digest('base64')
  async function send(signature?: string, text = body) {
    writes = []
    const headers = new Headers({ 'x-webhook-timestamp': '1700000000' })
    if (signature) headers.set('x-webhook-signature', signature)
    const response = await webhook(new Request('http://localhost/api/payments/webhook', { method: 'POST', headers, body: text }))
    return [response.status, writes.length]
  }
  process.env.CASHFREE_SECRET_KEY = 'example-secret'
  for (const mode of ['', 'DEMO']) {
    process.env.PAYMENT_MODE = mode
    assert.deepEqual(await send(sign('example-secret')), [403, 0])
  }
  process.env.PAYMENT_MODE = 'CASHFREE'
  assert.deepEqual(await send(), [401, 0])
  assert.deepEqual(await send('short'), [401, 0])
  assert.deepEqual(await send(sign('wrong-secret')), [401, 0])
  assert.deepEqual(await send(sign('example-secret'), body.replace('txn-a', 'txn-b')), [401, 0])
  assert.deepEqual(await send(sign('example-secret')), [200, 1])
  assert.deepEqual(writes[0].args.where.status, { in: ['PENDING', 'FAILED'] })
  process.env.CASHFREE_SECRET_KEY = ''
  assert.deepEqual(await send(sign('')), [503, 0])
  console.log('PASS the payment webhook only accepts correctly signed requests, and none in demo mode')

  const { POST: upload3D } = require('../src/app/api/3d/upload/route')
  for (const [user, status] of [[null, 401], [residentB, 403], [ownerB, 403], [ownerA, 400]] as const) {
    currentUser = user
    const photos = new FormData()
    photos.set('roomId', 'room-a')
    assert.equal((await upload3D(new Request('http://localhost/api/3d/upload', { method: 'POST', body: photos }))).status, status)
  }
  console.log("PASS 3D uploads are refused for another owner's room")
}

main().catch(error => {
  process.stderr.write(`FAIL ${error.stack}\n`)
  process.exit(1)
})
