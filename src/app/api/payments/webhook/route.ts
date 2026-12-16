import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import crypto from 'crypto'

/** Cashfree signs base64(HMAC-SHA256(timestamp + raw body, secret key)) */
function hasValidSignature(req: NextRequest, rawBody: string, secret: string): boolean {
  const signature = req.headers.get('x-webhook-signature')
  const timestamp = req.headers.get('x-webhook-timestamp')
  if (!signature || !timestamp) return false

  const expected = crypto.createHmac('sha256', secret).update(timestamp + rawBody).digest()
  const received = Buffer.from(signature, 'base64')
  return received.length === expected.length && crypto.timingSafeEqual(received, expected)
}

export async function POST(req: NextRequest) {
  // Demo payments never use webhooks, so nothing may change payments this way
  if (process.env.PAYMENT_MODE?.toUpperCase() !== 'CASHFREE') {
    return NextResponse.json({ error: 'Payment webhooks are disabled in demo mode' }, { status: 403 })
  }

  const secret = process.env.CASHFREE_SECRET_KEY?.trim()
  if (!secret) {
    console.error('[Payment Webhook] CASHFREE_SECRET_KEY is not set, so the request was refused.')
    return NextResponse.json({ error: 'Webhook is not configured' }, { status: 503 })
  }

  try {
    const rawBody = await req.text()
    if (!hasValidSignature(req, rawBody, secret)) {
      return NextResponse.json({ error: 'Invalid webhook signature' }, { status: 401 })
    }

    const body = JSON.parse(rawBody)
    const eventType = body.type || body.event
    const data = body.data || body
    const orderId = data.order?.order_id || data.orderId || data.transactionId

    console.log(`[Payment Webhook] Event: ${eventType}`)

    // The status filters stop a late or repeated event from undoing a refund or a completed payment
    if (eventType === 'PAYMENT_SUCCESS_WEBHOOK' || eventType === 'PAYMENT_SUCCESS') {
      if (orderId) {
        await prisma.payment.updateMany({
          where: { transactionId: orderId, status: { in: ['PENDING', 'FAILED'] } },
          data: {
            status: 'PAID',
            paidAt: new Date()
          }
        })
      }
    } else if (eventType === 'PAYMENT_FAILED_WEBHOOK' || eventType === 'PAYMENT_FAILED') {
      if (orderId) {
        await prisma.payment.updateMany({
          where: { transactionId: orderId, status: 'PENDING' },
          data: {
            status: 'FAILED',
            failureReason: data.payment?.payment_message || 'Payment failed via webhook'
          }
        })
      }
    } else if (eventType === 'SUBSCRIPTION_CHARGED_WEBHOOK') {
      const subscriptionId = data.subscription?.subscription_id || data.subscriptionId
      if (subscriptionId) {
        await prisma.ownerSubscription.updateMany({
          where: { cfSubscriptionId: subscriptionId },
          data: { status: 'ACTIVE' }
        })
      }
    }

    return NextResponse.json({ status: 'SUCCESS', message: 'Webhook processed successfully' })
  } catch (error) {
    console.error('[Payment Webhook] Error:', error)
    return NextResponse.json({ error: 'Webhook processing failed' }, { status: 500 })
  }
}
