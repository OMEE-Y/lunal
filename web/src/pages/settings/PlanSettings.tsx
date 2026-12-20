import { SelfHostPlan, SELF_HOST_PERKS } from '@/components/billing/PlanDialog'
import { rowsClass, SettingRow, SettingsFrame, SettingsSection } from '@/components/settings/SettingsFrame'
import { useEffect } from 'react'
import { useSearchParams } from 'react-router-dom'
import Badge from '@/components/ui/Badge'
import { Loading } from '@/components/ui/Spinner'
import { IconCheck } from '@/icons'
import { formatPrice, useBilling, useCheckout } from '@/hooks/useBilling'
import { apiErrorMessage } from '@/lib/apiError'
import { toast } from '@/lib/toast'

/** The user's plan: Self-host, bought once through Tiun. */
export default function PlanSettings() {
  const billing = useBilling()
  const checkout = useCheckout()
  const data = billing.data
  // ?buy=1, from the website's "Buy lifetime": opens checkout once the plan is known.
  const [params, setParams] = useSearchParams()
  const buy = params.get('buy') === '1'
  const ready = !!data
  const canBuy = !!data?.enabled && !data.licensed
  useEffect(() => {
    if (!buy || !ready) return
    setParams({}, { replace: true })
    if (canBuy) {
      checkout.mutate(undefined, {
        onError: (error) => toast.error("Couldn't open checkout", { description: apiErrorMessage(error) }),
      })
    }
    // checkout.mutate is stable; this runs once, when the plan arrives.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [buy, ready, canBuy, setParams])

  return (
    <SettingsFrame title="Plan" description="Lunal runs on your own agent subscriptions and sandbox keys.">
      {billing.isLoading || !data ? (
        <Loading />
      ) : !data.enabled ? (
        <SettingsSection>
          <div className={rowsClass}>
            <SettingRow title="Self-host" description="Payments aren't set up on this server, so everything is free.">
              <Badge tone="success">Active</Badge>
            </SettingRow>
          </div>
        </SettingsSection>
      ) : data.licensed ? (
        <SettingsSection>
          <div className={rowsClass}>
            <SettingRow
              title="Self-host"
              description={
                data.licensedAt
                  ? `Yours since ${new Date(data.licensedAt).toLocaleDateString(undefined, { dateStyle: 'medium' })}. Paid once.`
                  : 'Paid once.'
              }
            >
              <Badge tone="success">Active</Badge>
            </SettingRow>
            <div className="py-4">
              <ul className="space-y-2">
                {SELF_HOST_PERKS.map((perk) => (
                  <li key={perk} className="flex gap-2 text-[13px] leading-5 text-fg-muted">
                    <IconCheck className="mt-0.5 size-4 shrink-0 text-success" />
                    {perk}
                  </li>
                ))}
              </ul>
            </div>
            <SettingRow title="Receipts" description="Tiun emailed your receipt when you bought it." />
          </div>
        </SettingsSection>
      ) : (
        <SettingsSection
          title="No plan yet"
          description={`Add keys and set everything up for free. Starting tasks needs the Self-host plan${
            formatPrice(data.price) ? `, ${formatPrice(data.price)} once` : ''
          }.`}
        >
          <SelfHostPlan className="max-w-sm" />
        </SettingsSection>
      )}
    </SettingsFrame>
  )
}
