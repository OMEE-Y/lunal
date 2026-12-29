import { router, useLocalSearchParams } from 'expo-router'
import * as WebBrowser from 'expo-web-browser'
import { type ReactNode, useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, View } from 'react-native'
import Animated, { FadeIn } from 'react-native-reanimated'
import { GitHubIcon, GoogleIcon, PlaceIcon } from '@/components/BrandIcons'
import Button from '@/components/Button'
import { Row, Section, Tile } from '@/components/Card'
import Icon from '@/components/Icon'
import Loader from '@/components/Loader'
import { LogoTile } from '@/components/Logo'
import { EnvironmentMark, GithubLink, Marks, Notice, Sticker } from '@/components/onboarding/Art'
import Intro from '@/components/onboarding/Intro'
import Frame, { SETUP_PAGES, type SetupPage, Titles } from '@/components/onboarding/Frame'
import { PlanBuy, PlanMore, PlanPerks, PlanPrice, usePlan } from '@/components/Plan'
import { Text } from '@/components/Text'
import { useBilling } from '@/hooks/useBilling'
import { useEnvironments } from '@/hooks/useEnvironments'
import { useGithubStatus } from '@/hooks/useGithub'
import { useGithubConnect } from '@/hooks/useGithubConnect'
import { type MeUser, useGetMe, useSaveOnboarding } from '@/hooks/useMe'
import { dismissOnboarding, useOnboardingSteps } from '@/hooks/useOnboarding'
import { type CredentialKind, useAgentCatalog, useCredentials, useProviderCatalog } from '@/hooks/useProviders'
import { usePurchases } from '@/hooks/usePurchases'
import { apiErrorMessage } from '@/lib/api'
import { haptics, notify } from '@/lib/feedback'
import { GOALS, goalById, savedGoals } from '@/lib/goals'
import { canAskForPush, registerForPush } from '@/lib/push'
import { useColors } from '@/lib/theme'

const REPO = 'lunal-cloud/lunal'

const COPY: Record<Exclude<SetupPage, 'plan'>, { title: string; line: string }> = {
  heard: { title: 'Where did you hear about Lunal?', line: 'It helps us know what’s working.' },
  github: { title: 'Connect GitHub', line: 'Agents clone your repos and open pull requests. You choose which repos.' },
  agent: { title: 'Add a coding agent', line: 'Your own subscription or API key: Claude Code, Codex and more.' },
  sandbox: { title: 'Choose a sandbox provider', line: 'The machines your agents run in. They bill to your own account.' },
  environment: { title: 'Add an environment', line: 'The repos a task starts from, with their setup script and variables.' },
  notify: { title: 'Know when it’s done', line: 'Lunal tells you when an agent finishes, and in which thread.' },
  star: { title: 'Give Lunal a star', line: 'If it looks useful, a star on GitHub helps more people find it.' },
}

/** What a task can't start without. Each can wait, and New task opens the first that's still missing. */
const NEEDED: SetupPage[] = ['github', 'agent', 'sandbox', 'environment']

/** After signing in: a new account's first steps, then the plan. It opens on the first step that isn't done. */
export default function Onboarding() {
  const { data: me } = useGetMe()
  // From Settings' Testing: all of it, the intro too, as a new account sees it.
  const trial = useLocalSearchParams<{ trial?: string }>().trial === '1'
  const [intro, setIntro] = useState(trial)
  if (intro) return <Intro onDone={() => setIntro(false)} onClose={() => router.back()} />
  return me ? <Steps me={me} trial={trial} /> : <Loader />
}

