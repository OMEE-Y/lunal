import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useTheme } from 'next-themes'
import api from '@/lib/api'
import { initTiun, tiun, type TiunCheckout } from '@/lib/tiun'

export interface Billing {
  /** Payments are set up on this server. When false, everything is free. */
  enabled: boolean
  plan: 'selfhost'
  /** May start tasks. */
  licensed: boolean
  licensedAt: string | null
  /** In the currency's smallest unit (cents), or null if it couldn't be read. */
  price: { amount: number; currency: string } | null
  /** The crossed-out price, in cents; 0 for none. */
  originalPrice: number
  /** What Tiun's checkout opens with; null when payments are off. */
  checkout: TiunCheckout | null
}

export const BILLING_KEY = ['billing'] as const

export const useBilling = () =>
  useQuery({
    queryKey: BILLING_KEY,
    queryFn: async () => (await api.get('/billing')).data.data as Billing,
  })

/** The app's theme, for Tiun's overlay. */
export const useTiunAppearance = () => (useTheme().resolvedTheme === 'dark' ? 'dark' : 'light')

/**
 * Opens Tiun's checkout for the Self-host plan, over the page. Once Tiun shows
 * the purchase, TiunLicenseSync claims it for this account.
 */
export const useCheckout = () => {
  const billing = useBilling()
  const appearance = useTiunAppearance()
  return useMutation({
    mutationFn: async () => {
      const config = billing.data?.checkout
      if (!config) throw new Error('Payments are not set up on this server.')
      initTiun(config, appearance)
      await tiun.checkout({ productId: config.productId })
    },
  })
}

/** Sends the Tiun session to the API, which grants the license if that Tiun account bought it. */
export const useClaimLicense = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async () => {
      const token = await tiun.getUserVerificationToken()
      if (!token) throw new Error('Your checkout session ended. Open checkout again to sign in.')
      return (await api.post('/billing/claim', { token })).data.data as Billing
    },
    onSuccess: (data) => queryClient.setQueryData(BILLING_KEY, data),
  })
}

export const formatPrice = (price: Billing['price']) =>
  price
    ? new Intl.NumberFormat(undefined, { style: 'currency', currency: price.currency.toUpperCase() }).format(price.amount / 100)
    : null
