import { router, Stack } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { HeaderButton } from '@/components/AppHeader'
import EmptyState from '@/components/EmptyState'
import Icon from '@/components/Icon'
import Page from '@/components/Page'
import { PlanBuy, PlanMore, PlanPerks, PlanPrice, usePlan } from '@/components/Plan'
import { useColors } from '@/lib/theme'

/** The Self-host plan, on its own. */
export default function Plan() {
  const c = useColors()
  const plan = usePlan(() => router.back())

  return (
    <>
      <Stack.Screen
        options={{
          title: 'Self-host',
          headerLeft: () => (
            <HeaderButton label="Close" onPress={() => router.back()}>
              <Icon ios="xmark" md="close" size={17} color={c.foreground} />
            </HeaderButton>
          ),
        }}
      />
      {plan.shown ? (
        <Page>
          <PlanPrice price={plan.price} />
          <PlanPerks />
          <View style={styles.actions}>
            <PlanBuy {...plan} />
            <PlanMore {...plan} />
          </View>
        </Page>
      ) : (
        <EmptyState
          ios="exclamationmark.circle"
          md="error"
          title="Not available now"
          line="The App Store can’t be reached. Try again later."
        />
      )}
    </>
  )
}

const styles = StyleSheet.create({ actions: { gap: 10 } })
