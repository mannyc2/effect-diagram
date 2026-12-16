/**
 * Order keys: a list kept in order by a key on each element rather than by its place, so a reorder writes one field
 * (`/cards/@c7/order`) and two people reordering at once never move each other's elements. A key between two others
 * always exists (`keyBetween`): keys are fractions in base 62, compared as plain strings.
 *
 * @since 1.0.0
 */
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import * as String from "effect/String"

/** The digits of a key, lowest first: their code points ascend, so keys compare as plain strings do. */
const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz"

/** A key: digits from `DIGITS`, not ending in the lowest, so there is always room below it. */
const KEY = /^[0-9A-Za-z]*[1-9A-Za-z]$/

/** An order key: base-62 digits, not ending in `0`, compared as plain strings. */
export const OrderKey = /*#__PURE__*/ Schema.String.check(
  /*#__PURE__*/ Schema.isPattern(KEY, {
    arbitraryConstraint: { patterns: [{ source: "^[0-9A-Za-z]{0,5}[1-9A-Za-z]$", flags: "" }] }
  })
).pipe(/*#__PURE__*/ Schema.brand("OrderKey")).annotate({ identifier: "OrderKey" })

export type OrderKey = typeof OrderKey.Type

/** Whether a value is an order key. */
export const isOrderKey: (u: unknown) => u is OrderKey = /*#__PURE__*/ Schema.is(OrderKey)

/** Order keys in their order: as plain strings compare. */
export const order: Order.Order<OrderKey> = Order.String

/** A digit's place in `DIGITS`, the lowest for none. */
const placeOf = (digit: string | undefined): number =>
  digit === undefined ? 0 : Option.getOrElse(String.indexOf(digit)(DIGITS), () => 0)

/**
 * A fraction strictly between `a` and `b`, both written in `DIGITS` without a trailing lowest digit: `a` may be empty
 * (the bottom), and `b` absent is the top. The common prefix is kept; then the midpoint of the first digits that
 * differ, or, when they are neighbours, `a`'s digit and a fraction above the rest of `a`.
 */
const between = (a: string, b: string | undefined): string => {
  if (b !== undefined) {
    let n = 0
    while ((a[n] ?? DIGITS[0]) === b[n]) n++
    if (n > 0) return String.slice(b, 0, n) + between(String.slice(a, n), String.slice(b, n))
  }
  const low = placeOf(a[0])
  const high = b === undefined ? DIGITS.length : placeOf(b[0])
  if (high - low > 1) return DIGITS[Math.round((low + high) / 2)] ?? ""
  if (b !== undefined && b.length > 1) return String.slice(b, 0, 1)
  return (DIGITS[low] ?? "") + between(String.slice(a, 1), undefined)
}

/**
 * A key that sorts after `before` and before `after`: none for either end is the list's start or end. Keys out of
 * order (`before` not below `after`) are a defect: the caller holds the list in order.
 */
export const keyBetween = (before: Option.Option<OrderKey>, after: Option.Option<OrderKey>): OrderKey => {
  const a = Option.getOrElse(before, () => "")
  const b = Option.getOrUndefined(after)
  if (b !== undefined && a >= b) throw new Error(`order keys out of order: ${a} is not below ${b}`)
  return OrderKey.make(between(a, b))
}
