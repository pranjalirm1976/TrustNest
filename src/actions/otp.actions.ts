'use server'

import { OtpService, normalizeEmail, normalizePhoneNumber } from '@/services/otp/otp.service'
import { prisma } from '@/lib/prisma'

export async function sendOtpAction(target: string, type: 'EMAIL' | 'PHONE') {
  return await OtpService.sendOtp({
    target,
    type
  })
}

export async function verifyOtpAction(
  target: string, 
  type: 'EMAIL' | 'PHONE', 
  otp: string, 
  userName?: string
) {
  const result = await OtpService.verifyOtp({
    target,
    type,
    otp,
    userName
  })

  // Don't hand out a login token or account details that demo OTP can't use
  if (result.success && result.user && !OtpService.canSignInWithOtp(result.user.role)) {
    return {
      success: false,
      message: 'Demo OTP is only available for resident accounts. Please sign in with your password.'
    }
  }

  return result
}

export async function getOtpConfigAction() {
  const isDemo = OtpService.isDemoMode()
  return {
    isDemo,
    demoOtp: isDemo ? '123456' : null,
    provider: isDemo ? 'DEMO' : 'MSG91'
  }
}
