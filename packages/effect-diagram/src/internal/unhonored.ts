/**
 * The layout rules of a type that places its parts itself (cynefin, ishikawa, packet, railroad, treemap, wardley):
 * `Nudge` where moving a part keeps its meaning, every other rule `unhonored`. Apart from compose, which holds every
 * engine: a page of such a type loads none of them for this.
 */
import type * as Diagram from "../Diagram.ts"
import type * as Layout from "../Layout.ts"
import type * as Problem from "../Problem.ts"
import type * as Scene from "../Scene.ts"
import { picks } from "./keys.ts"
import type { Keyed } from "./order.ts"
import { move } from "./scene.ts"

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

/** What a type that places its parts itself drew: its marks and its parts' points. */
export interface Drawn {
  readonly marks: ReadonlyArray<Scene.Mark>
  readonly points: Readonly<Record<string, Scene.Point>>
}

/**
 * `Nudge` after placement, for a type that places its parts itself: each part a rule names (of `parts`, as the order
 * kit keys them for selectors) moves by the rule's offsets in the look's em, every mark of it (its words too) but those `fixed` keeps, and its point. A line `ends` names (the parts at
 * its first and last points) bends with its ends, so it stays on what it joins, and a mark it names that is not a line
 * (a line's words) moves by the two ends' mean. A nudge that moves none of its parts (it names none, or only marks the
 * type keeps or that follow their ends) is `unmet`; every other rule `unhonored`.
 */
export const nudge = (type: string, context: Diagram.Context, drawn: Drawn, options: {
  readonly parts: Keyed
  readonly ends?: ((mark: Scene.Mark) => readonly [string, string] | undefined) | undefined
  readonly fixed?: ((mark: Scene.Mark) => boolean) | undefined
}): Drawn & { readonly problems: ReadonlyArray<Problem.Problem> } => {
  const [by, problems] = [new Map<string, readonly [number, number]>(), new Array<Problem.Problem>()]
  const say = (code: "unhonored" | "unmet", i: number, message: string) =>
    problems.push({ code, severity: "warning", at: `/layout/rules/${i}`, message })
  const em = context.look.metrics.font.size
  ;(context.settings.rules ?? []).forEach((r, i) => {
    if (r._tag !== "Nudge") return say("unhonored", i, `a ${type} places its parts itself and honours only Nudge`)
    const { targets: t, dx = 0, dy = 0 } = r
    const named = options.parts.filter(([c, k, e, n]) =>
      "length" in t ? t.includes(k) || t.includes(n) : picks(t, type, c, k, e)
    )
    const moves = (key: string) =>
      drawn.marks.some((m) => m.part === key && options.fixed?.(m) !== true && options.ends?.(m) === undefined)
    if (!named.some((p) => moves(p[3]))) say("unmet", i, `a ${type} keeps where it places these`)
    for (const [, , , key] of named) {
      const [x, y] = by.get(key) ?? [0, 0]
      by.set(key, [x + dx * em, y + dy * em])
    }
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
  const points = Object.fromEntries(
    Object.entries(drawn.points).map(([k, p]) => {
      const d = by.get(k)
      return [k, d === undefined ? p : { x: p.x + d[0], y: p.y + d[1] }]
    })
  )
  return { marks, points, problems }
}
