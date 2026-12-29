import { useEffect, useEffectEvent, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Button from '@/components/Button'
import Icon from '@/components/Icon'
import { Text } from '@/components/Text'
import { useBilling } from '@/hooks/useBilling'
import { type PurchaseResult, usePurchases } from '@/hooks/usePurchases'
import { haptics, notify } from '@/lib/feedback'
import { openPage, PRIVACY_URL, TERMS_URL } from '@/lib/legal'
import { useColors } from '@/lib/theme'

/*
 * The Self-host plan, bought through the App Store: what its own screen (/plan)
 * and the end of onboarding both show.
 */

/** What the plan gives, as web lists it. */
const PERKS = [
  'Unlimited tasks',
  'Connect any coding agent',
  'Connect any sandbox provider',
  'Terminal, previews, computer use, etc.',
  'Work saved and restored',
  'Early access to new features',
  'Free lifetime updates',
  'Priority support',
]

/** What to say when it didn't end with the plan; closing Apple's sheet needs nothing said. */
const SAID: Partial<Record<PurchaseResult, [title: string, message: string]>> = {
  pending: ['Waiting for approval', 'You’ll have the plan as soon as the purchase is approved.'],
  taken: ['Already used', 'This Apple Account’s purchase belongs to another Lunal account. Sign in to that one to use it.'],
  none: ['Nothing to restore', 'This Apple Account hasn’t bought the Self-host plan.'],
  failed: ['That didn’t go through', 'If you were charged, tap Restore purchase, or open the app again later. You won’t be charged twice.'],
}

type Action = 'buy' | 'redeem' | 'restore'

/** Buying it, and `onLicensed` once they have it: bought, restored, or approved while this is open. */
export function usePlan(onLicensed: () => void) {
  const licensed = useBilling().data?.licensed
  const { canBuy, price, ...purchases } = usePurchases()
  const [busy, setBusy] = useState<Action | null>(null)

  const got = useEffectEvent(() => {
    haptics.success()
    onLicensed()
  })
  useEffect(() => {
    if (licensed) got()
  }, [licensed])

  const run = async (what: Action) => {
    setBusy(what)
    const result = await purchases[what]()
    // Done: the plan is on its way in, which closes this.
    if (result === 'done') return
    setBusy(null)
    const said = SAID[result]
    if (!said) return
    if (result !== 'pending') haptics.error()
    notify(...said)
  }

  return { shown: canBuy || !!busy || !!licensed, price, busy, run }
}
export type PlanState = ReturnType<typeof usePlan>

export function PlanPrice({ price, centered }: { price?: string; centered?: boolean }) {
  const c = useColors()
  return (
    <View style={styles.head}>
      <View style={[styles.price, centered && styles.centered]}>
        <Text style={[styles.amount, { color: c.foreground }]}>{price}</Text>
        <Text style={[styles.once, { color: c.fgSubtle }]}>once</Text>
      </View>
      <Text style={[styles.line, centered && styles.centerText, { color: c.fgMuted }]}>
        Start tasks with your own agents and sandboxes. Pay once, yours for good, here and on the web.
      </Text>
    </View>
  )
}

export function PlanPerks() {
  const c = useColors()
  return (
    <View style={styles.perks}>
      {PERKS.map((perk) => (
        <View key={perk} style={styles.perk}>
          <Icon ios="checkmark" md="check" size={15} color={c.brand} />
          <Text style={[styles.perkText, { color: c.foreground }]}>{perk}</Text>
        </View>
      ))}
    </View>
  )
}

export function PlanBuy({ busy, run }: PlanState) {
  return <Button label="Get Self-host" loading={busy === 'buy'} disabled={!!busy} onPress={() => void run('buy')} />
}

/** The other ways to it, and what's agreed to. `compact`: both ways on one line. */
export function PlanMore({ busy, run, compact }: PlanState & { compact?: boolean }) {
  const c = useColors()
  return (
    <>
      <View style={compact ? styles.ways : styles.stacked}>
        <Button
          small={compact}
          label="Use a coupon code"
          variant="ghost"
          loading={busy === 'redeem'}
          disabled={!!busy}
          onPress={() => void run('redeem')}
        />
        <Button
          small={compact}
          label="Restore purchase"
          variant="ghost"
          loading={busy === 'restore'}
          disabled={!!busy}
          onPress={() => void run('restore')}
        />
      </View>
      <Text style={[styles.legal, { color: c.fgSubtle }]}>
        <Text accessibilityRole="link" style={styles.link} onPress={() => openPage(TERMS_URL)}>
          Terms
        </Text>
        {'  ·  '}
        <Text accessibilityRole="link" style={styles.link} onPress={() => openPage(PRIVACY_URL)}>
          Privacy Policy
        </Text>
      </Text>
    </>
  )
}

const styles = StyleSheet.create({
  head: { gap: 8 },
  price: { flexDirection: 'row', alignItems: 'baseline', gap: 6 },
  centered: { justifyContent: 'center' },
  centerText: { textAlign: 'center' },
  amount: { fontSize: 30, fontWeight: '600', letterSpacing: -0.6 },
  once: { fontSize: 14 },
  line: { fontSize: 14, lineHeight: 20 },
  perks: { gap: 12 },
  perk: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  perkText: { flexShrink: 1, fontSize: 15 },
  stacked: { gap: 10 },
  ways: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center' },
  legal: { fontSize: 12.5, textAlign: 'center' },
  link: { fontSize: 12.5, textDecorationLine: 'underline' },
})
