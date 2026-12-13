/**
 * The N-way blend over the union of keyed marks. Every mark of any state is drawn: its opacity is the sum of the
 * weights of the states that have it (times its own opacity there), so a mark one state lacks fades instead of popping
 * at a crossover; its geometry is the weighted mean across the states that have it, directly (never a scale that
 * distorts corners and strokes); shapes of different kinds or counts are brought to one outline first; transforms
 * blend in polar form; written colours blend in premultiplied OKLab. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import { floored, identity, isShape, mixMarks } from "./marks.ts"
import { blendMatrices, ID, type TransformOptions } from "./matrix.ts"
import { alignMany } from "./outline.ts"
import { type Contrast, guard, isLiteral, mixColors, type Space } from "./paint.ts"

type Mark = Scene.Mark

/** What a mark is matched by across states. */
export type Match = "id" | "part" | "key" | "row" | "near"

/** The options the blend reads. */
export interface BlendOptions extends TransformOptions {
  readonly space?: Space | undefined
  readonly match?: Match | ReadonlyArray<Match> | ((mark: Mark) => string | undefined) | undefined
  readonly resample?: number | undefined
  readonly contrast?: Contrast | undefined
  readonly pinnedPoses?: ReadonlyMap<string, Scene.Pose> | undefined
}

/** A mark's key by one way of matching; none when the mark has nothing to match by that way. */
const keyBy = (kind: Match, m: Mark): string | undefined => {
  if (kind === "id") return `#${m.id}`
  const k = kind === "part" ? m.part : kind === "key" ? m.key : kind === "row" ? m.row : undefined
  return k === undefined ? undefined : `${kind}\u0000${m.role}\u0000${k}`
}

/** A mark's key: the first way of matching that gives one, else its id. */
export const keyOf = (match: BlendOptions["match"]) => (m: Mark): string => {
  if (typeof match === "function") return match(m) ?? `#${m.id}`
  for (const kind of match === undefined ? ["id" as const] : Array.ensure(match)) {
    const k = keyBy(kind, m)
    if (k !== undefined) return k
  }
  return `#${m.id}`
}

/** Each state's marks by key, a key a state holds twice told apart by its count. */
const keyed = (states: ReadonlyArray<Scene.Scene>, key: (m: Mark) => string) =>
  Array.map(states, (s) => {
    const seen = new Map<string, number>()
    const out = new Map<string, Mark>()
    const order: Array<string> = []
    for (const m of s.marks) {
      const k0 = key(m)
      const n = seen.get(k0) ?? 0
      seen.set(k0, n + 1)
      const k = n === 0 ? k0 : `${k0}\u0001${n}`
      out.set(k, m)
      order.push(k)
    }
    return { byKey: out, order }
  })

/** The union's keys in drawing order: the anchor's, each other state's new keys after the key before them there. */
const unionOrder = (
  states: ReadonlyArray<{ readonly order: ReadonlyArray<string> }>,
  ranked: ReadonlyArray<number>
): ReadonlyArray<string> => {
  const placed = new Set<string>()
  const after = new Map<string | undefined, Array<string>>()
  const put = (prev: string | undefined, k: string) => {
    placed.add(k)
    const list = after.get(prev) ?? []
    list.push(k)
    after.set(prev, list)
  }
  for (const i of ranked) {
    let prev: string | undefined
    for (const k of states[i]?.order ?? []) {
      if (!placed.has(k)) put(prev, k)
      prev = k
    }
  }
  const out: Array<string> = []
  const walk = (k: string | undefined) => {
    for (const next of after.get(k) ?? []) {
      out.push(next)
      walk(next)
    }
  }
  walk(undefined)
  return out
}

