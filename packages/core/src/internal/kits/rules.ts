/**
 * The author's layout rules, for a type that places its parts itself: a rule's targets as the names the drawing gives
 * its parts (`targetsOf`, `named`), `Nudge` where moving keeps meaning, and every other rule `unhonored`. The draw
 * says a look rule's (`internal/look/style.ts`).
 */
import * as Part from "@effect-diagram/doc/Part"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Layout from "@effect-diagram/layout/Layout"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Record from "effect/Record"
import type { DrawAttempt } from "../run/diagramTypes.ts"
import { isNudge, isPath } from "../tags.ts"

/** A part as a layout rule names it: its collection, its key, its element, and its name in the drawing (`tasks/a`). */
export type Named = readonly [collection: string, key: string, element: unknown, name: string]

const names = (id: string, [c, k, , n]: Named) => id === n || id === k || id === Part.key({ collection: c, id: k })

/**
 * What an id names: the parts it names in the first collection where it names one, by key, `collection/key` or name
 * (a section drawn in runs is each run), else itself, a name the drawing may have of its own (`plot`).
 */
export const named = (id: string, parts: ReadonlyArray<Named>): Array<string> =>
  Option.match(Array.findFirst(parts, (p) => names(id, p)), {
    onNone: () => [id],
    onSome: (first) => Array.flatMap(parts, (p) => (p[0] === first[0] && names(id, p) ? [p[3]] : []))
  })

const isIds = (u: ReadonlyArray<string> | Part.Select): u is ReadonlyArray<string> => Array.isArray(u)

/** A layout rule's targets as names in the drawing, once each: what each id names, or each part a selector picks. */
export const targetsOf = (
  targets: ReadonlyArray<string> | Part.Select,
  parts: ReadonlyArray<Named>,
  type: string
): Array<string> => [
  ...new Set(
    isIds(targets)
      ? Array.flatMap(targets, (id) => named(id, parts))
      : Array.flatMap(parts, ([c, k, e, n]) => (Part.picks(targets, type, c, k, e) ? [n] : []))
  )
]

/** Every rule `unhonored`, for a type whose placement is its meaning (`why`): none is dropped silently. */
export const honorsNone = (
  type: string,
  rules: ReadonlyArray<Layout.Rule> = [],
  why?: string
): Array<Problem.Problem> =>
  Array.map(rules, (r, i) =>
    Problem.removable(
      "unhonored",
      Layout.ruleAt(i),
      `a ${type} places its parts itself and honours no ${r._tag} rule${why === undefined ? "" : `: ${why}`}`
    ))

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
export const nudge = (type: string, context: DrawAttempt, drawn: Drawn, options: {
  readonly parts: ReadonlyArray<Named>
  readonly ends?: ((mark: Scene.Mark) => readonly [string, string] | undefined) | undefined
  readonly fixed?: ((mark: Scene.Mark) => boolean) | undefined
}): Drawn & { readonly problems: ReadonlyArray<Problem.Problem> } => {
  const by = new Map<string, readonly [number, number]>()
  const problems: Array<Problem.Problem> = []
  const em = context.look.metrics.font.size
  const moves = (key: string) =>
    Array.some(drawn.marks, (m) => shows(m, key) && options.fixed?.(m) !== true && options.ends?.(m) === undefined)
  Array.forEach(context.settings.rules ?? [], (r, i) => {
    const at = Layout.ruleAt(i)
    if (!isNudge(r)) {
      return problems.push(
        Problem.removable("unhonored", at, `a ${type} places its parts itself and honours only Nudge`)
      )
    }
    const { targets: t, dx = 0, dy = 0 } = r
    const movable = Array.filter(targetsOf(t, options.parts, type), moves)
    if (movable.length === 0) {
      problems.push(Problem.removable("unmet", at, `a ${type} keeps where it places these`))
      return
    }
    for (const key of movable) by.set(key, [(by.get(key)?.[0] ?? 0) + dx * em, (by.get(key)?.[1] ?? 0) + dy * em])
  })
  if (by.size === 0) return { ...drawn, problems }
  const off = (part: string | undefined) => (part === undefined ? undefined : by.get(part))
  const markOff = (m: Scene.Mark): readonly [number, number] | undefined => {
    const own = off(m.part)
    if (own !== undefined || m.parts === undefined || m.parts.length === 0) return own
    const hits = Array.flatMap(m.parts, (k) => {
      const d = by.get(k)
      return d === undefined ? [] : [d]
    })
    if (hits.length === 0) return undefined
    return [
      Number.sumAll(Array.map(hits, (d) => d[0])) / hits.length,
      Number.sumAll(Array.map(hits, (d) => d[1])) / hits.length
    ]
  }
  const marks = Array.map(drawn.marks, (m) => {
    const pair = options.ends?.(m)
    if (pair !== undefined) {
      const a = off(pair[0]) ?? [0, 0]
      const b = off(pair[1]) ?? [0, 0]
      if (a[0] === 0 && a[1] === 0 && b[0] === 0 && b[1] === 0) return m
      if (!isPath(m) || (a[0] === b[0] && a[1] === b[1])) {
        return Scene.move(m, { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 })
      }
      const la = toLocal(m.transform, a)
      const lb = toLocal(m.transform, b)
      if (la === undefined || lb === undefined) return Scene.move(m, { x: (a[0] + b[0]) / 2, y: (a[1] + b[1]) / 2 })
      // Each point moves by a share of the two ends' shifts, by how far along the whole outline it comes.
      const n = Number.sumAll(Array.map(m.outline.contours, (c) => c.points.length / 2)) - 1
      const t = (j: number) => (n > 0 ? Math.floor(j / 2) / n : 0.5)
      let before = 0
      const contours = Array.map(m.outline.contours, (c) => {
        const at = before * 2
        before += c.points.length / 2
        const points = Array.map(
          c.points,
          (v, j) => v + (la[j % 2] ?? 0) * (1 - t(at + j)) + (lb[j % 2] ?? 0) * t(at + j)
        )
        return { ...c, points }
      })
      return { ...m, outline: { ...m.outline, contours } }
    }
    const d = options.fixed?.(m) === true ? undefined : markOff(m)
    return d === undefined ? m : Scene.move(m, { x: d[0], y: d[1] })
  })
  const shift = (k: string, p: Scene.Point) => ({ x: p.x + (by.get(k)?.[0] ?? 0), y: p.y + (by.get(k)?.[1] ?? 0) })
  return {
    marks,
    points: Record.fromEntries(Array.map(Record.toEntries(drawn.points), ([k, p]) => [k, shift(k, p)])),
    problems
  }
}
