/**
 * Lists accounts, or gives one existing account a new random password.
 *
 *   npx tsx scripts/reset-password.ts list
 *   npx tsx scripts/reset-password.ts reset someone@example.com
 *
 * "list" only reads. "reset" asks you to retype the email, then changes that
 * account's password and nothing else. It never creates accounts or changes roles.
 * Uses DATABASE_URL from your .env file or shell.
 */
import { PrismaClient } from '@prisma/client'
import bcrypt from 'bcryptjs'
import { randomBytes } from 'node:crypto'
import { createInterface } from 'node:readline/promises'

async function list(prisma: PrismaClient) {
  const users = await prisma.user.findMany({
    select: { email: true, role: true, passwordHash: true, createdAt: true },
    orderBy: [{ role: 'asc' }, { createdAt: 'asc' }]
  })
  console.table(users.map(u => ({
    role: u.role,
    email: u.email,
    password: u.passwordHash ? 'set' : 'none (Google/OTP only)',
    created: u.createdAt.toISOString().slice(0, 10)
  })))
}

async function reset(prisma: PrismaClient, email: string) {
  const user = await prisma.user.findUnique({ where: { email }, select: { id: true, role: true } })
  if (!user) throw new Error(`No account found for ${email}. Nothing was changed.`)

  console.log(`Account: ${email} (${user.role})`)
  const rl = createInterface({ input: process.stdin, output: process.stdout })
  const answer = await rl.question('Retype the email to reset its password: ')
  rl.close()
  if (answer.trim().toLowerCase() !== email) throw new Error('Emails did not match. Nothing was changed.')

  const password = randomBytes(18).toString('base64url')
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: await bcrypt.hash(password, 12) }
  })
  console.log(`\nNew password: ${password}\nSave it in a password manager now. It is not stored anywhere else.`)
}

async function main() {
  const [command, rawEmail] = process.argv.slice(2)
  const email = rawEmail?.toLowerCase().trim()
  if (command !== 'list' && !(command === 'reset' && email)) {
    console.log('Usage:\n  npx tsx scripts/reset-password.ts list\n  npx tsx scripts/reset-password.ts reset <email>')
    process.exitCode = 1
    return
  }

  const prisma = new PrismaClient()
  try {
    if (command === 'list') await list(prisma)
    else await reset(prisma, email!)
  } finally {
    await prisma.$disconnect()
  }
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