/** Numbers of each present paint averaged; the anchor's discrete paint; written colours blended. */
const paintOf = (
  present: ReadonlyArray<readonly [Mark, number]>,
  base: Mark,
  tokens: (k: string) => boolean,
  space: Space | undefined
): Scene.Paint => {
  const sum = Array.reduce(present, 0, (s, [, w]) => s + w)
  const mean = (get: (p: Scene.Paint) => number | undefined, fb: number) =>
    Array.reduce(present, 0, (s, [m, w]) => s + (get(m.paint ?? {}) ?? fb) * w) / (sum > 0 ? sum : 1)
  const has = (get: (p: Scene.Paint) => number | undefined) =>
    Array.some(present, ([m]) => get(m.paint ?? {}) !== undefined)
  const colour = (get: (p: Scene.Paint) => string | undefined): string | undefined => {
    const own = get(base.paint ?? {})
    const values = Array.map(present, ([m]) => get(m.paint ?? {}))
    if (Array.every(values, (v) => v === own)) return own
    if (!Array.every(values, (v) => isLiteral(v, tokens))) return own
    return Option.getOrElse(
      mixColors(Array.map(values, (v) => v ?? ""), Array.map(present, ([, w]) => Math.max(0, w)), space),
      () => own
    )
  }
  const fill = colour((p) => p.fill)
  const stroke = colour((p) => p.stroke)
  return {
    ...base.paint,
    ...(fill !== undefined && { fill }),
    ...(stroke !== undefined && { stroke }),
    ...(has((p) => p.strokeWidth) && { strokeWidth: Math.max(0, mean((p) => p.strokeWidth, 1)) }),
    ...(has((p) => p.dashOffset) && { dashOffset: mean((p) => p.dashOffset, 0) }),
    // Opacity is presence: the weights of the states that hold the mark (all weights sum to one), times its own.
    opacity: Math.min(1, Math.max(0, Array.reduce(present, 0, (s, [m, w]) => s + (m.paint?.opacity ?? 1) * w)))
  }
}

/** Shapes of different kinds or counts as paths of one outline; the marks as they are otherwise. */
const shaped = (
  present: ReadonlyArray<readonly [Mark, number]>,
  anchor: number,
  resample: number | undefined
): ReadonlyArray<readonly [Mark, number]> => {
  const marks = Array.map(present, ([m]) => m)
  if (!Array.every(marks, isShape) || marks.length < 2) return present
  const first = marks[0]
  const alike = Array.every(marks, (m) => m._tag === first?._tag) &&
    (first?._tag !== "Path" || Array.every(marks, (m) => m._tag === "Path" && sameShape(m, first)))
  if (alike) return present
  const outlines = alignMany(Array.map(marks, (m) => Scene.outline(m)), anchor, resample)
  if (outlines === undefined) return present
  return Array.map(present, ([m, w], i): readonly [Mark, number] => [
    isShape(m) ? { ...identity(m), _tag: "Path", outline: outlines[i] ?? Scene.outline(m) } : m,
    w
  ])
}

/** Whether two paths have as many contours of as many points. */
const sameShape = (a: Scene.Path, b: Scene.Path): boolean =>
  a.outline.contours.length === b.outline.contours.length &&
  Array.every(a.outline.contours, (c, k) => c.points.length === (b.outline.contours[k]?.points.length ?? -1))

/** One union key's mark: geometry, transform and paint blended across the states that hold it. */
const blendKey = (
  present: ReadonlyArray<readonly [Mark, number, number]>,
  options: BlendOptions,
  tokens: (k: string) => boolean
): Mark | undefined => {
  const heaviest = Array.reduce(present, present[0], (a, b) => (a === undefined || b[1] > a[1] ? b : a))
  if (heaviest === undefined) return undefined
  const anchorAt = Math.max(0, present.findIndex(([, , i]) => i === (options.anchor ?? -1)))
  const weighted = shaped(Array.map(present, ([m, w]) => [m, w] as const), anchorAt, options.resample)
  const base = weighted[present.indexOf(heaviest)]?.[0] ?? heaviest[0]
  const kinds = Array.filter(weighted, ([m]) => m._tag === base._tag)
  const mixed = floored(mixMarks(base, kinds))
  const hasT = Array.some(present, ([m]) => m.transform !== undefined)
  const transform = hasT
    ? blendMatrices(Array.map(present, ([m]) => m.transform ?? ID), Array.map(present, ([, w]) => w), {
      ...options,
      anchor: anchorAt
    })
    : undefined
  const pinned = options.pinnedPoses?.get(base.part ?? base.id) ?? options.pinnedPoses?.get(base.id)
  return {
    ...mixed,
    paint: paintOf(weighted, base, tokens, options.space),
    ...(transform !== undefined && { transform }),
    ...(pinned !== undefined && { pose: pinned })
  }
}

/** The states by weight, heaviest first, the earlier first of two alike. */
const rankedBy = (weights: ReadonlyArray<number>, n: number): ReadonlyArray<number> =>
  Array.sort(
    Array.makeBy(n, (i) => i),
    Order.combine(Order.flip(Order.mapInput(Order.Number, (i: number) => weights[i] ?? 0)), Order.Number)
  )

