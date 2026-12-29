import { useState } from 'react'
import type { IconType } from 'react-icons'
import { FaDiscord, FaFacebook, FaGithub, FaInstagram, FaLinkedin, FaXTwitter } from 'react-icons/fa6'
import { cx } from '@/components/ui/cx'
import { IconArrowUpRight, IconCheck } from '@/icons'

interface Place {
  name: string
  href: string
  Icon: IconType
  /** Its brand's color; without one, the text's. */
  className?: string
}

/** The two that matter most, as tiles. */
const MAIN: (Place & { line: string })[] = [
  {
    name: 'Star on GitHub',
    line: 'It helps more people find Lunal.',
    href: 'https://github.com/lunal-cloud/lunal',
    Icon: FaGithub,
  },
  {
    name: 'Join the Discord',
    line: 'Get help and share ideas.',
    href: 'https://discord.gg/3jJSy3HWX9',
    Icon: FaDiscord,
    className: 'text-[#5865f2]',
  },
]

const FOLLOW: Place[] = [
  { name: 'X (Twitter)', href: 'https://x.com/uselunal', Icon: FaXTwitter },
  { name: 'LinkedIn', href: 'https://www.linkedin.com/company/uselunal/', Icon: FaLinkedin, className: 'text-[#0a66c2]' },
  { name: 'Instagram', href: 'https://www.instagram.com/uselunal', Icon: FaInstagram, className: 'text-[#e4405f]' },
  {
    name: 'Facebook',
    href: 'https://www.facebook.com/profile.php?id=61597937787655',
    Icon: FaFacebook,
    className: 'text-[#1877f2]',
  },
]

/** Onboarding's last step: where Lunal is, each a link that opens beside the app. None of it is needed to finish. */
export default function Community() {
  const [opened, setOpened] = useState<string[]>([])
  const link = (place: Place) => ({
    href: place.href,
    target: '_blank',
    rel: 'noreferrer',
    onClick: () => setOpened((names) => [...names, place.name]),
  })

  return (
    <div className="flex flex-col gap-2">
      <div className="grid grid-cols-2 gap-2">
        {MAIN.map((place) => (
          <a
            key={place.name}
            {...link(place)}
            className="relative flex flex-col items-center rounded-xl bg-surface px-2 pt-4 pb-3.5 text-center shadow-card transition-colors hover:bg-surface-hover"
          >
            <span className="grid size-10 place-items-center rounded-xl bg-wash">
              <place.Icon className={cx('size-5', place.className)} aria-hidden />
            </span>
            <span className="mt-2 text-[13px] font-medium">{place.name}</span>
            <span className="mt-0.5 text-[12px] leading-4 text-fg-muted">{place.line}</span>
            {/* An arrow out, then a check once it's been opened. */}
            {opened.includes(place.name) ? (
              <span className="absolute top-2 right-2 grid size-4 place-items-center rounded-full bg-success-soft text-success">
                <IconCheck className="size-2.5" />
              </span>
            ) : (
              <IconArrowUpRight className="absolute top-2 right-2 size-4 text-fg-subtle" aria-hidden />
            )}
          </a>
        ))}
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {FOLLOW.map((place) => (
          <a
            key={place.name}
            {...link(place)}
            className="flex h-10 items-center justify-center gap-2 rounded-[9px] bg-surface px-2 text-[13px] font-medium shadow-card transition-colors hover:bg-surface-hover"
          >
            <place.Icon className={cx('size-4 shrink-0', place.className)} aria-hidden />
            {place.name}
          </a>
        ))}
      </div>
    </div>
  )
}
