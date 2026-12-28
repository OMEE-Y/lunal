// The small made-up project the feature scenes share: an expired coupon that
// still lowered the cart's total, and its fix. Each line starts with a mark,
// as in a diff: "+" added, "-" removed, " " unchanged.
import { colour } from '../preview/data'

const source: Record<string, string> = {
  'src/cart.ts': `
 import { isExpired, type Coupon } from './coupon'

 export interface Cart {
   subtotal: number
   coupon?: Coupon
 }

 export function total({ subtotal, coupon }: Cart) {
-  if (!coupon) return subtotal
+  if (!coupon || isExpired(coupon)) return subtotal
   return subtotal - coupon.amount
 }`,
  'src/coupon.ts': `
 export interface Coupon {
   code: string
   amount: number
   expires: string
 }
+
+// True once the expiry date is reached.
+export function isExpired(coupon: Coupon) {
+  return new Date(coupon.expires) < new Date()
+}`,
  'src/cart.test.ts': `
+import { expect, test } from 'vitest'
+import { total } from './cart'
+
+const coupon = { code: 'SAVE10', amount: 10 }
+
+test('ignores an expired coupon', () => {
+  const old = { ...coupon, expires: '2020-01-31' }
+  expect(total({ subtotal: 48, coupon: old })).toBe(48)
+})
+
+test('applies a live coupon', () => {
+  const live = { ...coupon, expires: '2099-01-31' }
+  expect(total({ subtotal: 48, coupon: live })).toBe(38)
+})`,
}

export interface Line {
  mark: string
  text: string
  html: string
}
export interface File {
  path: string
  name: string
  /** M changed, A new. */
  status: 'M' | 'A'
  added: number
  removed: number
  lines: Line[]
}

export const files: File[] = Object.entries(source).map(([path, text]) => {
  const lines = text
    .slice(1)
    .split('\n')
    .map((line) => ({ mark: line[0] ?? ' ', text: line.slice(1), html: colour(line.slice(1)) }))
  const count = (mark: string) => lines.filter((line) => line.mark === mark).length
  return {
    path,
    name: path.split('/').pop()!,
    status: lines.every((line) => line.mark === '+') ? 'A' : 'M',
    added: count('+'),
    removed: count('-'),
    lines,
  }
})

/** The file as it is now: no removed lines. */
export const current = (file: File) => file.lines.filter((line) => line.mark !== '-')