/** Weights scaled to sum to one; none when they sum to nothing or are not finite. */
const normalized = (weights: ReadonlyArray<number>, n: number): ReadonlyArray<number> | undefined => {
  const ws = Array.map(Array.makeBy(n, (i) => weights[i] ?? 0), (w) => (Number.isFinite(w) ? w : 0))
  const sum = Array.reduce(ws, 0, (s, w) => s + w)
  return sum > 0 ? Array.map(ws, (w) => w / sum) : undefined
}

/** The blended marks of the states, in the union's drawing order, written into `out`. */
export const blendMarks = (
  out: Array<Mark>,
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options: BlendOptions
): void => {
  const tokens = (k: string) => Array.some(states, (s) => Object.hasOwn(s.palette, k))
  const lists = keyed(states, keyOf(options.match))
  const ranked = rankedBy(weights, states.length)
  const candidates = new Map<string, ReadonlyArray<readonly [string, number]>>()
  for (const k of unionOrder(lists, ranked)) {
    const present: Array<readonly [Mark, number, number]> = []
    for (const [i, l] of lists.entries()) {
      const m = l.byKey.get(k)
      if (m !== undefined && (weights[i] ?? 0) !== 0) present.push([m, weights[i] ?? 0, i])
    }
    const m = blendKey(present, options, tokens)
    if (m === undefined) continue
    out.push(m)
    if (options.contrast !== undefined && m._tag === "Text") {
      const cs = Array.filter(present, ([p]) => isLiteral(p.paint?.fill, tokens))
      if (cs.length > 1) candidates.set(m.id, Array.map(cs, ([p, w]) => [p.paint?.fill ?? "", w] as const))
    }
  }
  if (options.contrast !== undefined && candidates.size > 0) {
    const kept = guard(out, candidates, options.contrast, tokens)
    out.length = 0
    out.push(...kept)
  }
}

/** Every state's defs as one, a later's over an earlier's of the same name. */
const mergeDefs = (all: ReadonlyArray<Scene.Scene["defs"]>): Scene.Scene["defs"] => {
  let out: Scene.Scene["defs"]
  for (const d of all) {
    if (d === undefined) continue
    out = {
      ...out,
      ...(d.fills !== undefined && { fills: { ...out?.fills, ...d.fills } }),
      ...(d.effects !== undefined && { effects: { ...out?.effects, ...d.effects } })
    }
  }
  return out
}

/** The scene fields of the blend: the heaviest state's, its size and camera blended, palettes and groups merged. */
export const blendScene = (
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options: BlendOptions,
  into: Array<Mark> = []
): Scene.Scene | undefined => {
  const ws = normalized(weights, states.length)
  if (ws === undefined) return states[0]
  const ranked = rankedBy(ws, states.length)
  const top = states[ranked[0] ?? 0]
  if (top === undefined) return undefined
  const live = Array.filter(ranked, (i) => (ws[i] ?? 0) !== 0)
  const mean = (get: (s: Scene.Scene) => number) =>
    Array.reduce(live, 0, (sum, i) => sum + get(states[i] ?? top) * (ws[i] ?? 0))
  const cameras = Array.some(live, (i) => states[i]?.camera !== undefined)
  const palette = Array.reduce([...live].reverse(), {}, (p, i) => ({ ...p, ...states[i]?.palette }))
  const groupIds = new Set<string>()
  const groups = Array.flatMap(
    live,
    (i) => Array.filter(states[i]?.groups ?? [], (g) => (groupIds.has(g.id) ? false : (groupIds.add(g.id), true)))
  )
  const marks = into
  marks.length = 0
  blendMarks(marks, states, ws, options)
  const defs = mergeDefs(Array.map([...live].reverse(), (i) => states[i]?.defs))
  return {
    ...top,
    width: mean((s) => s.width),
    height: mean((s) => s.height),
    palette,
    marks,
    ...(defs !== undefined && { defs }),
    ...(groups.length > 0 && { groups }),
    ...(cameras && {
      camera: blendMatrices(
        Array.map(live, (i) => states[i]?.camera ?? ID),
        Array.map(live, (i) => ws[i] ?? 0),
        options
      )
    })
  }
}
