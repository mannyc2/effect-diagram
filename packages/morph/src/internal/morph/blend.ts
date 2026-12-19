/**
 * The N-way blend over the union of keyed marks. Every mark of any state is drawn: its opacity is the sum of the
 * weights of the states that have it (times its own opacity there), so a mark one state lacks fades instead of popping
 * at a crossover; its geometry is the weighted mean across the states that have it, directly (never a scale that
 * distorts corners and strokes); shapes of different kinds or counts are brought to one outline first; transforms
 * blend in polar form; written colours blend in premultiplied OKLab. A text whose words or face differ across the
 * states is drawn once for each, laid in the box they mix to, each at its own presence, its copies under names no
 * mark has; blended again, a copy is a text of its own, fading where it was drawn (`text.ts`). A group is drawn once,
 * its transform and opacity mixed across the states that draw it (`groupsOf`).
 *
 * A blend runs every frame over scenes that stay the same, so it is made in two stages. The first reads the scenes
 * into a `BlendPlan`: marks keyed, and each key's read by the engine a transition's pairs are read by (`engine.ts`).
 * The second is arithmetic over the plan at the weights given. Plain.
 */
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import {
  apartOf,
  crossedAt,
  type Frame,
  frameOf,
  guardedAt,
  markAt,
  placeOf,
  type Reading,
  type Shaping,
  type Slot,
  slotsIn,
  weightsOf
} from "./engine.ts"
import { defined } from "./marks.ts"
import { type Apart, apart, blendApart, ID, type TransformOptions } from "./matrix.ts"
import { type Contrast, floorsOf, guard, type Guarded, namer, paintsOf, type Space } from "./paint.ts"
import { asCopy, asMain, type Held } from "./text.ts"

type Mark = Scene.Mark

// ── groups ───────────────────────────────────────────────────────────────────────────────────────────

// Each group the states draw is drawn once, as the heaviest of them that draws it draws it, but its transform and
// opacity mixed across the states that draw it by their weights (turns unwrapped about the anchor's, as a mark's own),
// so a mark a group places moves through a blend as one its own transform places does, not all at once where the
// weights cross. A group one state alone draws is that state's: its marks fade with that state's weight, so the group
// does not fade as well.

/** One group across the states that draw it, heaviest first: the groups, and their transforms taken apart (if any). */
interface GroupSlot {
  readonly groups: Array.NonEmptyReadonlyArray<Scene.Group>
  readonly states: ReadonlyArray<number>
  readonly anchor: number
  readonly apart: Apart | undefined
  readonly fades: boolean
}

/** The groups of the states `live` names (by weight, heaviest first), each once, in the order they first come. */
const groupSlots = (
  states: ReadonlyArray<Scene.Scene>,
  live: ReadonlyArray<number>,
  anchor: number | undefined
): ReadonlyArray<GroupSlot> => {
  const byId = new Map<string, Array.NonEmptyArray<readonly [Scene.Group, number]>>()
  for (const state of live) {
    for (const group of states[state]?.groups ?? []) {
      const held = byId.get(group.id)
      if (held === undefined) byId.set(group.id, [[defined(group), state]])
      else if (Array.every(held, ([, i]) => i !== state)) held.push([defined(group), state])
    }
  }
  return Array.map(Array.fromIterable(byId.values()), (held) => {
    const groups = Array.map(held, ([g]) => g)
    const drawnIn = Array.map(held, ([, i]) => i)
    return {
      groups,
      states: drawnIn,
      anchor: placeOf(drawnIn, anchor),
      apart: apartOf(groups),
      fades: Array.some(groups, (g) => g.opacity !== undefined)
    }
  })
}

