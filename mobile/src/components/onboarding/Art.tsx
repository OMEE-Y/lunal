import { Image } from 'expo-image'
import { type ReactNode, useEffect, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import Animated, {
  cancelAnimation,
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withTiming,
} from 'react-native-reanimated'
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg'
import { GitHubIcon } from '@/components/BrandIcons'
import Icon from '@/components/Icon'
import Logo from '@/components/Logo'
import { BouncingDots } from '@/components/Motion'
import { Text } from '@/components/Text'
import { GOALS, type Goal } from '@/lib/goals'
import { monoFont, useColors, useIsDark } from '@/lib/theme'

/*
 * Onboarding's pictures: the app's own pieces, drawn live, so they follow the
 * theme. Each plays once, when its page is first in view (`on`). None of it can
 * be pressed or is read out: the page's words say the same.
 */

const EASE = Easing.bezier(0.22, 1, 0.36, 1)

/** The most room a picture takes; with less, all of it gets smaller. */
const WIDTH = 344
const HEIGHT = 372

export function ArtBox({ children }: { children: ReactNode }) {
  const [scale, setScale] = useState(1)
  return (
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      pointerEvents="none"
      style={styles.box}
      onLayout={({ nativeEvent: { layout } }) => setScale(Math.min(1, layout.width / WIDTH, layout.height / HEIGHT))}
    >
      <View style={[styles.art, { transform: [{ scale }] }]}>{children}</View>
    </View>
  )
}

/** Fades and rises into place `delay` ms after its page comes into view, and stays. */
function Rise({
  on,
  delay = 0,
  from = 14,
  style,
  children,
}: {
  on: boolean
  delay?: number
  from?: number
  style?: object
  children: ReactNode
}) {
  const still = useReducedMotion()
  const shown = useSharedValue(0)
  useEffect(() => {
    if (on) shown.value = still ? 1 : withDelay(delay, withTiming(1, { duration: 420, easing: EASE }))
  }, [on, delay, still, shown])
  const animated = useAnimatedStyle(() => ({ opacity: shown.value, transform: [{ translateY: (1 - shown.value) * from }] }))
  return <Animated.View style={[style, animated]}>{children}</Animated.View>
}

/** True `ms` after `on`, and from then on. */
function useAfter(on: boolean, ms: number) {
  const still = useReducedMotion()
  const [passed, setPassed] = useState(false)
  useEffect(() => {
    if (!on || passed) return
    const timer = setTimeout(() => setPassed(true), still ? 0 : ms)
    return () => clearTimeout(timer)
  }, [on, passed, ms, still])
  return passed
}

export function Sticker({ width }: { width: number }) {
  const dark = useIsDark()
  return (
    <Image
      source={dark ? require('@/assets/images/logo-sticker-dark.webp') : require('@/assets/images/logo-sticker.webp')}
      style={{ width, aspectRatio: 336 / 340 }}
    />
  )
}

/** A raised tile with an agent's or a provider's mark. */
function MarkTile({ id, size = 46 }: { id: string; size?: number }) {
  const c = useColors()
  return (
    <View
      style={[styles.markTile, { width: size, height: size, borderRadius: size * 0.26, backgroundColor: c.surface, borderColor: c.border }]}
    >
      <Logo id={id} size={size * 0.5} />
    </View>
  )
}

// ---- Welcome: the logo, with the agents it runs going round it

const RINGS = [
  { radius: 98, ids: ['claude-code', 'codex', 'gemini', 'cursor'], turn: 1 },
  { radius: 150, ids: ['opencode', 'copilot', 'qwen', 'goose', 'kimi'], turn: -1 },
]

export function WelcomeArt({ on }: { on: boolean }) {
  const c = useColors()
  const still = useReducedMotion()
  const angle = useSharedValue(0)
  useEffect(() => {
    if (!on || still) return
    // From where it is, so coming back to the page doesn't make it jump.
    const from = angle.value % (2 * Math.PI)
    angle.value = from
    angle.value = withRepeat(withTiming(from + 2 * Math.PI, { duration: 70_000, easing: Easing.linear }), -1)
    return () => cancelAnimation(angle)
  }, [on, still, angle])
  return (
    <View style={styles.center}>
      {RINGS.map(({ radius }) => (
        <View
          key={radius}
          style={[styles.ring, { width: radius * 2, height: radius * 2, borderRadius: radius, borderColor: c.borderStrong }]}
        />
      ))}
      {RINGS.map(({ radius, ids, turn }) =>
        ids.map((id, i) => (
          <Orbiting
            key={id}
            id={id}
            radius={radius}
            start={(i / ids.length) * 2 * Math.PI + (turn < 0 ? 0.4 : 0.8)}
            turn={turn}
            angle={angle}
          />
        )),
      )}
      <Rise on={on} from={8}>
        <Sticker width={118} />
      </Rise>
    </View>
  )
}

function Orbiting({
  id,
  radius,
  start,
  turn,
  angle,
}: {
  id: string
  radius: number
  start: number
  turn: number
  angle: SharedValue<number>
}) {
  const place = useAnimatedStyle(() => {
    const at = start + turn * angle.value
    return { transform: [{ translateX: Math.cos(at) * radius }, { translateY: Math.sin(at) * radius }] }
  })
  return (
    <Animated.View style={[styles.orbiting, place]}>
      <MarkTile id={id} size={42} />
    </Animated.View>
  )
}

// ---- Handing a task off: it's typed, sent, and picked up

const LETTER_MS = 26

export function HandoffArt({ on, goal }: { on: boolean; goal: Goal }) {
  const c = useColors()
  const still = useReducedMotion()
  const [count, setCount] = useState(0)
  const length = goal.prompt.length
  const letters = still ? length : count
  const typing = on && letters < length
  useEffect(() => {
    if (!typing) return
    const timer = setInterval(() => setCount((n) => Math.min(n + 1, length)), LETTER_MS)
    return () => clearInterval(timer)
  }, [typing, length])
  const typed = on && letters >= length
  const sent = useAfter(typed, 450)

  const press = useSharedValue(1)
  useEffect(() => {
    if (sent && !still) press.value = withSequence(withTiming(0.86, { duration: 110 }), withTiming(1, { duration: 200, easing: EASE }))
  }, [sent, still, press])
  const pressed = useAnimatedStyle(() => ({ transform: [{ scale: press.value }] }))

  return (
    <View style={styles.stack}>
      <View style={[styles.card, styles.composer, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Text maxFontSizeMultiplier={1} style={[styles.prompt, { color: c.foreground }]}>
          {goal.prompt.slice(0, letters)}
          <Text style={{ color: typed ? 'transparent' : c.accent }}>|</Text>
        </Text>
        <View style={styles.composerRow}>
          <View style={[styles.chip, { backgroundColor: c.wash }]}>
            <Logo id="claude-code" size={14} />
            <Text maxFontSizeMultiplier={1} style={[styles.chipText, { color: c.foreground }]}>
              Claude Code
            </Text>
          </View>
          <View style={styles.fill} />
          <Animated.View style={[styles.send, { backgroundColor: letters ? c.foreground : c.fgFaint }, pressed]}>
            <Icon ios="arrow.up" md="arrow_upward" size={16} color={c.background} />
          </Animated.View>
        </View>
      </View>
      <Rise on={sent} delay={250} style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <View style={styles.thread}>
          <MarkTile id="claude-code" size={36} />
          <View style={styles.threadText}>
            <Text numberOfLines={1} maxFontSizeMultiplier={1} style={[styles.threadTitle, { color: c.foreground }]}>
              {goal.thread}
            </Text>
            <Text numberOfLines={1} maxFontSizeMultiplier={1} style={[styles.small, { color: c.fgSubtle }]}>
              acme/storefront
            </Text>
          </View>
          <BouncingDots />
        </View>
        <View style={[styles.steps, { borderTopColor: c.border }]}>
          {['Started a machine in the cloud', 'Cloned your repo', 'Reading the code'].map((step, i) => (
            <Rise key={step} on={sent} delay={700 + i * 550} from={6} style={styles.step}>
              <Icon ios="checkmark" md="check" size={12} color={c.success} />
              <Text maxFontSizeMultiplier={1} style={[styles.small, { color: c.fgMuted }]}>
                {step}
              </Text>
            </Rise>
          ))}
        </View>
      </Rise>
    </View>
  )
}

// ---- Away: a locked phone that hears about it

export function AwayArt({ on, goal }: { on: boolean; goal: Goal }) {
  const c = useColors()
  const other = GOALS.find((item) => item.id !== goal.id) ?? goal
  return (
    <View style={[styles.phone, { borderColor: c.borderStrong, backgroundColor: c.wash }]}>
      <View style={[styles.island, { backgroundColor: c.foreground }]} />
      <Text maxFontSizeMultiplier={1} style={[styles.date, { color: c.fgMuted }]}>
        Tuesday, June 9
      </Text>
      <Text maxFontSizeMultiplier={1} style={[styles.clock, { color: c.foreground }]}>
        9:41
      </Text>
      <View style={styles.notices}>
        <Rise on={on} delay={500} from={-26}>
          <Notice title="Claude Code finished" line={goal.thread} when="now" />
        </Rise>
        <Rise on={on} delay={1300} from={-26}>
          <Notice title="Codex finished" line={other.thread} when="4m ago" />
        </Rise>
      </View>
      <Svg style={styles.fade} width="100%" height={90}>
        <Defs>
          <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
            <Stop offset={0} stopColor={c.background} stopOpacity={0} />
            <Stop offset={1} stopColor={c.background} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect width="100%" height={90} fill="url(#fade)" />
      </Svg>
    </View>
  )
}

export function Notice({ title, line, when }: { title: string; line: string; when: string }) {
  const c = useColors()
  const dark = useIsDark()
  return (
    <View style={[styles.card, styles.notice, { backgroundColor: c.surface, borderColor: c.border }]}>
      <Image
        source={dark ? require('@/assets/images/icon-dark.png') : require('@/assets/images/icon.png')}
        style={[styles.appIcon, { borderColor: c.border }]}
      />
      <View style={styles.threadText}>
        <View style={styles.noticeTop}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1} style={[styles.noticeTitle, { color: c.foreground }]}>
            {title}
          </Text>
          <Text maxFontSizeMultiplier={1} style={[styles.when, { color: c.fgSubtle }]}>
            {when}
          </Text>
        </View>
        <Text numberOfLines={1} maxFontSizeMultiplier={1} style={[styles.small, { color: c.fgMuted }]}>
          {line}
        </Text>
      </View>
    </View>
  )
}

// ---- Review: the change, then its pull request

export function ReviewArt({ on, goal }: { on: boolean; goal: Goal }) {
  const c = useColors()
  const count = (kind: '+' | '-') => goal.diff.filter((line) => line[0] === kind).length
  const landed = 300 + goal.diff.length * 90
  const opened = useAfter(on, landed + 1300)
  return (
    <View style={styles.stack}>
      <View style={[styles.card, { backgroundColor: c.surface, borderColor: c.border }]}>
        <View style={[styles.file, { borderBottomColor: c.border }]}>
          <Text numberOfLines={1} maxFontSizeMultiplier={1} style={[styles.path, { color: c.foreground }]}>
            {goal.file}
          </Text>
          <Text maxFontSizeMultiplier={1} style={[styles.count, { color: c.success }]}>
            +{count('+')}
          </Text>
          {count('-') > 0 && (
            <Text maxFontSizeMultiplier={1} style={[styles.count, { color: c.danger }]}>
              −{count('-')}
            </Text>
          )}
        </View>
        <View style={styles.code}>
          {goal.diff.map(([kind, code], i) => (
            <Rise
              key={i}
              on={on}
              delay={300 + i * 90}
              from={6}
              style={[styles.codeLine, { backgroundColor: kind === '+' ? c.successSoft : kind === '-' ? c.dangerSoft : 'transparent' }]}
            >
              <Text
                maxFontSizeMultiplier={1}
                style={[styles.codeText, styles.sign, { color: kind === '+' ? c.success : kind === '-' ? c.danger : c.fgFaint }]}
              >
                {kind === '-' ? '−' : kind}
              </Text>
              <Text numberOfLines={1} maxFontSizeMultiplier={1} style={[styles.codeText, styles.fill, { color: c.text }]}>
                {code}
              </Text>
            </Rise>
          ))}
        </View>
      </View>
      <Rise on={on} delay={landed + 200}>
        <View style={[styles.pull, { backgroundColor: opened ? c.successSoft : c.foreground }]}>
          <Icon
            ios={opened ? 'checkmark' : 'arrow.triangle.pull'}
            md={opened ? 'check' : 'call_merge'}
            size={16}
            color={opened ? c.success : c.background}
          />
          <Text maxFontSizeMultiplier={1} style={[styles.pullText, { color: opened ? c.success : c.background }]}>
            {opened ? 'Pull request opened' : 'Open pull request'}
          </Text>
        </View>
      </Rise>
    </View>
  )
}

// ---- Over the setup steps: small marks for what's being connected

/** Lunal and GitHub, joined once it's connected. */
export function GithubLink({ done }: { done: boolean }) {
  const c = useColors()
  return (
    <View style={styles.link}>
      <Sticker width={62} />
      <View style={styles.joint}>
        {done ? (
          <View style={[styles.joined, { backgroundColor: c.successSoft }]}>
            <Icon ios="checkmark" md="check" size={12} color={c.success} />
          </View>
        ) : (
          [0, 1, 2].map((i) => <View key={i} style={[styles.jointDot, { backgroundColor: c.fgFaint }]} />)
        )}
      </View>
      <View style={[styles.markTile, styles.github, { backgroundColor: c.surface, borderColor: c.border }]}>
        <GitHubIcon size={32} color={c.foreground} />
      </View>
    </View>
  )
}

/** A few marks side by side, overlapping, the middle one on top. */
export function Marks({ ids }: { ids: string[] }) {
  return (
    <View style={styles.link}>
      {ids.slice(0, 3).map((id, i) => (
        <View
          key={id}
          style={{
            marginHorizontal: -5,
            zIndex: i === 1 ? 1 : 0,
            transform: [{ rotate: `${(i - 1) * 8}deg` }, { translateY: i === 1 ? -4 : 2 }],
          }}
        >
          <MarkTile id={id} size={58} />
        </View>
      ))}
    </View>
  )
}

export function EnvironmentMark() {
  const c = useColors()
  return (
    <View style={styles.link}>
      <View style={[styles.markTile, styles.github, { backgroundColor: c.surface, borderColor: c.border }]}>
        <Icon ios="square.3.layers.3d" md="layers" size={30} color={c.foreground} />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  box: { flex: 1, alignItems: 'center', justifyContent: 'center', overflow: 'hidden' },
  art: { width: WIDTH, height: HEIGHT, alignItems: 'center', justifyContent: 'center' },
  center: { width: WIDTH, height: HEIGHT, alignItems: 'center', justifyContent: 'center' },
  ring: { position: 'absolute', borderWidth: StyleSheet.hairlineWidth, opacity: 0.7 },
  orbiting: { position: 'absolute' },
  markTile: {
    borderWidth: StyleSheet.hairlineWidth,
    alignItems: 'center',
    justifyContent: 'center',
    boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
  },
  stack: { width: 316, gap: 14 },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, boxShadow: '0 1px 2px rgba(0,0,0,0.04)' },
  composer: { borderRadius: 18, padding: 14, paddingBottom: 12, gap: 14 },
  prompt: { fontSize: 16, lineHeight: 22, minHeight: 66 },
  composerRow: { flexDirection: 'row', alignItems: 'center' },
  chip: { height: 28, flexDirection: 'row', alignItems: 'center', gap: 6, borderRadius: 8, paddingHorizontal: 9 },
  chipText: { fontSize: 12.5, fontWeight: '500' },
  send: { width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  thread: { flexDirection: 'row', alignItems: 'center', gap: 12, padding: 14 },
  threadText: { flex: 1, gap: 2 },
  threadTitle: { fontSize: 15, fontWeight: '500' },
  small: { fontSize: 13, lineHeight: 18 },
  steps: { borderTopWidth: StyleSheet.hairlineWidth, padding: 14, gap: 8 },
  step: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  phone: {
    width: 312,
    height: 356,
    alignItems: 'center',
    borderTopLeftRadius: 48,
    borderTopRightRadius: 48,
    borderWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: 0,
    paddingTop: 12,
    overflow: 'hidden',
  },
  island: { width: 86, height: 24, borderRadius: 12 },
  date: { fontSize: 14, fontWeight: '500', marginTop: 24 },
  clock: { fontSize: 64, lineHeight: 72, fontWeight: '600', letterSpacing: -2, fontVariant: ['tabular-nums'] },
  notices: { alignSelf: 'stretch', paddingHorizontal: 12, paddingTop: 18, gap: 8 },
  notice: { width: '100%', flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12 },
  noticeTop: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  noticeTitle: { flex: 1, fontSize: 14, fontWeight: '600' },
  when: { fontSize: 12 },
  appIcon: { width: 38, height: 38, borderRadius: 9, borderWidth: StyleSheet.hairlineWidth },
  fade: { position: 'absolute', bottom: 0, left: 0 },
  file: {
    height: 42,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  path: { flex: 1, fontFamily: monoFont, fontSize: 12.5 },
  count: { fontSize: 12.5, fontWeight: '500', fontVariant: ['tabular-nums'] },
  code: { paddingVertical: 8 },
  codeLine: { height: 26, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 14 },
  codeText: { fontFamily: monoFont, fontSize: 12 },
  sign: { width: 16 },
  pull: { height: 44, borderRadius: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  pullText: { fontSize: 15, fontWeight: '500' },
  link: { height: 76, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  joint: { width: 64, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
  jointDot: { width: 4, height: 4, borderRadius: 2 },
  joined: { width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  github: { width: 60, height: 60, borderRadius: 16 },
})
