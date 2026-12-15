import { NextAuthOptions } from 'next-auth'
import CredentialsProvider from 'next-auth/providers/credentials'
import GoogleProvider from 'next-auth/providers/google'
import { prisma } from './prisma'
import { Role } from './types'
import { OtpService } from '@/services/otp/otp.service'
import { verifyPassword } from './password'
import { DEMO_ACCOUNTS, isDemoAccountKey } from './demo-accounts'

// Extend NextAuth types
declare module 'next-auth' {
  interface Session {
    user: {
      id: string
      email: string
      name: string
      role: Role
    }
  }

  interface User {
    id: string
    email: string
    name: string
    role: Role
  }
}

declare module 'next-auth/jwt' {
  interface JWT {
    id: string
    role: Role
  }
}

export const authOptions: NextAuthOptions = {
  providers: [
    CredentialsProvider({
      id: 'credentials',
      name: 'credentials',
      credentials: {
        email: {
          label: 'Email',
          type: 'email',
          placeholder: 'admin@trustnest.in'
        },
        password: {
          label: 'Password',
          type: 'password'
        },
        otpAuthToken: {
          label: 'OTP Auth Token',
          type: 'text'
        }
      },
      async authorize(credentials: any) {
        try {
          // 0. Handle One-Time Verified OTP Handshake Token
          if (credentials?.otpAuthToken) {
            const otpRecord = await prisma.otpVerification.findUnique({
              where: { authToken: credentials.otpAuthToken }
            })

            if (!otpRecord || otpRecord.status !== 'VERIFIED') {
              throw new Error('Invalid or expired OTP authentication session.')
            }

            // Invalidate the one-time authToken immediately
            await prisma.otpVerification.update({
              where: { id: otpRecord.id },
              data: { authToken: null }
            }).catch(() => null)

            // Resolve verified user by email or phone
            let otpUser = null
            if (otpRecord.type === 'EMAIL') {
              otpUser = await prisma.user.findUnique({
                where: { email: otpRecord.target }
              })
            } else {
              otpUser = await prisma.user.findFirst({
                where: { phone: otpRecord.target }
              })
            }

            if (!otpUser) {
              throw new Error('User account not found for verified OTP.')
            }

            if (!OtpService.canSignInWithOtp(otpUser.role)) {
              throw new Error('Demo OTP is only available for resident accounts.')
            }

            return {
              id: otpUser.id,
              email: otpUser.email,
              name: otpUser.name,
              role: otpUser.role as Role
            }
          }

          if (!credentials?.email) {
            throw new Error('Email is required')
          }

          const rawEmail = credentials.email.toLowerCase().trim()

          const user = await prisma.user.findUnique({
            where: { email: rawEmail }
          }).catch((dbError) => {
            // Keep database details in the server log, not in the browser
            console.error('Login database error:', dbError)
            throw new Error('Sign-in is temporarily unavailable. Please try again later.')
          })

          // Unknown emails are rejected, never turned into new accounts.
          // Both cases return the same result so the form can't reveal which.
          const passwordOk = await verifyPassword(credentials.password, user?.passwordHash)
          if (!user || !passwordOk) return null

          return {
            id: user.id,
            email: user.email,
            name: user.name,
            role: user.role as Role
          }
        } catch (error) {
          console.error('Auth error:', error)
          throw error
        }
      }
    }),
    // One-click demo login. The browser only sends "resident" or "owner".
    CredentialsProvider({
      id: 'demo',
      name: 'demo',
      credentials: {
        account: { label: 'Demo account', type: 'text' }
      },
      async authorize(credentials) {
        const key = credentials?.account
        if (!isDemoAccountKey(key)) return null

        const demo = DEMO_ACCOUNTS[key]
        const user = await prisma.user.findUnique({ where: { email: demo.email } })

        // Refuse if the stored role is not the expected one, so demo login
        // can never open a privileged account.
        if (!user || user.role !== demo.role) return null

        return { id: user.id, email: user.email, name: user.name, role: demo.role }
      }
    }),
    GoogleProvider({
      clientId: (process.env.GOOGLE_CLIENT_ID || '').trim(),
      clientSecret: (process.env.GOOGLE_CLIENT_SECRET || '').trim(),
      allowDangerousEmailAccountLinking: true,
      authorization: {
        params: {
          prompt: 'select_account',
          access_type: 'offline',
          response_type: 'code'
        }
      }
    })
  ],
  session: {
    strategy: 'jwt',
    maxAge: 30 * 24 * 60 * 60 // 30 days
  },
  jwt: {
    maxAge: 30 * 24 * 60 * 60 // 30 days
  },
  callbacks: {
    async signIn({ user, account, profile }) {
      if (account?.provider === 'google') {
        try {
          const email = (user.email || (profile as any)?.email)?.toLowerCase().trim()
          if (!email) {
            console.error('[Google OAuth] No email received from provider profile')
            return false
          }

          const rawName = user.name || (profile as any)?.name || 'Resident User'

          // Atomic upsert: Safely find or create the user without race condition errors
          const dbUser = await prisma.user.upsert({
            where: { email },
            update: {
              emailVerified: new Date(),
              emailVerifiedAt: new Date()
            },
            create: {
              email,
              name: rawName,
              role: 'TENANT', // Strict User role
              passwordHash: '',
              emailVerified: new Date(),
              emailVerifiedAt: new Date()
            }
          })

          user.id = dbUser.id
          user.role = dbUser.role as Role
          user.name = dbUser.name
          return true
        } catch (error: any) {
          console.error('[Google OAuth] signIn callback error:', error?.message || error)
          // Fallback: If DB query had transient error, allow user through with token resolution in jwt callback
          return true
        }
      }
      return true
    },
    async jwt({ token, user, account }) {
      if (user) {
        token.id = user.id
        token.role = user.role || 'TENANT'
        token.email = user.email
        token.name = user.name
      }
      // Ensure token always has valid id and role resolved from database
      if ((!token.id || !token.role) && token.email) {
        try {
          const dbUser = await prisma.user.findUnique({ where: { email: token.email } })
          if (dbUser) {
            token.id = dbUser.id
            token.role = dbUser.role as Role
            token.name = dbUser.name || token.name
          }
        } catch (_) {}
      }
      if (!token.role) {
        token.role = 'TENANT'
      }
      return token
    },
    async session({ session, token }) {
      if (token) {
        session.user = {
          id: (token.id as string) || (token.sub as string),
          email: token.email as string,
          name: token.name as string,
          role: (token.role as Role) || 'TENANT'
        }
      }
      return session
    }
  },
  pages: {
    signIn: '/tenant/login',
    error: '/tenant/login'
  },
  secret: (process.env.NEXTAUTH_SECRET || 'trustnest-super-secure-jwt-production-secret-key-32-chars').trim(),
  logger: {
    error(code, metadata) {
      console.error('[NextAuth Error]', code, metadata)
    },
    warn(code) {
      console.warn('[NextAuth Warn]', code)
    }
  }
}

export default authOptions