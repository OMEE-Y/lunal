import type { ComponentProps } from 'react'
import type Icon from '@/components/Icon'
import { storage } from '@/lib/storage'

type DiffLine = [kind: '+' | '-' | ' ', code: string]

/** What someone wants done, asked once in the intro. The first one picked decides what the intro's pictures show and what the plan leads with. */
export interface Goal {
  id: string
  label: string
  ios: ComponentProps<typeof Icon>['ios']
  md: ComponentProps<typeof Icon>['md']
  /** The task the intro hands off, and the thread it becomes. */
  prompt: string
  thread: string
  file: string
  diff: DiffLine[]
  /** Over the plan. */
  plan: string
}

export const GOALS: [Goal, ...Goal[]] = [
  {
    id: 'features',
    label: 'Build features',
    ios: 'hammer',
    md: 'build',
    prompt: 'Add dark mode, with a switch in Settings.',
    thread: 'Add dark mode',
    file: 'src/Settings.tsx',
    diff: [
      [' ', '<Section title="Look">'],
      ['-', '  <Row title="Theme" />'],
      ['+', '  <Row title="Dark mode">'],
      ['+', '    <Switch on={dark} />'],
      ['+', '  </Row>'],
      [' ', '</Section>'],
    ],
    plan: 'Ship features from anywhere',
  },
  {
    id: 'bugs',
    label: 'Fix bugs',
    ios: 'ladybug',
    md: 'bug_report',
    prompt: 'Signing in on Safari loops forever. Find out why and fix it.',
    thread: 'Fix the Safari sign-in loop',
    file: 'src/session.ts',
    diff: [
      [' ', 'setCookie("session", id, {'],
      ['-', '  sameSite: "none",'],
      ['+', '  sameSite: "lax",'],
      ['+', '  secure: true,'],
      [' ', '  path: "/",'],
      [' ', '})'],
    ],
    plan: 'Fix bugs from anywhere',
  },
  {
    id: 'tests',
    label: 'Write tests',
    ios: 'checklist',
    md: 'checklist',
    prompt: 'Write tests for the checkout, and run them.',
    thread: 'Test the checkout',
    file: 'test/checkout.test.ts',
    diff: [
      [' ', 'describe("checkout", () => {'],
      ['+', '  it("takes the coupon off", () => {'],
      ['+', '    const cart = add(item, "SAVE10")'],
      ['+', '    expect(cart.total).toBe(90)'],
      ['+', '  })'],
      [' ', '})'],
    ],
    plan: 'Get every test written',
  },
  {
    id: 'cleanup',
    label: 'Clean up code',
    ios: 'wand.and.stars',
    md: 'auto_fix_high',
    prompt: 'The date helpers are copied in three places. Make them one.',
    thread: 'One set of date helpers',
    file: 'src/orders.ts',
    diff: [
      ['+', 'import { formatDay } from "./dates"'],
      ['-', 'const formatDay = (d: Date) =>'],
      ['-', '  d.toISOString().slice(0, 10)'],
      [' ', ''],
      [' ', 'export const label = (o: Order) =>'],
      [' ', '  formatDay(o.createdAt)'],
    ],
    plan: 'Keep your code clean',
  },
  {
    id: 'new',
    label: 'Start something new',
    ios: 'sparkles',
    md: 'auto_awesome',
    prompt: 'Build a landing page with a waitlist form.',
    thread: 'Landing page with a waitlist',
    file: 'src/index.html',
    diff: [
      ['+', '<h1>Coming soon</h1>'],
      ['+', '<form action="/waitlist">'],
      ['+', '  <input type="email" />'],
      ['+', '  <button>Join</button>'],
      ['+', '</form>'],
    ],
    plan: 'Start your next project today',
  },
  {
    id: 'docs',
    label: 'Update docs',
    ios: 'book',
    md: 'menu_book',
    prompt: 'Update the README to match how setup works now.',
    thread: 'Bring the README up to date',
    file: 'README.md',
    diff: [
      [' ', '## Setup'],
      ['-', 'Copy the config by hand.'],
      ['+', '1. pnpm install'],
      ['+', '2. pnpm setup'],
      ['+', '3. pnpm dev'],
    ],
    plan: 'Keep your docs up to date',
  },
]

// Kept on the phone: they're picked before there's an account.
const PICKED = 'lunal.goals'
export const savedGoals = () => (storage.get(PICKED) ?? '').split(',').filter((id) => GOALS.some((goal) => goal.id === id))
export const saveGoals = (ids: string[]) => storage.set(PICKED, ids.join(',') || null)
export const goalById = (id: string | undefined) => GOALS.find((goal) => goal.id === id)

const WELCOMED = 'lunal.welcomed'
/** The intro was seen on this phone: signing out goes straight to sign-in. */
export const isWelcomed = () => storage.get(WELCOMED) === '1'
export const setWelcomed = () => storage.set(WELCOMED, '1')
