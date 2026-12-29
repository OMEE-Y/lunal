import { FaGithub } from 'react-icons/fa'
import { Notice } from '@/components/ui/Card'
import Button from '@/components/ui/Button'
import { buttonClass } from '@/components/ui/classes'
import PhoneText from '@/components/ui/PhoneText'
import { cx } from '@/components/ui/cx'
import LunalLogo from '@/components/shared/LunalLogo'
import { IconCheck, IconError, IconFolder, IconLock } from '@/icons'
import type { GithubStatus } from '@/hooks/useGithub'
import { setGithubReturnTo } from '@/lib/githubReturn'

/** A fixed width, so the button doesn't jump as its label changes. */
const ACTION = 'w-28 justify-center'

/**
 * Onboarding's GitHub step: a row with one button, which signs you in, then
 * (if no account has the app yet) asks for the repos. GitHub sends you back to
 * `returnTo`. Until it's connected, a second row starts without it.
 */
export default function GithubConnect({
  status,
  returnTo,
  without,
}: {
  status: GithubStatus | undefined
  returnTo: string
  /** Starting without GitHub, in an empty project: whether that's what was chosen, and choosing it. */
  without: { chosen: boolean; pending: boolean; onChoose: () => void }
}) {
  if (!status) return <p className="text-[13px] text-fg-muted">Couldn't load GitHub. Refresh to try again.</p>

  if (!status.configured) {
    return (
      <Notice tone="warning" icon={<IconError />}>
        GitHub isn't set up on this server. You can carry on: agents just can't clone repos or open pull requests yet.
      </Notice>
    )
  }

  const back = () => setGithubReturnTo(returnTo)
  const signedIn = status.connected && !status.needsReconnect
  const installations = status.connected ? status.installations : []
  const installed = signedIn && installations.length > 0
  // One account: straight to its repo settings on GitHub. More: GitHub's account picker.
  const changeUrl = installations.length === 1 ? installations[0]!.settingsUrl : status.installUrl

  return (
    <div className="flex flex-col gap-3">
      <Bridge connected={installed} />
      <div className="divide-y divide-border rounded-xl bg-surface shadow-card">
        {/* One row, one button: sign in, then (if no account has the app yet) pick repos. */}
        <Task
          icon={<FaGithub />}
          done={installed}
          title={
            installed && status.connected
              ? `Connected as @${status.account.login}`
              : status.connected && status.needsReconnect
                ? 'Reconnect GitHub'
                : 'Connect GitHub'
          }
          description={
            installed ? (
              `Repos from ${installations.map((installation) => installation.account).join(', ')}`
            ) : signedIn ? (
              'Now pick the repos agents can use.'
            ) : status.connected ? (
              'Your GitHub access expired.'
            ) : (
              <PhoneText phone="To work on your repos.">So agents can work on your repos as you.</PhoneText>
            )
          }
          action={
            installed ? (
              <a href={changeUrl} onClick={back} className={buttonClass({ size: 'sm', className: ACTION })}>
                Change repos
              </a>
            ) : signedIn ? (
              <a href={status.installUrl} onClick={back} className={buttonClass({ variant: 'primary', size: 'sm', className: ACTION })}>
                Choose repos
              </a>
            ) : (
              <a href={status.connectUrl} onClick={back} className={buttonClass({ variant: 'primary', size: 'sm', className: ACTION })}>
                <FaGithub /> {status.connected ? 'Reconnect' : 'Connect'}
              </a>
            )
          }
        />
        {!installed && (
          <Task
            icon={<IconFolder />}
            done={without.chosen}
            title={without.chosen ? 'Starting without GitHub' : 'Start without GitHub'}
            description={<PhoneText phone="In an empty project.">Your agent builds in an empty project.</PhoneText>}
            action={
              without.chosen ? null : (
                <Button size="sm" className={ACTION} loading={without.pending} onClick={without.onChoose}>
                  Start empty
                </Button>
              )
            }
          />
        )}
      </div>

      {installed && (
        <p className="flex items-center gap-2 px-1 text-[12.5px] text-fg-subtle">
          <IconLock className="size-3.5 shrink-0" />
          Change or remove access any time in your GitHub settings.
        </p>
      )}
    </div>
  )
}

/**
 * Lunal and GitHub side by side, joined by a hairline: dashes running toward
 * GitHub while they aren't connected; once they are, a green line fading out
 * at both ends, with a small soft-green check in the middle.
 */
function Bridge({ connected }: { connected: boolean }) {
  const tile = 'grid size-14 shrink-0 place-items-center rounded-2xl bg-surface shadow-card'
  return (
    <div className="flex items-center justify-center py-1" aria-hidden>
      <span className={tile}>
        <LunalLogo size={36} />
      </span>
      <span className="relative mx-3 flex h-6 w-28 items-center">
        {connected ? (
          <span className="h-px w-full bg-linear-to-r from-transparent via-success/70 to-transparent" />
        ) : (
          <span className="h-px w-full animate-bridge-flow bg-[repeating-linear-gradient(90deg,var(--border-strong)_0_6px,transparent_6px_12px)] bg-[length:12px_1px] motion-reduce:animate-none" />
        )}
        {/* On a solid disc of the card's color, so the line stops at its edge. */}
        <span className="absolute left-1/2 -translate-x-1/2 rounded-full bg-surface p-1">
          <span
            className={cx(
              'grid size-5 place-items-center rounded-full transition-[background-color,color,box-shadow] duration-500',
              connected
                ? 'bg-success-soft text-success shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--success)_35%,transparent)]'
                : 'text-fg-subtle shadow-[inset_0_0_0_var(--hairline)_var(--border-strong)]',
            )}
          >
            {connected ? <IconCheck className="size-3" /> : <span className="size-1 rounded-full bg-current" />}
          </span>
        </span>
      </span>
      <span className={tile}>
        <FaGithub className="size-8" />
      </span>
    </div>
  )
}

/** A thing to do: its mark (a check once done), what it is, and its button or result. */
function Task({
  icon,
  done,
  title,
  description,
  action,
}: {
  icon: React.ReactNode
  done: boolean
  title: string
  description: React.ReactNode
  action: React.ReactNode
}) {
  return (
    <div className="flex items-center gap-3 px-4 py-2.5">
      <span
        className={cx(
          'grid size-8 shrink-0 place-items-center rounded-lg transition-colors duration-300 [&>svg]:size-4',
          done ? 'bg-foreground text-background' : 'bg-wash text-foreground',
        )}
      >
        {done ? <IconCheck /> : icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[13.5px] leading-5 font-medium">{title}</span>
        <span className="block text-[12.5px] leading-[18px] text-fg-muted sm:truncate">{description}</span>
      </span>
      <span className="shrink-0">{action}</span>
    </div>
  )
}
