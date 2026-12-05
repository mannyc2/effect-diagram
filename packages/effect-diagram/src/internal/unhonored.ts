/**
 * The layout rules of a type that places its parts itself (cynefin, ishikawa, packet, railroad, treemap, wardley):
 * `Nudge` where moving a part keeps its meaning, every other rule `unhonored`; the look rules of a type with no parts
 * (info); and what look rules set that a type painting its parts itself draws on no mark (venn). Apart from compose,
 * which holds every engine, and from the order kit's painting: a page of such a type loads none of them for this.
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

/**
 * Every look rule for a type with no parts `unhonored`, since it sets nothing: a rule is for the type by its `type`, or
 * held in the look's rules for the type or in the model's own look (`own`), where it is said with a fix removing it.
 */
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
    const message = `a ${type} diagram has no parts, so a look rule for it sets nothing`
    return [{
      code: "unhonored",
      severity: "warning",
      at,
      message,
      ...(at === "" ? {} : { fix: [{ op: "remove", path: at }] })
    }]
  })
}

/**
 * For a type that paints its parts itself (venn), what a look rule that picks one of its parts (`keyed`: collection,
 * key, element) sets and no mark takes, each field `unhonored` at the rule in the model's own look (`own`), with a fix
 * that removes it: the report the order kit's `styled` gives with its painting.
 */
export const looksUndrawn = (
  type: string,
  look: Look.Look,
  keyed: ReadonlyArray<readonly [collection: string, key: string, element: unknown, ...rest: Array<unknown>]>,
  own: ReadonlyArray<Look.Rule> = []
): Array<Problem.Problem> =>
  Looks.rulesOf(look, type).flatMap((r) => {
    if (r.when.state !== undefined || !keyed.some(([c, k, e]) => picks(r.when, type, c, k, e))) return []
    const j = own.indexOf(r)
    return UNDRAWN.filter((f) => r.set[f] !== undefined).map((f) => {
      const at = j < 0 ? "" : `/look/rules/${j}/set/${f}`
      const message = `${type} does not draw a look rule's ${f}`
      return {
        code: "unhonored",
        severity: "warning",
        at,
        message,
        ...(j < 0 ? {} : { fix: [{ op: "remove", path: at }] })
      }
    })
  })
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
