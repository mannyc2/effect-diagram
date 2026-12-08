/**
 * Pairing two scenes' marks for a transition: first the pieces a split names with their whole, then by id, part, key
 * (text by its words) and data row in the order `match` gives, and by nearness within a role when it asks. A mark
 * pairs only with one it can turn into: a shape with any shape, any other mark with one of its own kind.
 */
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Scene from "../../Scene.ts"
import type * as Motion from "./motionTypes.ts"

type Mark = Scene.Mark
export type Shape = Scene.Rect | Scene.Ellipse | Scene.Path

export const middle = (b: Scene.Box): Scene.Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 })
export const centre = (m: Mark): Scene.Point => middle(Scene.bounds([m]))

export const isShape = (m: Mark): m is Shape => m._tag === "Rect" || m._tag === "Ellipse" || m._tag === "Path"
const compatible = (a: Mark, b: Mark) => (isShape(a) ? isShape(b) : a._tag === b._tag)
const keyOf = (kind: Exclude<Motion.Match, "near">) => (m: Mark): string | undefined => {
  const k = kind === "part" ? m.part : kind === "key" ? m.key : m.row
  return kind === "id" ? m.id : k === undefined ? undefined : `${m.role}\u0000${k}`
}
const sameWords = (m: Mark) => (m._tag === "Text" && m.key ? `${m.key}\u0000${Array.join(m.lines, "\n")}` : undefined)

/** The pairs (with each target's index), the targets left unpaired (entering) and the sources (leaving). */
export const pair = (
  from: ReadonlyArray<Mark>,
  to: ReadonlyArray<Mark>,
  options: Motion.TransitionOptions,
  accept: (a: Mark, b: Mark) => boolean
) => {
  const pairs: Array<readonly [Mark, Mark, number]> = []
  const [usedFrom, usedTo] = [new Uint8Array(from.length), new Uint8Array(to.length)]
  const link = (i: number, j: number) => {
    const [a, b] = [from[i], to[j]]
    if (a !== undefined && b !== undefined) pairs.push([a, b, j])
    usedFrom[i] = usedTo[j] = 1
  }
  const allows = (i: number, j: number) => {
    const [a, b] = [from[i], to[j]]
    return a !== undefined && b !== undefined && compatible(a, b) && accept(a, b)
  }
  const fits = (i: number, j: number) => !usedTo[j] && allows(i, j)
  const named = (marks: ReadonlyArray<Mark>, names: ReadonlyArray<string>) =>
    Array.flatMap(
      marks,
      (m, i) => (names.includes(m.id) || (m.part !== undefined && names.includes(m.part)) ? [i] : [])
    )
  for (const { pieces, whole } of options.splits ?? []) {
    const [wf, wt] = [named(from, [whole])[0], named(to, [whole])[0]]
    if (wf !== undefined) { for (const j of named(to, pieces)) if (fits(wf, j)) link(wf, j) }
    if (wt !== undefined) { for (const i of named(from, pieces)) if (!usedFrom[i] && allows(i, wt)) link(i, wt) }
  }
  const byKey = (key: (m: Mark) => string | undefined) => {
    const waiting = new Map<string, Array<number>>()
    Array.forEach(to, (m, j) => {
      const k = usedTo[j] ? undefined : key(m)
      if (k !== undefined) waiting.set(k, (waiting.get(k) ?? []).concat(j))
    })
    Array.forEach(from, (m, i) => {
      const k = usedFrom[i] ? undefined : key(m)
      const j = k === undefined
        ? Option.none()
        : Option.flatMap(Option.fromUndefinedOr(waiting.get(k)), (js) => Array.findFirst(js, (c) => fits(i, c)))
      if (Option.isSome(j)) link(i, j.value)
    })
  }
  const nearest = () =>
    Array.forEach(from, (m, i) => {
      const [c, best] = [centre(m), { j: -1, d: Infinity }]
      Array.forEach(to, (n, j) => {
        const q = centre(n)
        const d = n.role === m.role && fits(i, j) ? (q.x - c.x) ** 2 + (q.y - c.y) ** 2 : Infinity
        if (d < best.d) [best.j, best.d] = [j, d]
      })
      if (!usedFrom[i] && best.j >= 0) link(i, best.j)
    })
  for (const kind of options.match ?? ["id", "part", "key", "row"]) {
    if (kind === "key") byKey(sameWords)
    if (kind === "near") nearest()
    else byKey(keyOf(kind))
  }
  return {
    pairs,
    entering: Array.flatMap(to, (_, j) => (usedTo[j] ? [] : [j])),
    leaving: Array.filter(from, (_, i) => !usedFrom[i])
  }
}
