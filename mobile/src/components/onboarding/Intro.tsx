import { useRef, useState } from 'react'
import { Pressable, ScrollView, type ScrollViewInstance, StyleSheet, useWindowDimensions, View } from 'react-native'
import Button from '@/components/Button'
import Icon from '@/components/Icon'
import { ArtBox, AwayArt, HandoffArt, ReviewArt, WelcomeArt } from '@/components/onboarding/Art'
import Frame, { INTRO_PAGES, type IntroPage, Titles } from '@/components/onboarding/Frame'
import { Text } from '@/components/Text'
import { haptics } from '@/lib/feedback'
import { GOALS, goalById, saveGoals, savedGoals, setWelcomed } from '@/lib/goals'
import { PUSH } from '@/lib/push'
import { useColors } from '@/lib/theme'

const COPY: Record<IntroPage, { title: string; line: string }> = {
  welcome: { title: 'Welcome to Lunal', line: 'Run Claude Code, Codex and more in the cloud, right from your phone.' },
  goals: { title: 'What do you want done?', line: 'Pick as many as you like.' },
  handoff: { title: 'Just say what you want', line: 'Your agent starts on its own cloud machine.' },
  away: {
    title: 'It works while you’re away',
    line: PUSH ? 'Close the app. You’ll hear when it’s done.' : 'Close the app, and come back when it’s done.',
  },
  review: { title: 'Read it, then ship it', line: 'See every change, then open a pull request.' },
}

/** What Lunal does, in a few pages to swipe through, before signing in. Once per phone. */
export default function Intro({ onDone, onClose }: { onDone: (to: 'signup' | 'signin') => void; onClose?: () => void }) {
  const { width } = useWindowDimensions()
  const pager = useRef<ScrollViewInstance>(null)
  const [index, setIndex] = useState(0)
  const [goals, setGoals] = useState(savedGoals)
  const page = INTRO_PAGES[index]!
  const goal = goalById(goals[0]) ?? GOALS[0]

  const turnTo = (to: number) => pager.current?.scrollTo({ x: to * width, animated: true })
  const done = (to: 'signup' | 'signin') => {
    setWelcomed()
    onDone(to)
  }
  // In the order picked: the first one leads.
  const toggle = (id: string) => {
    const next = goals.includes(id) ? goals.filter((other) => other !== id) : [...goals, id]
    haptics.select()
    setGoals(next)
    saveGoals(next)
  }

  return (
    <Frame
      page={page}
      onBack={index > 0 ? () => turnTo(index - 1) : undefined}
      onClose={onClose}
      actions={
        <>
          <Button
            label={page === 'review' ? 'Get started' : 'Continue'}
            onPress={() => (page === 'review' ? done('signup') : turnTo(index + 1))}
          />
          {page === 'welcome' && <Button label="I already have an account" variant="ghost" onPress={() => done('signin')} />}
        </>
      }
    >
      <ScrollView
        ref={pager}
        horizontal
        pagingEnabled
        bounces={false}
        overScrollMode="never"
        showsHorizontalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={({ nativeEvent }) => {
          const at = Math.round(nativeEvent.contentOffset.x / width)
          if (at !== index && INTRO_PAGES[at]) setIndex(at)
        }}
      >
        {INTRO_PAGES.map((id, i) => (
          <View key={id} accessibilityElementsHidden={i !== index} style={[styles.page, { width }]}>
            {id === 'goals' ? (
              <ScrollView style={styles.wide} contentContainerStyle={styles.goals} showsVerticalScrollIndicator={false}>
                <Titles {...COPY.goals} />
                <Goals picked={goals} onToggle={toggle} />
              </ScrollView>
            ) : (
              <>
                <ArtBox>
                  {id === 'welcome' && <WelcomeArt on={i === index} />}
                  {/* Another goal is another picture, played from the start. */}
                  {id === 'handoff' && <HandoffArt key={goal.id} on={i === index} goal={goal} />}
                  {id === 'away' && <AwayArt key={goal.id} on={i === index} goal={goal} />}
                  {id === 'review' && <ReviewArt key={goal.id} on={i === index} goal={goal} />}
                </ArtBox>
                <View style={styles.words}>
                  <Titles {...COPY[id]} />
                </View>
              </>
            )}
          </View>
        ))}
      </ScrollView>
    </Frame>
  )
}

function Goals({ picked, onToggle }: { picked: string[]; onToggle: (id: string) => void }) {
  const c = useColors()
  return (
    <View style={styles.grid}>
      {GOALS.map(({ id, label, ios, md }) => {
        const on = picked.includes(id)
        return (
          <Pressable
            key={id}
            accessibilityRole="checkbox"
            accessibilityLabel={label}
            accessibilityState={{ checked: on }}
            onPress={() => onToggle(id)}
            style={({ pressed }) => [
              styles.goal,
              { backgroundColor: on ? c.brandSoft : pressed ? c.wash : c.surface, borderColor: on ? c.brandEdge : c.border },
            ]}
          >
            <Icon ios={ios} md={md} size={24} color={on ? c.brand : c.fgMuted} />
            <Text style={[styles.goalLabel, { color: c.foreground }]}>{label}</Text>
            {on && (
              <View style={styles.check}>
                <Icon ios="checkmark.circle.fill" md="check_circle" size={18} color={c.brand} />
              </View>
            )}
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  page: { flex: 1, alignItems: 'center' },
  words: { width: '100%', maxWidth: 480, minHeight: 116, paddingHorizontal: 24, paddingTop: 12, paddingBottom: 18 },
  wide: { width: '100%' },
  goals: {
    flexGrow: 1,
    width: '100%',
    maxWidth: 480,
    alignSelf: 'center',
    justifyContent: 'center',
    gap: 26,
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: 12 },
  goal: {
    flexGrow: 1,
    flexBasis: '45%',
    minHeight: 104,
    justifyContent: 'space-between',
    gap: 12,
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    padding: 14,
  },
  goalLabel: { fontSize: 15, fontWeight: '500' },
  check: { position: 'absolute', top: 12, right: 12 },
})