/** `trial`: every page from the first, and none of it is saved as this account's onboarding. */
function Steps({ me, trial }: { me: MeUser; trial: boolean }) {
  const steps = useOnboardingSteps(me)
  const save = useSaveOnboarding()
  const { canBuy } = usePurchases()
  const [step, setStep] = useState<SetupPage | null>(trial ? 'heard' : null)
  // Been through it before, and only here for what's missing since.
  const [again] = useState(!trial && !!me.onboardedAt)
  const [canAsk, setCanAsk] = useState(false)
  const [asking, setAsking] = useState(false)
  useEffect(() => {
    void canAskForPush().then(setCanAsk)
  }, [])

  const current = step ?? (steps.loading ? null : steps.next)
  const pages = SETUP_PAGES.filter((id) => {
    if (trial || id === current) return true
    if (again) return NEEDED.includes(id)
    return id === 'notify' ? canAsk : id === 'plan' ? canBuy : true
  })
  const index = current ? pages.indexOf(current) : 0
  const saved = me.heardFrom ?? ''
  const [heard, setHeard] = useState(!saved || PLACES.some((place) => place.name === saved) ? saved : 'Other')

  const close = () => {
    if (!trial) dismissOnboarding(me.id)
    router.back()
  }
  const go = () => {
    const next = pages[index + 1]
    if (next) setStep(next)
    else router.back()
  }
  const next = async () => {
    try {
      if (!trial && current === 'heard' && heard !== me.heardFrom) await save.mutateAsync({ heardFrom: heard })
      if (current === 'notify') {
        setAsking(true)
        await registerForPush(true)
        setAsking(false)
      }
      if (!trial && current === 'star') {
        // The server only calls it finished with these connected; what was left for later stays for later.
        if (steps.done.github && steps.done.agent && steps.done.sandbox) await save.mutateAsync({ complete: true })
        else dismissOnboarding(me.id)
        haptics.success()
      }
      go()
    } catch (error) {
      haptics.error()
      notify("Couldn't save that", apiErrorMessage(error))
    }
  }

  const back = index > 0 ? () => setStep(pages[index - 1]!) : undefined
  if (!current) {
    return (
      <Frame page="heard" onClose={close} actions={null}>
        <Loader />
      </Frame>
    )
  }
  if (current === 'plan') return <PlanStep trial={trial} onBack={back} onDone={() => router.back()} />

  const needed = NEEDED.includes(current)
  const ready = current === 'heard' ? !!heard : current === 'notify' || current === 'star' || steps.done[current]
  return (
    <Frame
      page={current}
      onBack={back}
      onClose={close}
      actions={
        <>
          <Button
            label={
              current === 'notify' ? 'Turn on notifications' : index < pages.length - 1 ? 'Continue' : again ? 'Done' : 'Start using Lunal'
            }
            disabled={!ready}
            loading={save.isPending || asking}
            onPress={() => void next()}
          />
          {needed && !ready && <Button label="Do this later" variant="ghost" onPress={go} />}
          {current === 'notify' && <Button label="Not now" variant="ghost" disabled={asking} onPress={go} />}
        </>
      }
    >
      <Animated.View key={current} entering={FadeIn.duration(200)} style={styles.fill}>
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.head}>
            {current === 'github' && <GithubLink done={steps.done.github} />}
            {current === 'agent' && <Marks ids={['codex', 'claude-code', 'opencode']} />}
            {current === 'sandbox' && <Marks ids={['vercel', 'modal', 'sprites']} />}
            {current === 'environment' && <EnvironmentMark />}
            <Titles {...COPY[current]} />
          </View>
          {current === 'heard' && <Heard value={heard} onChange={setHeard} />}
          {current === 'github' && <Github />}
          {current === 'agent' && <Connect kind="AGENT" />}
          {current === 'sandbox' && <Connect kind="SANDBOX" />}
          {current === 'environment' && <Environments />}
          {current === 'notify' && <Notices />}
          {current === 'star' && <Star />}
        </ScrollView>
      </Animated.View>
    </Frame>
  )
}

/** Last: the plan, led by what they said they want done. */
function PlanStep({ trial, onBack, onDone }: { trial: boolean; onBack?: () => void; onDone: () => void }) {
  // Trying it out with the plan already: it stays open to be looked at.
  const [had] = useState(useBilling().data?.licensed)
  const plan = usePlan(() => (trial && had ? undefined : onDone()))
  return (
    <Frame
      page="plan"
      onBack={onBack}
      actions={
        <>
          <PlanBuy {...plan} />
          <Button label="Not now" variant="ghost" disabled={!!plan.busy} onPress={onDone} />
        </>
      }
    >
      <Animated.View entering={FadeIn.duration(200)} style={styles.fill}>
        <ScrollView contentContainerStyle={styles.body}>
          <View style={styles.head}>
            <Sticker width={76} />
            <Titles title={goalById(savedGoals()[0])?.plan ?? 'Run your agents from anywhere'} />
          </View>
          <PlanPrice price={plan.price ?? (trial ? '$49.99' : undefined)} centered />
          <View style={styles.perks}>
            <PlanPerks />
          </View>
          <View style={styles.others}>
            <PlanMore {...plan} compact />
          </View>
        </ScrollView>
      </Animated.View>
    </Frame>
  )
}

