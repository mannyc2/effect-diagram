/**
 * Layout and look rules of types that place or paint their parts themselves: `Nudge` where moving keeps meaning, every
 * other rule `unhonored`, plus look rules on partless (`info`) or custom-painted (`venn`) types.
 */
import type * as Diagram from "../Diagram.ts"
import type * as Layout from "../Layout.ts"
import type * as Look from "../Look.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import { picks, same } from "./keys.ts"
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

const findOwn = (own: ReadonlyArray<Look.Rule>, r: Look.Rule): number => {
  const exact = own.indexOf(r)
  return exact >= 0 ? exact : own.findIndex((o) => same(o, r))
}

/** Every rule `unhonored`, for a type whose placement is its meaning (`why`): none is dropped silently. */
export const honorsNone = (
  type: string,
  rules: ReadonlyArray<Layout.Rule> = [],
  why?: string
): Array<Problem.Problem> =>
  rules.map((r, i) =>
    drop(
      `/layout/rules/${i}`,
      `a ${type} places its parts itself and honours no ${r._tag} rule${why === undefined ? "" : `: ${why}`}`
    )
  )

/** Every look rule for a type with no parts `unhonored`, with a fix when in the model's own look (`own`). */
export const looksNone = (
  type: string,
  look: Look.Look,
  own: ReadonlyArray<Look.Rule> = []
): Array<Problem.Problem> =>
  Looks.rulesOf(look, type).flatMap((r, idx) => {
    const j = findOwn(own, r)
    const mine = j >= 0 || idx >= look.rules.length
    if (r.when.state !== undefined || (r.when.type ?? (mine ? type : undefined)) !== type) return []
    return [drop(j < 0 ? "" : `/look/rules/${j}`, `a ${type} diagram has no parts, so a look rule for it sets nothing`)]
  })

/** For a custom-painted type (venn), every undrawn look rule field `unhonored`, with a fix when in `own`. */
export const looksUndrawn = (
  type: string,
  look: Look.Look,
  keyed: ReadonlyArray<readonly [collection: string, key: string, element: unknown, ...rest: Array<unknown>]>,
  own: ReadonlyArray<Look.Rule> = []
): Array<Problem.Problem> =>
  Looks.rulesOf(look, type).flatMap((r) => {
    if (r.when.state !== undefined || !keyed.some(([c, k, e]) => picks(r.when, type, c, k, e))) return []
    const j = findOwn(own, r)
    return UNDRAWN.filter((f) => r.set[f] !== undefined).map((f) =>
      drop(j < 0 ? "" : `/look/rules/${j}/set/${f}`, `${type} does not draw a look rule's ${f}`)
    )
  })

interface Drawn {
  readonly marks: ReadonlyArray<Scene.Mark>
  readonly points: Readonly<Record<string, Scene.Point>>
}

const shows = (m: Scene.Mark, key: string): boolean => m.part === key || m.parts?.includes(key) === true

const toLocal = (tr: Scene.Matrix | undefined, d: readonly [number, number]): readonly [number, number] | undefined => {
  if (tr === undefined) return d
  const det = tr[0] * tr[3] - tr[1] * tr[2]
  return Math.abs(det) > 1e-12 ? [(tr[3] * d[0] - tr[2] * d[1]) / det, (-tr[1] * d[0] + tr[0] * d[1]) / det] : undefined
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
  const moves = (key: string) =>
    drawn.marks.some((m) => shows(m, key) && options.fixed?.(m) !== true && options.ends?.(m) === undefined)
  ;(context.settings.rules ?? []).forEach((r, i) => {
    const at = `/layout/rules/${i}`
    if (r._tag !== "Nudge") return problems.push(drop(at, `a ${type} places its parts itself and honours only Nudge`))
    const { targets: t, dx = 0, dy = 0 } = r
    const named = options.parts.filter(([c, k, e, n]) =>
      "length" in t ? t.includes(k) || t.includes(n) : picks(t, type, c, k, e)
    )
    const movable = [...new Set(named.map((p) => p[3]).filter(moves))]
    if (movable.length === 0) {
      problems.push({ code: "unmet", severity: "warning", at, message: `a ${type} keeps where it places these` })
      return
    }
    for (const key of movable) by.set(key, [(by.get(key)?.[0] ?? 0) + dx * em, (by.get(key)?.[1] ?? 0) + dy * em])
  })
  if (by.size === 0) return { ...drawn, problems }
  const off = (part: string | undefined) => (part === undefined ? undefined : by.get(part))
  const markOff = (m: Scene.Mark): readonly [number, number] | undefined => {
    const own = off(m.part)
    if (own !== undefined || m.parts === undefined || m.parts.length === 0) return own
    const hits = m.parts.flatMap((k) => {
      const d = by.get(k)
      return d === undefined ? [] : [d]
    })
    if (hits.length === 0) return undefined
    return [hits.reduce((s, d) => s + d[0], 0) / hits.length, hits.reduce((s, d) => s + d[1], 0) / hits.length]
  }
  const marks = drawn.marks.map((m) => {
    const pair = options.ends?.(m)
    if (pair !== undefined) {
      const [a = [0, 0], b = [0, 0]] = [off(pair[0]), off(pair[1])]
      if (a[0] === 0 && a[1] === 0 && b[0] === 0 && b[1] === 0) return m
      if (m._tag !== "Path" || (a[0] === b[0] && a[1] === b[1])) return move(m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
      const [la, lb] = [toLocal(m.transform, a), toLocal(m.transform, b)]
      if (la === undefined || lb === undefined) return move(m, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
      const n = m.outline.points.length / 2 - 1
      const t = (j: number) => (n > 0 ? Math.floor(j / 2) / n : 0.5)
      const points = m.outline.points.map((v, j) => v + (la[j % 2] ?? 0) * (1 - t(j)) + (lb[j % 2] ?? 0) * t(j))
      return { ...m, outline: { ...m.outline, points } }
    }
    const d = options.fixed?.(m) === true ? undefined : markOff(m)
    return d === undefined ? m : move(m, d[0], d[1])
  })
  const shift = (k: string, p: Scene.Point) => ({ x: p.x + (by.get(k)?.[0] ?? 0), y: p.y + (by.get(k)?.[1] ?? 0) })
  return { marks, points: Object.fromEntries(Object.entries(drawn.points).map(([k, p]) => [k, shift(k, p)])), problems }
}
