import { env } from '../config/env.js'
import { HttpError } from '../lib/http-error.js'
import { prisma } from '../lib/prisma.js'

/*
 * The Self-host license: one payment through Tiun lets a user start tasks on
 * their own keys. Our database is the source of truth.
 *
 * Tiun has its own accounts (an email and a one-time code), apart from
 * Clerk's. The app opens Tiun's checkout; once Tiun shows the purchase, the
 * app sends Tiun's verification token here (claimLicense), which links that
 * Tiun account to the user and grants the license. Tiun's webhooks cover a
 * buyer who leaves before that: product_access.add links by verified email,
 * product_access.remove takes the license back. Webhooks are unsigned, so
 * both only re-read the state from Tiun's API.
 *
 * Without Tiun configured, or with BILLING_ENABLED=false, billing is off and
 * nobody needs a license.
 */

export const billingEnabled =
  env.BILLING_ENABLED && Boolean(env.TIUN_API_KEY && env.TIUN_SNIPPET_ID && env.TIUN_SELFHOST_PRODUCT_ID)

const apiBase = () => (env.TIUN_SANDBOX ? 'https://api-sandbox.tiun.live' : 'https://api.tiun.live')

/** A call to Tiun's server API. A 404 comes back as null (no such user or product); other failures throw. */
const tiun = async (method: 'GET' | 'POST', path: string, body?: unknown) => {
  const res = await fetch(`${apiBase()}/live_api/s2s${path}`, {
    method,
    headers: { 'X-TIUN-API-KEY': env.TIUN_API_KEY!, ...(body !== undefined && { 'Content-Type': 'application/json' }) },
    ...(body !== undefined && { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(10_000),
  })
  if (res.status === 404) return null
  if (!res.ok) {
    console.error(`[tiun] ${method} ${path.replace(/\/users\/[^/]+/, '/users/…')} failed (${res.status}): ${(await res.text()).slice(0, 500)}`)
    throw new HttpError(502, 'billing_unavailable', 'Payments are unavailable right now. Try again in a minute.')
  }
  return (await res.json()) as Record<string, unknown>
}

type TiunUser = { userId: string; email: string; productAccess: string[] }

// --- What the license costs ---

type Price = { amount: number; currency: string }
let priceCache: { at: number; price: Price | null } | null = null
const PRICE_TTL_MS = 10 * 60_000

const SYMBOLS: Record<string, string> = { $: 'usd', '€': 'eur', '£': 'gbp', CHF: 'chf' }

/**
 * Reads "$ 4.99 once" (Tiun's pricing line, in English) as cents and a
 * currency. Tiun's API gives the price only as that line.
 */
export const parsePricingLine = (line: string): Price | null => {
  const amount = /(\d+(?:[.,]\d{3})*(?:\.\d{1,2})?)/.exec(line)?.[1]
  if (!amount) return null
  const cents = Math.round(Number(amount.replace(/,/g, '')) * 100)
  if (!Number.isFinite(cents) || cents <= 0) return null
  const symbol = Object.keys(SYMBOLS).find((s) => line.includes(s))
  return { amount: cents, currency: symbol ? SYMBOLS[symbol]! : 'usd' }
}

/** The license's price, from its Tiun product, so changing it there needs no deploy. Null if it can't be read. */
const licensePrice = async (): Promise<Price | null> => {
  if (priceCache && Date.now() - priceCache.at < PRICE_TTL_MS) return priceCache.price
  let price: Price | null = null
  try {
    const product = await tiun('GET', `/v1/products/${encodeURIComponent(env.TIUN_SELFHOST_PRODUCT_ID!)}?language=en`)
    if (typeof product?.pricingLine === 'string') price = parsePricingLine(product.pricingLine)
  } catch {
    // Shown without a price; checkout still has it.
  }
  priceCache = { at: Date.now(), price }
  return price
}

const ORIGINAL_KEY = 'selfhost.originalCents'

/** The crossed-out price shown beside the real one, in cents; 0 for none. Set from the admin dashboard. */
const originalCents = async () => {
  const row = await prisma.appSetting.findUnique({ where: { key: ORIGINAL_KEY } })
  const cents = Number(row?.value ?? 0)
  return Number.isInteger(cents) && cents > 0 ? cents : 0
}

/** For the admin dashboard: the charged price (Tiun's) and the crossed-out one. */
export const pricing = async () => {
  const price = billingEnabled ? await licensePrice() : null
  return {
    enabled: billingEnabled,
    currency: (price?.currency ?? 'usd').toUpperCase(),
    licenseCents: price?.amount ?? 0,
    originalCents: await originalCents(),
  }
}

/**
 * Sets the crossed-out price. The charged one lives on the Tiun product and is
 * changed in Tiun's dashboard: Tiun's API can't set it, so a different
 * licenseCents is refused rather than ignored.
 */
export const setPrices = async (input: { licenseCents: number; originalCents: number }) => {
  if (!billingEnabled) throw new HttpError(404, 'billing_disabled', 'Payments are not set up on this server.')
  priceCache = null
  const current = await licensePrice()
  if (!current) throw new HttpError(502, 'billing_unavailable', "Couldn't read the current price from Tiun.")
  if (input.licenseCents !== current.amount) {
    throw new HttpError(400, 'price_in_tiun', "Change the license price in Tiun's dashboard (my.tiun.business). Only the crossed-out price is set here.")
  }
  await prisma.appSetting.upsert({
    where: { key: ORIGINAL_KEY },
    create: { key: ORIGINAL_KEY, value: String(input.originalCents) },
    update: { value: String(input.originalCents) },
  })
  return pricing()
}

// --- The license ---

/** Whether the user may start tasks. */
export const hasLicense = (user: { selfHostLicensedAt: Date | null }) => !billingEnabled || user.selfHostLicensedAt !== null

/** Throws 402 unless the user may start tasks. Pass the user already loaded to skip reading it. */
export const requireLicense = async (userId: string, known?: { selfHostLicensedAt: Date | null }) => {
  if (!billingEnabled) return
  // The signed-in user, when the caller has it, saves a read.
  const user = known ?? (await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { selfHostLicensedAt: true } }))
  if (!hasLicense(user)) {
    throw new HttpError(402, 'license_required', 'Get the Self-host plan to start tasks.')
  }
}