/** What a notification looks like, with the task they'd hand off. */
function Notices() {
  const goal = goalById(savedGoals()[0]) ?? GOALS[0]
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.places}>
      <Notice title="Claude Code finished" line={goal.thread} when="now" />
      <Notice title="Codex finished" line={(GOALS.find((item) => item.id !== goal.id) ?? goal).thread} when="4m ago" />
    </View>
  )
}

const PLACES: { name: string; icon: (color: string) => ReactNode }[] = [
  { name: 'X (Twitter)', icon: (color) => <PlaceIcon place="x" color={color} /> },
  { name: 'YouTube', icon: (color) => <PlaceIcon place="youtube" color={color} /> },
  { name: 'Reddit', icon: (color) => <PlaceIcon place="reddit" color={color} /> },
  { name: 'Hacker News', icon: (color) => <PlaceIcon place="hackernews" color={color} /> },
  { name: 'Google search', icon: () => <GoogleIcon /> },
  { name: 'An AI assistant', icon: (color) => <Icon ios="sparkles" md="auto_awesome" size={18} color={color} /> },
  { name: 'A friend or colleague', icon: (color) => <Icon ios="person.2" md="group" size={18} color={color} /> },
  { name: 'Other', icon: (color) => <Icon ios="ellipsis" md="more_horiz" size={18} color={color} /> },
]

