import { Router } from 'express'
import { requireAuth } from '../middleware/auth.js'
import { HttpError } from '../lib/http-error.js'
import { billingStatus, claimLicense, publicPrice } from '../services/billing-service.js'

export const billingRouter = Router()

/**
 * The Self-host price, without signing in, for the landing page's pricing.
 * Any site may read it, so it sets its own CORS header.
 */
billingRouter.get('/price', async (_req, res) => {
  res.set('Access-Control-Allow-Origin', '*')
  res.set('Cache-Control', 'public, max-age=300')
  res.json({ data: await publicPrice() })
})

billingRouter.use(requireAuth)

/** The user's plan: whether they hold the Self-host license, and its price. */
billingRouter.get('/', async (req, res) => {
  res.json({ data: await billingStatus(req.user!.id) })
})

/**
 * After Tiun's checkout: { token } is the Tiun session's verification token
 * (tiun.getUserVerificationToken()). Grants the license if that Tiun account
 * bought it. Answers the plan, as GET / does.
 */
billingRouter.post('/claim', async (req, res) => {
  const token = (req.body as { token?: unknown } | undefined)?.token
  if (typeof token !== 'string' || !token || token.length > 8192) {
    throw new HttpError(400, 'invalid_token', 'A Tiun verification token is required.')
  }
  res.json({ data: await claimLicense(req.user!.id, token) })
})