/** The Self-host price with no user: for the landing page. */
export const publicPrice = async () => ({
  enabled: billingEnabled,
  /** In the currency's smallest unit (cents). */
  price: billingEnabled ? await licensePrice() : null,
  /** The crossed-out price, in cents; 0 for none. */
  originalPrice: billingEnabled ? await originalCents() : 0,
})

export const billingStatus = async (userId: string) => {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { selfHostLicensedAt: true } })
  return {
    /** Payments are set up on this server. When false, everything is free. */
    enabled: billingEnabled,
    plan: 'selfhost' as const,
    licensed: hasLicense(user),
    licensedAt: user.selfHostLicensedAt,
    /** In the currency's smallest unit (cents). */
    price: billingEnabled ? await licensePrice() : null,
    /** The crossed-out price, in cents; 0 for none. */
    originalPrice: billingEnabled ? await originalCents() : 0,
    /** What the app opens Tiun's checkout with. The snippet id is public. */
    checkout: billingEnabled
      ? { snippetId: env.TIUN_SNIPPET_ID!, productId: env.TIUN_SELFHOST_PRODUCT_ID!, sandbox: env.TIUN_SANDBOX }
      : null,
  }
}

const ownsLicense = (user: TiunUser | null) => !!user?.productAccess?.includes(env.TIUN_SELFHOST_PRODUCT_ID!)

const isUniqueViolation = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002'

/**
 * After Tiun's checkout: checks the Tiun session the app sends (a verification
 * token, good for 5 minutes) and, if that Tiun account owns the license, links
 * it to the user and grants it.
 */
