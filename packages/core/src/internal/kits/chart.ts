/**
 * The rest of the chart kit: the widest piece of a label, numbers as people write them, lint warnings, boxes spread
 * along an axis, and siblings on one scale. Plain: no Effect, no Schema.
 */
import * as Problem from "@effect-diagram/doc/Problem"
import * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import { memoize } from "effect/Function"
import * as Number from "effect/Number"
import * as String from "effect/String"
import { cssColor } from "./chartPaints.ts"

/** The widest piece of a label: what a column must hold so no word breaks. */
export const widest = (measure: Text.Measure, font: Text.Font, text: string): number => {
  const widthOf = (said: string): number => measure({ text: said, font }).width
  // No line of a label ends at a full stop, so a name's pieces between them are told apart here.
  const lines = Array.flatMap(
    String.split(text, /(?<=\.)(?=\S)/),
    (part) => Text.wrap({ text: part, font, maxWidth: 0, keep: "pieces" }, widthOf)
  )
  return Number.ReducerMax.combineAll(Array.map(lines, widthOf))
}

/** The decimals a number may be written with, 0 to 20: each count's format is made once and kept. */
const DECIMALS = /*#__PURE__*/ Array.makeBy(21, (digits) => ({ maximumFractionDigits: digits }))
const formatOf = /*#__PURE__*/ memoize((o: Intl.NumberFormatOptions) => new Intl.NumberFormat("en-US", o))

/** Numbers as people write them: thousands grouped, at most `digits` decimals (0 to 20; 2 unless given). */
export const formatNumber = (v: number, digits = 2): string =>
  globalThis.Number.isFinite(v) ? formatOf(DECIMALS[digits] ?? {}).format(v) : globalThis.String(v)

/** A share as a percentage: one decimal under 10%, none above; a share that rounds to 0.0% is `<0.1%`, never 0%. */
export const percent = (share: number): string =>
  share > 0 && share < 0.0005 ? "<0.1%" : `${formatNumber(share * 100, share < 0.1 ? 1 : 0)}%`

/** A lint's warning at `at`, with the fix that puts `value` there when there is one. */
export const warn = (
  code: Problem.Problem["code"],
  at: string,
  message: string,
  value?: Problem.Problem["expected"]
) => [
  Problem.make(code, at, message, value === undefined ? {} : { fix: [{ op: "replace" as const, path: at, value }] })
]

/** Each of a model's colours that is no CSS colour, said: where it is, and what is written there. */
export const colours = (
  code: Problem.Problem["code"],
  written: ReadonlyArray<readonly [at: string, css: string | undefined]>
) =>
  Array.flatMap(written, ([at, css]) =>
    css === undefined || cssColor(css) !== undefined
      ? []
      : warn(code, at, `${css} is not a CSS colour; the look's colour is drawn`))

/** A list cut or padded to `n`. */
export const fitted = <A>(list: ReadonlyArray<A>, n: number, fill: A): Array<A> => [
  ...list.slice(0, n),
  ...globalThis.Array<A>(Math.max(0, n - list.length)).fill(fill)
]

/**
 * Places boxes along one axis, in order and `gap` apart, as near their wished starts as that allows (least squares,
 * by pooling adjacent violators): a crowd spreads both ways round where it wants to be.
 */
export const spread = (wish: ReadonlyArray<number>, size: ReadonlyArray<number>, gap: number): Array<number> => {
  const offset: Array<number> = []
  let sum = 0
  for (const s of size) {
    offset[offset.length] = sum
    sum = sum + s + gap
  }
  const blocks: Array<{ total: number; n: number }> = []
  Array.forEach(wish, (w, i) => {
    blocks.push({ total: w - (offset[i] ?? 0), n: 1 })
    for (let b = blocks.length; b > 1; b = blocks.length) {
      const x = blocks[b - 2] ?? { total: 0, n: 1 }
      const y = blocks[b - 1] ?? { total: 0, n: 1 }
      if (x.total / x.n <= y.total / y.n) break
      blocks.splice(b - 2, 2, { total: x.total + y.total, n: x.n + y.n })
    }
  })
  return Array.map(
    Array.flatMap(blocks, (b) => globalThis.Array.from({ length: b.n }, () => b.total / b.n)),
    (v, i) => v + (offset[i] ?? 0)
  )
}

/** The least and the most a scale shows. */
export type Domain = readonly [number, number]

/**
 * How sibling charts share their scales, as Vega-Lite's `resolve`: per axis, one domain over every sibling
 * (`"shared"`, the default here, since asking is asking to line them up) or each its own (`"independent"`).
 */
export interface Resolve {
  readonly scale?: {
    readonly x?: "shared" | "independent" | undefined
    readonly y?: "shared" | "independent" | undefined
  } | undefined
}

/** A chart's domains: the axes it has a domain on. */
export interface Domains {
  readonly x?: Domain | undefined
  readonly y?: Domain | undefined
}

const union = (ds: ReadonlyArray<Domain | undefined>): Domain | undefined => {
  const all = Array.flatMap(ds, (d) => (d === undefined ? [] : [d]))
  return all.length === 0
    ? undefined
    : [
      Number.ReducerMin.combineAll(Array.map(all, (d) => d[0])),
      Number.ReducerMax.combineAll(Array.map(all, (d) => d[1]))
    ]
}

/**
 * Siblings' domains as `resolve` asks: on a shared axis every sibling with a domain there gets the union of them
 * all; on an independent one each keeps its own. A sibling with no domain on an axis gets none there either.
 */
export const resolveDomains = (
  siblings: ReadonlyArray<Domains>,
  resolve?: Resolve
): ReadonlyArray<Domains> => {
  const shared = (axis: "x" | "y") => (resolve?.scale?.[axis] ?? "shared") === "shared"
  const x = union(Array.map(siblings, (s) => s.x))
  const y = union(Array.map(siblings, (s) => s.y))
  return Array.map(siblings, (s) => ({
    x: s.x === undefined ? undefined : shared("x") ? x : s.x,
    y: s.y === undefined ? undefined : shared("y") ? y : s.y
  }))
}
