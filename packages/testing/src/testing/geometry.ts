/**
 * Where a part is drawn, on the scene that is shown rather than in the model (`geometry`): near a point or another
 * part, inside a box or another part, or apart from parts, measured on outlines as drawn.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import type { LawResult } from "./models.ts"

/** Rounding moves a point by less than this, in px: one on an edge can come out a little to either side of it. */
const ROUNDING = 1e-6

/** The marks a name picks: the mark of that id, else the marks that show that part. */
const marksOf = (scene: Scene.Scene, name: string): ReadonlyArray<Scene.Mark> => {
  return Option.match(Scene.find(scene, name), { onNone: () => Scene.ofPart(scene, name), onSome: (mark) => [mark] })
}

/** Points along a mark's outline as drawn, its transform applied, at most a quarter pixel apart. */
const along = (mark: Scene.Mark): Array<Scene.Point> => {
  const o = Scene.outline(mark)
  const n = Number.clamp(Math.ceil(Scene.length(o) * 4), { minimum: 8, maximum: 4096 })
  const [a, b, c, d, e, f] = mark.transform ?? [1, 0, 0, 1, 0, 0]
  return Array.makeBy(n + 1, (i) => {
    const { x, y } = Scene.pointAt(o, { share: i / n }).point
    return { x: a * x + c * y + e, y: b * x + d * y + f }
  })
}

const nearest = (marks: ReadonlyArray<Scene.Mark>, p: Scene.Point): number =>
  Array.reduce(marks, Infinity, (d, m) => Math.min(d, Scene.distance(m, p)))

/** How deep a point lies in the closed marks: its distance to the rim of one it is inside, else 0. */
const depth = (marks: ReadonlyArray<Scene.Mark>) => {
  const rims = Array.map(Array.filter(marks, (m) => Array.some(Scene.outline(m).contours, (c) => c.closed)), (m) => {
    const contours = Array.map(Scene.outline(m).contours, ({ points: p }) => ({
      points: [...p, ...p.slice(-2), ...p.slice(0, 2), ...p.slice(0, 2)],
      closed: false
    }))
    return [m, { ...m, _tag: "Path", outline: Scene.cubicOutline(contours) }] as const
  })
  return (p: Scene.Point) =>
    Array.reduce(rims, 0, (d, [m, rim]) => (Scene.distance(m, p) > 0 ? d : Math.max(d, Scene.distance(rim, p))))
}

const most = (marks: ReadonlyArray<Scene.Mark>, f: (p: Scene.Point) => number): number =>
  Array.reduce(Array.flatMap(marks, along), 0, (d, p) => Math.max(d, f(p)))

const least = (from: ReadonlyArray<Scene.Mark>, to: ReadonlyArray<Scene.Mark>): number =>
  Array.reduce(Array.flatMap(from, along), Infinity, (d, p) => Math.min(d, nearest(to, p)))

/**
 * Checks where a part is drawn, on the scene that is shown rather than in the model: `part` (a mark id or part key) in
 * `scene`, or in `timeline.at(t)` for a time, against a target within `tolerance` px (default 0.5). `near`: its outline
 * reaches a point or another part; `inside`: it lies within a box or another part; `apart`: it overlaps none of the
 * parts named. A miss reports the distance in `message`. Plain.
 *
 * Outlines are measured as drawn (`Scene.distance`), at points a quarter pixel apart; a line has no inside, so it
 * overlaps a shape it runs into, never another line. A millionth of a pixel over `tolerance` still counts as within it,
 * as rounding alone leaves less: with a `tolerance` of 0, parts may touch.
 */
export const geometry = (
  scene: Scene.Scene,
  part: string,
  expect:
    | { readonly near: Scene.Point | string }
    | { readonly inside: Scene.Box | string }
    | { readonly apart: ReadonlyArray<string> },
  tolerance = 0.5
): LawResult => {
  const ok: LawResult = { law: "geometry", ok: true }
  const failed = (message: string): LawResult => ({
    law: "geometry",
    ok: false,
    counterexample: { part, ...expect },
    message
  })
  const own = marksOf(scene, part)
  const targets = "apart" in expect ? expect.apart : "near" in expect ? [expect.near] : [expect.inside]
  const missing = Array.findFirst(
    [part, ...targets],
    (t): t is string => typeof t === "string" && marksOf(scene, t).length === 0
  )
  if (Option.isSome(missing)) return failed(`${missing.value} is not drawn`)
  const name = (t: Scene.Point | Scene.Box | string) =>
    typeof t === "string" ? t : "width" in t ? `${t.x}, ${t.y}, ${t.width} x ${t.height}` : `${t.x}, ${t.y}`
  const allowed = tolerance + ROUNDING
  const check = (d: number, miss: (d: number) => string): LawResult =>
    d <= allowed ? ok : failed(`${part} ${miss(Number.round(d, 1))}`)
  if ("near" in expect) {
    const to = expect.near
    const theirs = typeof to === "string" ? marksOf(scene, to) : []
    const d = typeof to === "string" ? Math.min(least(own, theirs), least(theirs, own)) : nearest(own, to)
    return check(d, (d) => `is ${d} px from ${name(to)}`)
  }
  if ("inside" in expect) {
    const box = expect.inside
    const within = typeof box === "string"
      ? marksOf(scene, box)
      : [{ _tag: "Rect", id: "", role: "note", ...box } as const]
    return check(most(own, (p) => nearest(within, p)), (d) => `reaches ${d} px outside ${name(box)}`)
  }
  for (const other of expect.apart) {
    const theirs = marksOf(scene, other)
    const d = Math.max(most(own, depth(theirs)), most(theirs, depth(own)))
    if (d > allowed) return check(d, (d) => `overlaps ${other} by ${d} px`)
  }
  return ok
}
