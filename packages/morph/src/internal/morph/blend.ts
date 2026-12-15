/**
 * The N-way blend over the union of keyed marks. Every mark of any state is drawn: its opacity is the sum of the
 * weights of the states that have it (times its own opacity there), so a mark one state lacks fades instead of popping
 * at a crossover; its geometry is the weighted mean across the states that have it, directly (never a scale that
 * distorts corners and strokes); shapes of different kinds or counts are brought to one outline first; transforms
 * blend in polar form; written colours blend in premultiplied OKLab. A text whose words or face differ across the
 * states is drawn once for each, laid in the box they mix to, each at its own presence, and the copies a blend drew
 * so are drawn with the text they copy when the blend is blended again (`text.ts`). Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import { floored, identity, isShape, mixMarks } from "./marks.ts"
import { blendMatrices, ID, type TransformOptions } from "./matrix.ts"
import { alignMany, fitsAsWritten } from "./outline.ts"
import {
  background,
  type Contrast,
  floorOf,
  guard,
  type Guarded,
  isLiteral,
  mixColors,
  ratio,
  type Space
} from "./paint.ts"
import {
  asCopy,
  asMain,
  type Copies,
  copiesIn,
  crossfades,
  type Family,
  familyOf,
  type Held,
  laidIn,
  mayCopy,
  mixedBox,
  namesOf,
  planOf,
  saying
} from "./text.ts"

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

/** Each state's marks by key, a key a state holds twice told apart by its count, and whether it may draw copies. */
const keyed = (states: ReadonlyArray<Scene.Scene>, key: (m: Mark) => string) =>
  Array.map(states, (s) => {
    const seen = new Map<string, number>()
    const out = new Map<string, Mark>()
    const order: Array<string> = []
    let copies = false
    for (const m of s.marks) {
      const k0 = key(m)
      const n = seen.get(k0) ?? 0
      seen.set(k0, n + 1)
      const k = n === 0 ? k0 : `${k0}\u0001${n}`
      out.set(k, m)
      order.push(k)
      if (!copies && mayCopy(m)) copies = true
    }
    return { byKey: out, order, copies }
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
    opacity: Number.clamp(Array.reduce(present, 0, (s, [m, w]) => s + (m.paint?.opacity ?? 1) * w), {
      minimum: 0,
      maximum: 1
    })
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
    (first?._tag !== "Path" || Array.every(marks, (m) => m._tag === "Path" && sameShape(m, first))) &&
    inOrder(marks, anchor)
  if (alike) return present
  const outlines = alignMany(Array.map(marks, (m) => Scene.outline(m)), anchor, resample)
  if (outlines === undefined) return present
  return Array.map(present, ([m, w], i): readonly [Mark, number] => [
    isShape(m) ? { ...identity(m), _tag: "Path", outline: outlines[i] ?? Scene.outline(m) } : m,
    w
  ])
}

/**
 * Whether paths of one shape blend point by point as written: each closed contour winds as the anchor's does and fits
 * it best from its own start. A square written from another corner, or the other way round, is fitted first.
 */
const inOrder = (marks: ReadonlyArray<Mark>, anchor: number): boolean => {
  const a = marks[anchor]
  if (a === undefined || a._tag !== "Path") return true
  return Array.every(marks, (m) =>
    m === a || m._tag !== "Path" ||
    Array.every(m.outline.contours, (c, k) => {
      const ca = a.outline.contours[k]
      return ca === undefined || fitsAsWritten(ca, c)
    }))
}

/** Whether two paths have as many contours of as many points. */
const sameShape = (a: Scene.Path, b: Scene.Path): boolean =>
  a.outline.contours.length === b.outline.contours.length &&
  Array.every(a.outline.contours, (c, k) => c.points.length === (b.outline.contours[k]?.points.length ?? -1))

/** Where among the held marks the anchor state's is: the first when it holds none. */
const anchorOf = (present: ReadonlyArray<Held>, options: BlendOptions): number =>
  Option.getOrElse(Array.findFirstIndex(present, ([, , i]) => i === (options.anchor ?? -1)), () => 0)

/** The transform the held marks blend to, turns unwrapped about the anchor's; none when none has one. */
const transformOf = (present: ReadonlyArray<Held>, options: BlendOptions): Scene.Matrix | undefined =>
  Array.some(present, ([m]) => m.transform !== undefined)
    ? blendMatrices(Array.map(present, ([m]) => m.transform ?? ID), Array.map(present, ([, w]) => w), {
      ...options,
      anchor: anchorOf(present, options)
    })
    : undefined

/** One union key's mark: geometry, transform and paint blended across the states that hold it. */
const blendKey = (
  present: ReadonlyArray<Held>,
  options: BlendOptions,
  tokens: (k: string) => boolean
): Mark | undefined => {
  const heaviest = Array.reduce(present, present[0], (a, b) => (a === undefined || b[1] > a[1] ? b : a))
  if (heaviest === undefined) return undefined
  const weighted = shaped(Array.map(present, ([m, w]) => [m, w] as const), anchorOf(present, options), options.resample)
  const base = weighted[present.indexOf(heaviest)]?.[0] ?? heaviest[0]
  const kinds = Array.filter(weighted, ([m]) => m._tag === base._tag)
  const mixed = floored(mixMarks(base, kinds))
  const transform = transformOf(present, options)
  const pinned = options.pinnedPoses?.get(base.part ?? base.id) ?? options.pinnedPoses?.get(base.id)
  return {
    ...mixed,
    paint: paintOf(weighted, base, tokens, options.space),
    ...(transform !== undefined && { transform }),
    ...(pinned !== undefined && { pose: pinned })
  }
}

/**
 * A key's texts that cross-fade (`familyOf`): each kind of text (`planOf`) blended on its own, laid in the box the
 * key's own texts mix to (`laidIn`) under the transform they blend to, and drawn at its own presence, so the box moves
 * through the mix as any mark's does while the words cross-fade in it, and either end is that end's text alone. The
 * one drawn most takes the key's id and what its heaviest text draws (`asMain`); each other is a copy (`namesOf`).
 */
const crossfaded = (
  family: Family,
  options: BlendOptions,
  tokens: (k: string) => boolean,
  next: (id: string) => string
): ReadonlyArray<readonly [Mark, ReadonlyArray<Held>]> => {
  const { mains } = family
  const main = Array.reduce(mains, mains[0], (a, b) => (a === undefined || b[1] > a[1] ? b : a))?.[0]
  if (main === undefined) return []
  const [box, transform] = [mixedBox(mains), transformOf(mains, options)]
  const drawn = Array.flatMap(planOf(family), (kind) => {
    const m = blendKey(kind.held, options, tokens)
    if (m?._tag !== "Text") return []
    const t = laidIn(kind.says === undefined ? m : saying(m, kind.says), box)
    return [[transform === undefined ? t : { ...t, transform }, kind] as const]
  })
  const names = namesOf(Array.map(drawn, ([t, kind]) => [kind.id, t.paint?.opacity ?? 1] as const), main.id, next)
  return Array.map(drawn, ([t, kind], j) => {
    const name = names[j] ?? main.id
    return [name === main.id ? asMain(t, name, main) : asCopy(t, name), kind.held] as const
  })
}

/**
 * The names copies take in one blend: `id~1`, `id~2` and on, each the first that no mark of any state has and no
 * copy has taken before it, so a blend from a blend that draws copies names its own past theirs.
 */
const namesFor = (states: ReadonlyArray<Scene.Scene>): (id: string) => string => {
  let taken: Set<string> | undefined
  return (id) => {
    taken ??= new Set(Array.flatMap(states, (s) => Array.map(s.marks, (m) => m.id)))
    let k = 1
    while (taken.has(`${id}~${k}`)) k++
    const name = `${id}~${k}`
    taken.add(name)
    return name
  }
}

/**
 * The keys' cross-fading families (`familyOf`), each found once: a copy a state draws of its text is drawn with that
 * text's family wherever its own key falls, and not at its key as well (`uncarried`). Where no state may draw a copy,
 * a key's family is found as its key is drawn, and nothing is kept.
 */
const familiesOf = (
  states: ReadonlyArray<Scene.Scene>,
  lists: ReadonlyArray<{ readonly copies: boolean }>,
  key: (m: Mark) => string,
  presentAt: (k: string) => ReadonlyArray<Held>
) => {
  const found = new Map<number, Copies | undefined>()
  const copiesOf = (i: number): Copies | undefined => {
    const s = states[i]
    if (s === undefined || lists[i]?.copies !== true) return undefined
    if (!found.has(i)) found.set(i, copiesIn(s))
    return found.get(i)
  }
  if (!Array.some(lists, (l) => l.copies)) {
    return {
      at: (_k: string, present: ReadonlyArray<Held>) => (crossfades(present) ? familyOf(present, copiesOf) : undefined),
      uncarried: (present: ReadonlyArray<Held>) => present
    }
  }
  const families = new Map<string, Family | undefined>()
  const carried = new Set<Mark>()
  const at = (k: string, present: ReadonlyArray<Held>): Family | undefined => {
    if (families.has(k)) return families.get(k)
    const family = familyOf(present, copiesOf)
    families.set(k, family)
    for (const c of family?.carried ?? []) carried.add(c)
    return family
  }
  const isCarried = ([m, , i]: Held): boolean => {
    const base = copiesOf(i)?.base.get(m.id)
    if (base === undefined) return false
    const k = key(base)
    at(k, presentAt(k))
    return carried.has(m)
  }
  return { at, uncarried: (present: ReadonlyArray<Held>) => Array.filter(present, (h) => !isCarried(h)) }
}

/** The states by weight, heaviest first, the earlier first of two alike. */
const rankedBy = (weights: ReadonlyArray<number>, n: number): ReadonlyArray<number> =>
  Array.sort(
    Array.makeBy(n, (i) => i),
    Order.combine(Order.flip(Order.mapInput(Order.Number, (i: number) => weights[i] ?? 0)), Order.Number)
  )

/** Weights scaled to sum to one; none when they sum to nothing or are not finite. */
const normalized = (weights: ReadonlyArray<number>, n: number): ReadonlyArray<number> | undefined => {
  const ws = Array.map(Array.makeBy(n, (i) => weights[i] ?? 0), (w) => (globalThis.Number.isFinite(w) ? w : 0))
  const sum = Number.sumAll(ws)
  return sum > 0 ? Array.map(ws, (w) => w / sum) : undefined
}

/**
 * A text's guard: the written colours it blends from, by weight, and its floor, from each state's own contrast against
 * the fill under it there. None when none of its colours is written.
 */
const guardedOf = (
  present: ReadonlyArray<Held>,
  states: ReadonlyArray<Scene.Scene>,
  min: number,
  tokens: (k: string) => boolean
): Guarded | undefined => {
  const written = Array.filter(present, ([p]) => isLiteral(p.paint?.fill, tokens))
  if (written.length === 0) return undefined
  const ends = Array.flatMap(written, ([p, , i]) => {
    const marks = states[i]?.marks ?? []
    const bg = background(marks, marks.indexOf(p), tokens)
    return bg === undefined ? [] : [ratio(p.paint?.fill ?? "", bg)]
  })
  return { colours: Array.map(written, ([p, w]) => [p.paint?.fill ?? "", w] as const), floor: floorOf(min, ends) }
}

/** The blended marks of the states, in the union's drawing order, written into `out`. */
export const blendMarks = (
  out: Array<Mark>,
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options: BlendOptions
): void => {
  const tokens = (k: string) => Array.some(states, (s) => Record.has(s.palette, k))
  const key = keyOf(options.match)
  const lists = keyed(states, key)
  const ranked = rankedBy(weights, states.length)
  const texts = new Map<string, Guarded>()
  const next = namesFor(states)
  const draw = (m: Mark, held: ReadonlyArray<Held>) => {
    out.push(m)
    if (options.contrast !== undefined && m._tag === "Text") {
      const guarded = guardedOf(held, states, options.contrast.min, tokens)
      if (guarded !== undefined) texts.set(m.id, guarded)
    }
  }
  const presentAt = (k: string): Array<Held> => {
    const present: Array<Held> = []
    for (const [i, l] of lists.entries()) {
      const m = l.byKey.get(k)
      if (m !== undefined && (weights[i] ?? 0) !== 0) present.push([m, weights[i] ?? 0, i])
    }
    return present
  }
  const families = familiesOf(states, lists, key, presentAt)
  for (const k of unionOrder(lists, ranked)) {
    const present = families.uncarried(presentAt(k))
    const family = families.at(k, present)
    if (family !== undefined) {
      for (const [m, held] of crossfaded(family, options, tokens, next)) draw(m, held)
      continue
    }
    const m = blendKey(present, options, tokens)
    if (m !== undefined) draw(m, present)
  }
  if (options.contrast !== undefined && texts.size > 0) {
    const kept = guard(out, texts, options.contrast, tokens)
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
