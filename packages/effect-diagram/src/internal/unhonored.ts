/**
 * Layout and look rules of types that place or paint their parts themselves: `Nudge` where moving keeps meaning, every
 * other rule `unhonored`, plus look rules on partless (`info`) or custom-painted (`venn`) types.
 */
import type * as Diagram from "../Diagram.ts"
import type * as Layout from "../Layout.ts"
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import { picks } from "./keys.ts"
import * as Looks from "./look.ts"
import type { Keyed } from "./order.ts"
import { move } from "./scene.ts"

/** What a look rule sets that no mark takes: words are measured before, and no part takes a shape. */
export const UNDRAWN = ["size", "weight", "font", "shape", "head", "tail", "icon"] as const

const drop = (at: string, message: string): Problem.Problem => ({
  code: "unhonored",
  severity: "warning",
  at,
  message,
  ...(at === "" ? {} : { fix: [{ op: "remove" as const, path: at }] })
})

/** Every rule `unhonored`, for a type whose placement is its meaning (`why`): none is dropped silently. */
export const honorsNone = (
  type: string,
  rules: ReadonlyArray<Layout.Rule> = [],
  why?: string
): Array<Problem.Problem> =>
  rules.map((r, i) => ({
    code: "unhonored",
    severity: "warning",
    at: `/layout/rules/${i}`,
    message: `a ${type} places its parts itself and honours no ${r._tag} rule${why === undefined ? "" : `: ${why}`}`
  }))

/** Every look rule for a type with no parts `unhonored`, with a fix when in the model's own look (`own`). */
export const looksNone = (
  type: string,
  look: Look.Look,
  own: ReadonlyArray<Look.Rule> = []
): Array<Problem.Problem> => {
  const typed = look.types?.[type]?.rules ?? []
  return [...look.rules, ...typed].flatMap((r) => {
    const mine = own.includes(r) || typed.includes(r)
    if (r.when.state !== undefined || (r.when.type ?? (mine ? type : undefined)) !== type) return []
    const at = own.includes(r) ? `/look/rules/${own.indexOf(r)}` : ""
    return [drop(at, `a ${type} diagram has no parts, so a look rule for it sets nothing`)]
  })
}

/** For a custom-painted type (venn), every undrawn look rule field `unhonored`, with a fix when in `own`. */
export const looksUndrawn = (
  type: string,
  look: Look.Look,
  keyed: ReadonlyArray<readonly [collection: string, key: string, element: unknown, ...rest: Array<unknown>]>,
  own: ReadonlyArray<Look.Rule> = []
): Array<Problem.Problem> =>
  Looks.rulesOf(look, type).flatMap((r) => {
    if (r.when.state !== undefined || !keyed.some(([c, k, e]) => picks(r.when, type, c, k, e))) return []
    const j = own.indexOf(r)
    return UNDRAWN.filter((f) => r.set[f] !== undefined).map((f) =>
      drop(j < 0 ? "" : `/look/rules/${j}/set/${f}`, `${type} does not draw a look rule's ${f}`)
    )
  })

interface Drawn {
  readonly marks: ReadonlyArray<Scene.Mark>
  readonly points: Readonly<Record<string, Scene.Point>>
}

/** `Nudge` after placement for self-placed types; every other rule `unhonored`, unmoved nudges `unmet`. */
export const nudge = (type: string, context: Diagram.Context, drawn: Drawn, options: {
  readonly parts: Keyed
  readonly ends?: ((mark: Scene.Mark) => readonly [string, string] | undefined) | undefined
  readonly fixed?: ((mark: Scene.Mark) => boolean) | undefined
}): Drawn & { readonly problems: ReadonlyArray<Problem.Problem> } => {
  const by = new Map<string, readonly [number, number]>()
  const problems: Array<Problem.Problem> = []
  const em = context.look.metrics.font.size
  const say = (code: "unhonored" | "unmet", i: number, message: string) =>
    problems.push({ code, severity: "warning", at: `/layout/rules/${i}`, message })
  ;(context.settings.rules ?? []).forEach((r, i) => {
    if (r._tag !== "Nudge") return say("unhonored", i, `a ${type} places its parts itself and honours only Nudge`)
    const { targets: t, dx = 0, dy = 0 } = r
    const named = options.parts.filter(([c, k, e, n]) =>
      "length" in t ? t.includes(k) || t.includes(n) : picks(t, type, c, k, e)
    )
    const moves = (key: string) =>
      drawn.marks.some((m) => m.part === key && options.fixed?.(m) !== true && options.ends?.(m) === undefined)
    if (!named.some((p) => moves(p[3]))) say("unmet", i, `a ${type} keeps where it places these`)
    for (const [, , , key] of named) by.set(key, [(by.get(key)?.[0] ?? 0) + dx * em, (by.get(key)?.[1] ?? 0) + dy * em])
  })
  if (by.size === 0) return { ...drawn, problems }
  const off = (part: string | undefined) => (part === undefined ? undefined : by.get(part))
  const marks = drawn.marks.map((m) => {
    const pair = options.ends?.(m)
    if (pair !== undefined) {
      const [a = [0, 0], b = [0, 0]] = [off(pair[0]), off(pair[1])]
      if (m._tag !== "Path") return move(m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
      const n = m.outline.points.length / 2 - 1
      const t = (j: number) => (n > 0 ? Math.floor(j / 2) / n : 0)
      const points = m.outline.points.map((v, j) => v + (a[j % 2] ?? 0) * (1 - t(j)) + (b[j % 2] ?? 0) * t(j))
      return { ...m, outline: { ...m.outline, points } }
    }
    const d = options.fixed?.(m) === true ? undefined : off(m.part)
    return d === undefined ? m : move(m, d[0], d[1])
  })
  const shift = (k: string, p: Scene.Point) => ({ x: p.x + (by.get(k)?.[0] ?? 0), y: p.y + (by.get(k)?.[1] ?? 0) })
  return { marks, points: Object.fromEntries(Object.entries(drawn.points).map(([k, p]) => [k, shift(k, p)])), problems }
}