export const claimLicense = async (userId: string, token: string) => {
  if (!billingEnabled) throw new HttpError(404, 'billing_disabled', 'Payments are not set up on this server.')
  const verified = (await tiun('POST', '/v2/users/verification', { userVerificationToken: token })) as {
    isAuthenticated?: boolean
    user?: TiunUser | null
  } | null
  if (!verified?.isAuthenticated || !verified.user) {
    throw new HttpError(401, 'tiun_signed_out', 'Your checkout session ended. Open checkout again to sign in.')
  }
  const tiunUser = verified.user
  if (!ownsLicense(tiunUser)) {
    throw new HttpError(402, 'not_purchased', `There's no Self-host purchase on ${tiunUser.email} yet.`)
  }
  const taken = await prisma.user.findUnique({ where: { tiunUserId: tiunUser.userId }, select: { id: true } })
  if (taken && taken.id !== userId) {
    throw new HttpError(409, 'purchase_in_use', `The Self-host purchase on ${tiunUser.email} belongs to another Lunal account.`)
  }
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId }, select: { selfHostLicensedAt: true } })
  try {
    await prisma.user.update({
      where: { id: userId },
      data: { tiunUserId: tiunUser.userId, selfHostLicensedAt: user.selfHostLicensedAt ?? new Date() },
    })
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new HttpError(409, 'purchase_in_use', `The Self-host purchase on ${tiunUser.email} belongs to another Lunal account.`)
    }
    throw error
  }
  console.log(`[tiun] license granted to ${userId}`)
  return billingStatus(userId)
}

// --- Webhooks ---

type TiunEvent = { id?: unknown; type?: unknown; payload?: { user_id?: unknown; product_id?: unknown } }

/**
 * Brings one Tiun account's license up to date from Tiun's API: the user it's
 * linked to, else (when it owns the license) a user with the same verified
 * email, so a buyer who left before the app claimed it still gets it.
 */
const syncTiunUser = async (tiunUserId: string) => {
  const info = (await tiun('GET', `/v1/users/${encodeURIComponent(tiunUserId)}/info`)) as TiunUser | null
  const owns = ownsLicense(info)
  const linked = await prisma.user.findUnique({ where: { tiunUserId }, select: { id: true, selfHostLicensedAt: true, selfHostOrderId: true } })

  if (owns) {
    const user =
      linked ??
      (info?.email
        ? await prisma.user.findFirst({
            where: { email: { equals: info.email, mode: 'insensitive' }, emailVerified: true, tiunUserId: null },
            select: { id: true, selfHostLicensedAt: true, selfHostOrderId: true },
          })
        : null)
    if (!user) {
      console.warn(`[tiun] purchase by ${tiunUserId}: no matching user yet (the app claims it when they come back)`)
      return
    }
    if (user.selfHostLicensedAt && linked) return
    await prisma.user.update({
      where: { id: user.id },
      data: { tiunUserId, selfHostLicensedAt: user.selfHostLicensedAt ?? new Date() },
    })
    console.log(`[tiun] license granted to ${user.id}`)
    return
  }

  // Gone from Tiun (refunded, or the account removed): take it back, unless it came from Polar.
  if (linked?.selfHostLicensedAt && !linked.selfHostOrderId) {
    await prisma.user.update({ where: { id: linked.id }, data: { selfHostLicensedAt: null } })
    console.log(`[tiun] license taken back from ${linked.id}`)
  }
}

/** Handles one delivery, once. False for a delivery already handled or not about the license. */
export const processTiunWebhook = async (event: TiunEvent) => {
  if (typeof event.id !== 'string' || typeof event.type !== 'string') return false
  const id = `tiun:${event.id}`
  if (await prisma.webhookEvent.findUnique({ where: { id } })) return false

  const { user_id: tiunUserId, product_id: productId } = event.payload ?? {}
  const handled =
    (event.type === 'product_access.add' || event.type === 'product_access.remove') &&
    productId === env.TIUN_SELFHOST_PRODUCT_ID &&
    typeof tiunUserId === 'string'
  if (handled) await syncTiunUser(tiunUserId)

  // Recorded only once handled: a failure answers 500 and Tiun retries.
  await prisma.webhookEvent.create({ data: { id, type: event.type } }).catch(() => {})
  return handled
}
