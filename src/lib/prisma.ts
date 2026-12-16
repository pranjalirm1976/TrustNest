import { PrismaClient } from '@prisma/client'
import { getDatabaseUrl } from './env'

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

function createPrismaClient(): PrismaClient {
  const url = getDatabaseUrl()
  return new PrismaClient({
    // Without a URL, Prisma itself reports the missing DATABASE_URL on the first query
    ...(url ? { datasources: { db: { url } } } : {}),
    log: process.env.NODE_ENV === 'development'
      ? ['warn', 'error']
      : ['error'],
  })
}

export const prisma = globalForPrisma.prisma ?? createPrismaClient()

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma
}