function Heard({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const c = useColors()
  return (
    <View accessibilityRole="radiogroup" style={styles.places}>
      {PLACES.map(({ name, icon }) => {
        const on = name === value
        return (
          <Pressable
            key={name}
            accessibilityRole="radio"
            accessibilityLabel={name}
            accessibilityState={{ checked: on }}
            onPress={() => {
              if (!on) haptics.select()
              onChange(name)
            }}
            style={({ pressed }) => [
              styles.place,
              { borderColor: on ? c.borderFocus : c.border, backgroundColor: on || pressed ? c.wash : c.surface },
            ]}
          >
            {icon(name.startsWith('X') ? c.foreground : c.fgMuted)}
            <Text style={[styles.placeName, { color: c.foreground }]}>{name}</Text>
            {on && <Icon ios="checkmark" md="check" size={15} color={c.foreground} />}
          </Pressable>
        )
      })}
    </View>
  )
}

function Github() {
  const c = useColors()
  const status = useGithubStatus()
  const github = useGithubConnect()
  const data = status.data
  if (!data) {
    if (!status.errorUpdateCount) return <Text style={[styles.line, { color: c.fgMuted }]}>Checking…</Text>
    return (
      <Section>
        <Row
          first
          title="Couldn't check GitHub"
          line={apiErrorMessage(status.error, 'Trying again…')}
          tile={
            <Tile>
              <GitHubIcon color={c.foreground} />
            </Tile>
          }
          right={<Button small variant="secondary" label="Try again" loading={status.isFetching} onPress={() => void status.refetch()} />}
        />
      </Section>
    )
  }
  if (!data.configured) {
    return (
      <Text style={[styles.notice, { color: c.warning, backgroundColor: c.warningSoft }]}>
        GitHub isn't set up on this server. You can carry on: agents just can't clone repos or open pull requests yet.
      </Text>
    )
  }
  const signedIn = data.connected && !data.needsReconnect
  const installations = data.connected ? data.installations : []
  const done = signedIn && installations.length > 0
  return (
    <Section>
      <Row
        first
        title={done && data.connected ? `Connected as @${data.account.login}` : signedIn ? 'Choose repos' : 'Your GitHub account'}
        line={
          done
            ? `Repos from ${installations.map((i) => i.account).join(', ')}`
            : signedIn
              ? 'Now pick the repos agents can use.'
              : 'So agents can work on your repos as you.'
        }
        tile={<Tile>{done ? <Icon ios="checkmark" md="check" size={16} color={c.success} /> : <GitHubIcon color={c.foreground} />}</Tile>}
        right={
          done ? (
            <Button
              small
              variant="secondary"
              label="Change"
              loading={github.busy}
              onPress={() => void (installations.length === 1 ? github.manage(installations[0]!.settingsUrl) : github.install())}
            />
          ) : (
            <Button small label={signedIn ? 'Choose' : 'Connect'} loading={github.busy} onPress={() => void github.connect()} />
          )
        }
      />
    </Section>
  )
}

/** The ones most people pick come first. */
const FEATURED: Record<CredentialKind, string[]> = { AGENT: ['claude-code', 'codex', 'opencode'], SANDBOX: ['modal', 'vercel', 'sprites'] }

function Connect({ kind }: { kind: CredentialKind }) {
  const c = useColors()
  const agents = useAgentCatalog()
  const providers = useProviderCatalog()
  const credentials = useCredentials()
  const catalog = (kind === 'AGENT' ? agents.data : providers.data) ?? []
  const connected = new Set(credentials.data?.flatMap((key) => (key.kind === kind && key.status === 'VALID' ? [key.provider] : [])))
  const [all, setAll] = useState(false)
  const rank = (id: string) => (connected.has(id) ? -1 : FEATURED[kind].includes(id) ? FEATURED[kind].indexOf(id) : 99)
  const sorted = [...catalog].sort((a, b) => rank(a.id) - rank(b.id))
  const first = sorted.filter((item) => rank(item.id) < 99)
  const shown = all || !first.length ? sorted : first
  return (
    <Section>
      {shown.map((item, i) => (
        <Row
          key={item.id}
          first={i === 0}
          title={item.name}
          line={item.description}
          tile={<LogoTile id={item.id} name={item.name} />}
          right={connected.has(item.id) ? <Icon ios="checkmark.circle.fill" md="check_circle" size={18} color={c.success} /> : undefined}
          chevron={!connected.has(item.id)}
          onPress={() => router.push({ pathname: '/connect', params: { kind, provider: item.id } })}
        />
      ))}
      {shown.length < sorted.length && (
        <Row
          title={`Show all ${sorted.length}`}
          tile={
            <View style={styles.more}>
              <Icon ios="ellipsis" md="more_horiz" size={17} color={c.fgMuted} />
            </View>
          }
          chevron={false}
          onPress={() => setAll(true)}
        />
      )}
    </Section>
  )
}

function Environments() {
  const c = useColors()
  const list = useEnvironments().data ?? []
  return (
    <Section>
      {list.map((environment, i) => (
        <Row
          key={environment.id}
          first={i === 0}
          title={environment.name}
          line={environment.repos.map((repo) => repo.fullName).join(', ')}
          tile={
            <Tile>
              <Icon ios="square.3.layers.3d" md="layers" size={17} color={c.fgMuted} />
            </Tile>
          }
          right={<Icon ios="checkmark.circle.fill" md="check_circle" size={18} color={c.success} />}
        />
      ))}
      <Row
        first={!list.length}
        title={list.length ? 'Add another environment' : 'New environment'}
        tile={
          <Tile>
            <Icon ios="plus" md="add" size={17} color={c.fgMuted} />
          </Tile>
        }
        onPress={() => router.push({ pathname: '/environment/[id]', params: { id: 'new' } })}
      />
    </Section>
  )
}

function Star() {
  const c = useColors()
  const [starred, setStarred] = useState(false)
  return (
    <View style={styles.star}>
      <Sticker width={104} />
      <Text style={[styles.repo, { color: c.foreground }]}>{REPO}</Text>
      <Text style={[styles.line, { color: c.fgMuted }]}>Run your coding agents in the cloud.</Text>
      <View style={styles.starButton}>
        <Button
          variant="secondary"
          label={starred ? 'Thanks for the star!' : 'Star on GitHub'}
          icon={<GitHubIcon size={17} color={c.foreground} />}
          onPress={() => {
            setStarred(true)
            void WebBrowser.openBrowserAsync(`https://github.com/${REPO}`)
          }}
        />
      </View>
    </View>
  )
}

const styles = StyleSheet.create({
  fill: { flex: 1 },
  body: { width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 24, paddingTop: 16, paddingBottom: 20, gap: 24 },
  head: { alignItems: 'center', gap: 14 },
  // As wide as the logos' tiles above it.
  more: { width: 36, alignItems: 'center' },
  others: { gap: 8 },
  perks: { alignSelf: 'center' },
  line: { fontSize: 15, lineHeight: 21 },
  places: { gap: 8 },
  place: {
    height: 48,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    paddingHorizontal: 14,
  },
  placeName: { flex: 1, fontSize: 15 },
  notice: { fontSize: 14, lineHeight: 20, borderRadius: 10, overflow: 'hidden', padding: 12 },
  star: { alignItems: 'center', gap: 4, paddingTop: 24 },
  repo: { fontSize: 16, fontWeight: '500', marginTop: 12 },
  starButton: { marginTop: 18, minWidth: 220 },
})