/** A group's transform and opacity mixed across the states that draw it, by their weights. */
const mixedGroup = (slot: GroupSlot, ws: ReadonlyArray<number>, options: TransformOptions): Scene.Group => {
  const first = slot.groups[0]
  const weights = Array.map(slot.states, (i) => ws[i] ?? 0)
  const sum = Number.sumAll(weights)
  if (slot.groups.length < 2 || !(sum > 0)) return first
  return {
    ...first,
    ...(slot.apart !== undefined && {
      transform: blendApart(slot.apart, weights, options, slot.anchor)
    }),
    ...(slot.fades && {
      opacity: Array.reduce(slot.groups, 0, (s, g, j) => s + (g.opacity ?? 1) * (weights[j] ?? 0)) / sum
    })
  }
}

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

/**
 * One union key's mark (`markAt`), posed as it is held where its part or id is pinned.
 */
const blendKey = (
  slot: Slot,
  frame: Frame,
  weights: ReadonlyArray<number>,
  poses: BlendOptions["pinnedPoses"]
): Mark => {
  const m = markAt(slot, weights, frame)
  const pinned = poses?.get(m.part ?? m.id) ?? poses?.get(m.id)
  return pinned === undefined ? m : { ...m, pose: pinned }
}

/**
 * A key's texts that cross-fade (`crossedAt`), named: the one drawn most (the earlier of two alike) takes the key's id
 * and what its heaviest text draws (`asMain`); each other is a copy under a name no mark has (`next`), the more drawn
 * named first, so two kinds trade names only where they are drawn alike, in one box and one colour. Each is guarded as
 * the key's texts are, read at its steady state while its kind fades (the kind's presence, given with it).
 */
const crossfaded = (
  slot: Slot,
  weights: ReadonlyArray<number>,
  frame: Frame,
  next: (id: string) => string
): ReadonlyArray<readonly [Mark, number]> => {
  const { main } = slot
  const drawn = crossedAt(slot, weights, frame)
  const most = Order.combine(
    Order.flip(Order.mapInput(Order.Number, (j: number) => drawn[j]?.mark.paint?.opacity ?? 1)),
    Order.Number
  )
  const names = new Map<number, string>()
  for (const [r, j] of Array.sort(Array.makeBy(drawn.length, (j) => j), most).entries()) {
    names.set(j, r === 0 ? main.id : next(main.id))
  }
  return Array.map(drawn, ({ mark, presence }, j) => {
    const name = names.get(j) ?? main.id
    return [name === main.id ? asMain(mark, name, main) : asCopy(mark, name), presence] as const
  })
}

/**
 * The names copies take in one blend: `id~1`, `id~2` and on, each the first that no mark of any state has and no
 * copy has taken before it, so a blend from a blend that draws copies names its own past theirs.
 */
const namesFor = (states: ReadonlyArray<Scene.Scene>): (id: string) => string => {
  let next: ((id: string) => string) | undefined
  return (id) => (next ??= namer(new Set(Array.flatMap(states, (s) => Array.map(s.marks, (m) => m.id)))))(id)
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

// ── the plan ─────────────────────────────────────────────────────────────────────────────────────────

/** The options a plan is read by: the engine's, and how marks match; every other is read by the frame. */
interface Planning extends Shaping {
  readonly match: BlendOptions["match"]
}

/** The states as one order of their weights draws them: each key's slot in drawing order, and the scene's own fields. */
interface Lineup {
  readonly live: ReadonlyArray<number>
  readonly palette: Scene.Scene["palette"]
  readonly defs: Scene.Scene["defs"]
  readonly slots: ReadonlyArray<Slot>
  readonly groups: ReadonlyArray<GroupSlot>
  readonly camera: Apart | undefined
}

/** A blend's first stage: some states' marks by key, under some options, and each lineup asked of them so far. */
interface BlendPlan {
  readonly shaping: Planning
  readonly lists: ReturnType<typeof keyed>
  readonly lineups: Map<string, Lineup>
}

/** A run of states plans are kept for: those of the states so far, and the runs that go on from them. */
interface Run {
  readonly plans: Array<BlendPlan>
  readonly next: WeakMap<Scene.Scene, Run>
}

/**
 * Plans by their states, scene by scene. Each step is weak, so a plan goes with any one of its scenes and keeps none of
 * them: a drag lets go of the renders it has passed.
 */
const runs = /*#__PURE__*/ new WeakMap<Scene.Scene, Run>()

/** Mark arrays a blend has written into (`Morph.blendInto`): what a scene holding one draws may yet change. */
const buffers = /*#__PURE__*/ new WeakSet<ReadonlyArray<Mark>>()

/** How many plans a run of states keeps (one for each way its callers blend them), the oldest going first. */
const PLANS = 4

/** How many lineups a plan keeps: two states have two, and a few more as either end is reached. */
const LINEUPS = 8

const sameMatch = (a: BlendOptions["match"], b: BlendOptions["match"]): boolean =>
  a === b || (Array.isArray(a) && Array.isArray(b) && a.length === b.length && Array.every(a, (k, i) => k === b[i]))

const sameShaping = (a: Planning, b: Planning): boolean =>
  a.anchor === b.anchor && a.resample === b.resample && a.guarded === b.guarded && sameMatch(a.match, b.match)

/** The run a list of states ends at; none when one of them may be drawn over, so nothing read of it can be kept. */
const runOf = (states: ReadonlyArray<Scene.Scene>): Run | undefined => {
  let at = runs
  let run: Run | undefined
  for (const s of states) {
    if (buffers.has(s.marks)) return undefined
    run = at.get(s)
    if (run === undefined) at.set(s, run = { plans: [], next: new WeakMap() })
    at = run.next
  }
  return run
}

/** The plan of a blend of `states`, read the first time these states are blended so. */
const planOf = (states: ReadonlyArray<Scene.Scene>, shaping: Planning): BlendPlan => {
  const run = runOf(states)
  const known = run === undefined ? Option.none() : Array.findFirst(run.plans, (p) => sameShaping(p.shaping, shaping))
  if (Option.isSome(known)) return known.value
  const plan: BlendPlan = { shaping, lists: keyed(states, keyOf(shaping.match)), lineups: new Map() }
  if (run !== undefined && run.plans.push(plan) > PLANS) run.plans.shift()
  return plan
}

/** Every key's slot, in the union's drawing order: the marks of the live states that hold it. */
const slotsOf = (lists: BlendPlan["lists"], live: ReadonlyArray<number>, reading: Reading): ReadonlyArray<Slot> =>
  slotsIn(
    Array.map(unionOrder(lists, reading.ranked), (k) => {
      const present: Array<Held> = []
      for (const [i, l] of lists.entries()) {
        const m = l.byKey.get(k)
        if (m !== undefined && live.includes(i)) present.push([m, 0, i])
      }
      return present
    }),
    reading
  )

/** The plan's lineup for weights `ws`, which rank the states as `ranked`, read the first time it is asked for. */
const lineupOf = (
  plan: BlendPlan,
  states: ReadonlyArray<Scene.Scene>,
  ws: ReadonlyArray<number>,
  ranked: ReadonlyArray<number>
): Lineup => {
  const live = Array.filter(ranked, (i) => (ws[i] ?? 0) !== 0)
  const key = `${Array.join(Array.map(ranked, String), ",")}|${Array.join(Array.map(live, String), ",")}`
  const known = plan.lineups.get(key)
  if (known !== undefined) return known
  const lightest = Array.reverse(live)
  const palette = Array.reduce(lightest, {}, (p, i) => ({ ...p, ...states[i]?.palette }))
  const options = plan.shaping
  // Reading names no mix, so what it would name them in is never read.
  const reading: Reading = { states, ranked, options, paints: paintsOf(states, palette, new Map()), colours: new Map() }
  const lineup: Lineup = {
    live,
    palette,
    defs: mergeDefs(Array.map(lightest, (i) => states[i]?.defs)),
    slots: slotsOf(plan.lists, live, reading),
    groups: groupSlots(states, live, options.anchor),
    camera: Array.some(live, (i) => states[i]?.camera !== undefined)
      ? apart(Array.map(live, (i) => states[i]?.camera ?? ID))
      : undefined
  }
  if (plan.lineups.size >= LINEUPS) {
    for (const oldest of plan.lineups.keys()) {
      plan.lineups.delete(oldest)
      break
    }
  }
  plan.lineups.set(key, lineup)
  return lineup
}

/** The blended marks of a lineup, in the union's drawing order, written into `out`. */
const blendMarks = (
  out: Array<Mark>,
  slots: ReadonlyArray<Slot>,
  states: ReadonlyArray<Scene.Scene>,
  frame: Frame,
  { contrast, pinnedPoses }: BlendOptions
): void => {
  const texts = new Map<string, Guarded>()
  const next = namesFor(states)
  const drawn = new Set<string>()
  // A mark whose id one drawn before it has (two parts whose heavier marks share one) takes a name no mark has.
  const draw = (mark: Mark, slot: Slot, weights: ReadonlyArray<number>, presence: number) => {
    const m = drawn.has(mark.id) ? { ...mark, id: next(mark.id) } : mark
    drawn.add(m.id)
    out.push(m)
    if (contrast !== undefined && m._tag === "Text") {
      const guarded = guardedAt(slot, weights, floorsOf(contrast.min, slot.ends), frame.paints)
      if (guarded !== undefined) texts.set(m.id, { ...guarded, presence })
    }
  }
  for (const slot of slots) {
    const weights = weightsOf(slot, frame)
    // How much of a key is drawn: under 1, it fades, and the guard reads its text at its steady state.
    if (slot.kinds.length === 0) {
      draw(blendKey(slot, frame, weights, pinnedPoses), slot, weights, Number.sumAll(weights))
    } else for (const [m, presence] of crossfaded(slot, weights, frame, next)) draw(m, slot, weights, presence)
  }
  if (contrast !== undefined && texts.size > 0) {
    const kept = guard(out, texts, contrast, frame.paints)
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

/**
 * The scene fields of the blend: the heaviest state's, its size, camera and groups blended, palettes merged, with a
 * swatch for each mix of tokens its marks are painted with. Its marks are written into `into`, a buffer its caller
 * writes again, where one is given.
 */
export const blendScene = (
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options: BlendOptions,
  into?: Array<Mark>
): Scene.Scene | undefined => {
  const ws = normalized(weights, states.length)
  if (ws === undefined) return states[0]
  const ranked = rankedBy(ws, states.length)
  const top = states[ranked[0] ?? 0]
  if (top === undefined) return undefined
  const marks = into ?? []
  marks.length = 0
  if (into !== undefined) buffers.add(into)
  const { anchor, contrast, match, resample } = options
  const plan = planOf(states, { match, anchor, resample, guarded: contrast !== undefined, presence: true })
  const { camera, defs, groups, live, palette, slots } = lineupOf(plan, states, ws, ranked)
  const mean = (get: (s: Scene.Scene) => number) =>
    Array.reduce(live, 0, (sum, i) => sum + get(states[i] ?? top) * (ws[i] ?? 0))
  const mixes = new Map<string, Scene.Swatch>()
  blendMarks(marks, slots, states, frameOf(ws, options, paintsOf(states, palette, mixes)), options)
  return {
    ...defined(top),
    width: mean((s) => s.width),
    height: mean((s) => s.height),
    palette: mixes.size === 0 ? palette : { ...palette, ...Record.fromEntries(mixes) },
    marks,
    ...(defs !== undefined && { defs }),
    ...(groups.length > 0 && { groups: Array.map(groups, (g) => mixedGroup(g, ws, options)) }),
    ...(camera !== undefined && { camera: blendApart(camera, Array.map(live, (i) => ws[i] ?? 0), options) })
  }
}
