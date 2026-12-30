/**
 * The one blend, of any number of scenes: `Morph.blend`'s, of states whose marks are keyed by id, and a transition's
 * (`Transition.ts`), of two whose pairs are its keys. Every mark of any state is drawn: its opacity is the sum of the
 * weights of the states that have it (times its own opacity there), so a mark one state lacks fades instead of popping
 * at a crossover; its geometry is the weighted mean across the states that have it, directly (never a scale that
 * distorts corners and strokes); shapes of different kinds or counts are brought to one outline first; transforms
 * blend in polar form; written colours blend in premultiplied OKLab. A key whose marks no blend turns into one
 * another (a text of other words, another picture, a dash, an effect, a gradient, a clip) is drawn once for each kind,
 * where the key stands, each at its own presence, its copies under names no mark has; blended again, a copy is a mark
 * of its own, fading where it was drawn. A group is drawn once, its transform, pose and opacity mixed across the states
 * that draw it (`groupSlots`).
 *
 * A blend runs every frame over scenes that stay the same, so it is made in two stages. The first reads the scenes
 * into a `Lineup`: each key's marks read by the engine (`engine.ts`), under the names they are drawn by. The second is
 * arithmetic over the lineup at the weights given. Plain.
 */
import * as Geometry from "@effect-diagram/scene/Geometry"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Array from "effect/Array"
import * as Equal from "effect/Equal"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Record from "effect/Record"
import {
  crossedAt,
  type Drawn,
  type Frame,
  frameOf,
  type FrameOptions,
  guardedAt,
  heldBy,
  markAt,
  placeOf,
  type Shaping,
  type Slot,
  slotsIn,
  weightsOf
} from "./engine.ts"
import { type Holding, holdingOf, type TransformOptions, transformsOf } from "./held.ts"
import { defined } from "./marks.ts"
import { meanAt, type Means, meansOf, mostOf } from "./mean.ts"
import { type Contrast, groundsOf, guard, type Guarded, namer, paintsOf } from "./paint.ts"
import { isNamed, keyOf, type Matching, type Splits, turnsInto } from "./pair.ts"
import { asCopy, asMain, type Held } from "./text.ts"

type Mark = Scene.Mark

// ── groups ───────────────────────────────────────────────────────────────────────────────────────────

// Each group the states draw is drawn once, as the heaviest of them that draws it draws it, but its transform, pose
// and opacity mixed across the states that draw it by their weights (turns unwrapped about the anchor's, as a mark's own),
// so a mark a group places moves through a blend as one its own transform places does, not all at once where the
// weights cross. A group one state alone draws is that state's: its marks fade with that state's weight, so the group
// does not fade as well.

/** One group across the states that draw it, heaviest first: the groups, and what holds them at any weights. */
interface GroupSlot {
  readonly groups: Array.NonEmptyReadonlyArray<Scene.Group>
  readonly states: ReadonlyArray<number>
  readonly held: Holding | undefined
  /** Their opacities; none where none of them gives one. */
  readonly fades: Means | undefined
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
      held: holdingOf(groups, groups[0], placeOf(drawnIn, anchor)),
      fades: Array.some(groups, (g) => g.opacity !== undefined)
        ? meansOf(Array.map(groups, (g) => [g.opacity ?? 1]))
        : undefined
    }
  })
}

/**
 * A group's transform, pose and opacity mixed across the states that draw it, by their weights. A curve past its end
 * moves the group on, and draws no more of it than that end does, as of a mark.
 */
const mixedGroup = (
  { fades, groups: [first, ...others], held, states }: GroupSlot,
  ws: ReadonlyArray<number>,
  options: TransformOptions
): Scene.Group => {
  const weights = Array.map(states, (i) => ws[i] ?? 0)
  if (others.length === 0 || !(Number.sumAll(weights) > 0)) return first
  const opacity = fades && (meanAt(fades, heldBy(states, { ws }))[0] ?? 1)
  return { ...first, ...held?.(weights, options), ...(opacity !== undefined && { opacity }) }
}

/** The options a blend reads, of two states or any number. */
export interface BlendOptions extends FrameOptions {
  readonly match?: Matching | undefined
  readonly splits?: Splits | undefined
  readonly resample?: number | undefined
  readonly contrast?: Contrast | undefined
  readonly pinnedPoses?: ReadonlyMap<string, Scene.Pose> | undefined
}

/** A state's marks by key, in its drawing order. */
type Keyed = ReadonlyMap<string, Mark>

/** Each state's marks by key, a key a state holds twice told apart by its count. */
const keyed = (states: ReadonlyArray<Scene.Scene>, key: (m: Mark) => string): ReadonlyArray<Keyed> =>
  Array.map(states, (s) => {
    const seen = new Map<string, number>()
    const out = new Map<string, Mark>()
    for (const m of s.marks) {
      const k = key(m)
      const n = seen.get(k) ?? 0
      seen.set(k, n + 1)
      out.set(n === 0 ? k : `${k}\u0001${n}`, m)
    }
    return out
  })

/**
 * Each state's marks by key, the splits read: the `whole` a state draws stands under the key of each piece that the
 * state does not draw itself, and no more under its own. So it turns into every piece, and they into it, among any
 * number of states. A piece has one whole in a state, the first that names it. Only what a state of `live` draws is a
 * piece, so a state alone is drawn as it is.
 */
const parted = (
  lists: ReadonlyArray<Keyed>,
  live: ReadonlyArray<number>,
  splits: Splits
): ReadonlyArray<Keyed> => {
  if (splits.length === 0) return lists
  const drawn = Array.flatMap(live, (i) => Array.fromIterable(lists[i] ?? []))
  const parts = Array.map(splits, ({ pieces, whole }) => ({
    keys: new Map(Array.filter(drawn, ([, m]) => isNamed(m, pieces))),
    whole
  }))
  return Array.map(lists, (list) => {
    const held = new Set(list.keys())
    const under = new Map<string, ReadonlyArray<string>>()
    for (const { keys, whole } of parts) {
      const found = Array.findFirst(list, ([, m]) => isNamed(m, [whole]))
      if (Option.isNone(found)) continue
      const [own, mark] = found.value
      const lacked = Array.flatMap(
        Array.fromIterable(keys),
        ([k, piece]) => !held.has(k) && turnsInto(mark, piece) ? [k] : []
      )
      if (lacked.length === 0) continue
      for (const k of lacked) held.add(k)
      // A whole that is one of its own pieces keeps its key.
      under.set(own, [...(under.get(own) ?? (keys.has(own) ? [own] : [])), ...lacked])
    }
    return new Map(
      Array.flatMap(Array.fromIterable(list), ([k, m]) => Array.map(under.get(k) ?? [k], (at) => [at, m] as const))
    )
  })
}

/** The union's keys in drawing order: the heaviest state's, each other's new keys after the key before them there. */
const unionOrder = (
  states: ReadonlyArray<Keyed>,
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
    for (const k of states[i]?.keys() ?? []) {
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

// ── lineups and frames ───────────────────────────────────────────────────────────────────────────────

/** A key's slot under the name its mark takes, and its copies'. */
interface Named {
  readonly slot: Slot
  readonly names: ReadonlyArray<string>
}

/** The states as one order of their weights draws them: each key's slot in drawing order, and the scene's own fields. */
interface Lineup {
  readonly states: ReadonlyArray<Scene.Scene>
  readonly live: ReadonlyArray<number>
  /** Whether it is a transition's (`Shaping.settled`). */
  readonly settled: boolean
  /** The heaviest state, with every state's palette and defs, a heavier's over a lighter's. */
  readonly top: Scene.Scene
  /**
   * Where a state's look has a finish, what each state is painted by: its finish, if it has one, and every palette, its
   * own over the rest. A frame takes the nearer state's, so a look goes over whole, half way.
   */
  readonly looks: ReadonlyArray<Pick<Scene.Scene, "finish" | "palette">> | undefined
  readonly keys: ReadonlyArray<Named>
  readonly groups: ReadonlyArray<GroupSlot>
  /** Their sizes, and their cameras at any weights: none where none of them has one. */
  readonly size: Means
  readonly camera: ((weights: ReadonlyArray<number>, options: TransformOptions) => Scene.Matrix) | undefined
}

/**
 * What each state is painted by (`Lineup.looks`). One that draws nothing, as what a drawing comes in from, has the look
 * of the first that does. A palette that has every colour is given as it is: a finish is read once for each palette.
 */
const looksOf = (states: ReadonlyArray<Scene.Scene>, palette: Scene.Scene["palette"]) => {
  const seen = Array.findFirst(states, (s) => s.marks.length > 0)
  return Array.map(states, (s) => {
    const own = s.marks.length > 0 ? s : Option.getOrElse(seen, () => s)
    const whole = Record.size(own.palette) === Record.size(palette)
    return defined({ palette: whole ? own.palette : { ...palette, ...own.palette }, finish: own.finish })
  })
}

/**
 * The lineup of some states' keys, `ranked` heaviest first, of which `live` are drawn. A mark takes its key's id, but
 * for one whose id a mark before it has, or another of the heaviest state's; that and each copy takes a name no mark
 * of any state has (`id~1`, `id~2` and on).
 */
export const lineUp = (
  states: ReadonlyArray<Scene.Scene>,
  keys: ReadonlyArray<ReadonlyArray<Held>>,
  ranked: ReadonlyArray<number>,
  live: ReadonlyArray<number>,
  options: Shaping
): Lineup => {
  const [heaviest = 0] = live
  const top = states[heaviest] ?? Scene.empty(0, 0)
  const lightest = Array.reverse(live)
  const palette = Array.reduce(lightest, {}, (p, i) => ({ ...p, ...states[i]?.palette }))
  // Reading names no mix, so what it would name them in is never read.
  const paints = paintsOf(states, palette, new Map())
  const grounds = options.guarded ? Array.map(states, (s) => groundsOf(s.marks, paints.isToken)) : []
  const finished = Array.some(live, (i) => states[i]?.finish !== undefined)
  const slots = slotsIn(keys, { states, ranked, options, paints, grounds, colours: new Map(), finished })
  const idsOf = (scenes: ReadonlyArray<Scene.Scene>) =>
    new Set(Array.flatMap(scenes, (s) => Array.map(s.marks, (m) => m.id)))
  const own = idsOf([top])
  const next = namer(idsOf(states))
  const drawn = new Set<string>()
  const cameras = Array.map(live, (i) => states[i]?.camera)
  const camera = transformsOf(Array.map(cameras, (m) => m ?? Geometry.ID))
  const about = placeOf(live, options.anchor)
  return {
    states,
    live,
    settled: options.settled,
    top: defined({
      ...top,
      palette,
      defs: mergeDefs(Array.map(lightest, (i) => states[i]?.defs)),
      finish: undefined
    }),
    looks: finished ? looksOf(states, palette) : undefined,
    keys: Array.map(slots, (slot) => {
      const { id } = slot.main
      const taken = drawn.has(id) || (own.has(id) && !slot.states.includes(heaviest))
      const name = taken ? next(id) : id
      drawn.add(name)
      return { slot, names: [name, ...Array.map(Array.drop(slot.kinds, 1), () => next(id))] }
    }),
    groups: groupSlots(states, live, options.anchor),
    size: meansOf(Array.map(live, (i) => [states[i]?.width ?? 0, states[i]?.height ?? 0])),
    camera: Array.some(cameras, (m) => m !== undefined)
      ? (weights, options) => camera(weights, options, about)
      : undefined
  }
}

/**
 * A key's kinds of mark (`crossedAt`), named. The one drawn most (the earlier of two alike) takes the key's name and
 * what its heaviest mark draws (`asMain`), so two kinds trade names only where they are drawn as much, in one colour
 * where their colours mix (`Slot.mixes`): what follows a mark by its id sees no jump. Each other is a copy that draws no
 * part (`asCopy`). In a transition (`settled`) the later mark's kind has the name throughout, and a copy draws the part
 * it drew.
 */
const crossfaded = (
  { names, slot }: Named,
  weights: ReadonlyArray<number>,
  frame: Frame,
  settled: boolean
): ReadonlyArray<Drawn> => {
  const { kinds, main } = slot
  const drawn = crossedAt(slot, weights, frame)
  const most = Order.mapInput(
    Order.Number,
    (j: number) => settled ? (kinds[j]?.main === main ? 1 : 0) : drawn[j]?.mark.paint?.opacity ?? 1
  )
  const ranks = Array.sort(Array.makeBy(drawn.length, (j) => j), Order.combine(Order.flip(most), Order.Number))
  return Array.map(drawn, (d, j) => {
    const r = ranks.indexOf(j)
    const id = names[r] ?? main.id
    return { ...d, mark: settled ? { ...d.mark, id } : r === 0 ? asMain(d.mark, id, main) : asCopy(d.mark, id) }
  })
}

/** How a lineup's frame is painted, and how far in a mark that enters a transition is, where that is its own. */
interface Drawing extends BlendOptions {
  readonly enter?: ((slot: Slot) => number | undefined) | undefined
}

/** A frame of a lineup at weights `ws`. */
export const frameAt = (
  { camera, groups, keys, live, looks, settled, size, states, top }: Lineup,
  ws: ReadonlyArray<number>,
  options: Drawing
): Scene.Scene => {
  const { enter, pinnedPoses } = options
  // A finish chooses its words' colours itself, by what they stand on.
  const contrast = looks === undefined ? options.contrast : undefined
  const mixes = new Map<string, Scene.Swatch>()
  const frame = frameOf(ws, options, paintsOf(states, top.palette, mixes))
  const texts = new Map<string, Guarded>()
  const marks: Array<Mark> = []
  for (const key of keys) {
    const { names: [id = ""], slot } = key
    const share = enter?.(slot)
    const weights = share === undefined ? weightsOf(slot, frame) : [share]
    // A pinned pose replaces the blended one, on every mark a key cross-fades too.
    const pose = pinnedPoses?.get(slot.main.part ?? slot.main.id) ?? pinnedPoses?.get(slot.main.id)
    // How much of a key is drawn: under 1, it fades, and the guard reads its text at its steady state.
    const draw = ({ mark, presence, slot, weights }: Drawn) => {
      marks.push(pose === undefined ? mark : { ...mark, pose })
      const guarded = contrast && Scene.isText(mark) ? guardedAt(slot, weights, contrast.min, frame.paints) : undefined
      if (guarded !== undefined) texts.set(mark.id, { ...guarded, presence })
    }
    if (slot.kinds.length > 0) Array.forEach(crossfaded(key, weights, frame, settled), draw)
    else {
      const m = markAt(slot, weights, frame)
      draw({ mark: m.id === id ? m : { ...m, id }, presence: Number.sumAll(weights), slot, weights })
    }
  }
  // The canvas holds its size between the states: only what is drawn runs past a curve's end.
  const [width = 0, height = 0] = meanAt(size, heldBy(live, { ws }))
  const guarded = contrast === undefined ? marks : guard(marks, texts, contrast, frame.paints)
  return {
    ...top,
    ...looks?.[mostOf(ws)],
    width,
    height,
    ...(mixes.size > 0 && { palette: { ...top.palette, ...Record.fromEntries(mixes) } }),
    marks: guarded,
    ...(groups.length > 0 && { groups: Array.map(groups, (g) => mixedGroup(g, ws, options)) }),
    ...(camera !== undefined && { camera: camera(Array.map(live, (i) => ws[i] ?? 0), options) })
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

// ── the lineups kept ─────────────────────────────────────────────────────────────────────────────────

/** A run of states: the lineups read of them, each by what it was asked by, and the runs that go on from them. */
interface Run {
  readonly lineups: Array<readonly [asked: Shaping, lineup: Lineup]>
  readonly next: WeakMap<Scene.Scene, Run>
}

/**
 * Runs by their states, scene by scene. Each step is weak, so a lineup goes with any one of its scenes and keeps none
 * of them: a drag lets go of the renders it has passed.
 */
const runs = /*#__PURE__*/ new WeakMap<Scene.Scene, Run>()

/** Mark arrays a blend has written into (`Morph.blendInto`): what a scene holding one draws may yet change. */
const buffers = /*#__PURE__*/ new WeakSet<ReadonlyArray<Mark>>()

/** How many lineups a run keeps, the oldest going first: two states have two, and a few more as an end is reached. */
const LINEUPS = 16

/** The run a list of states ends at; none when one of them may be drawn over, so nothing read of it can be kept. */
const runOf = (states: ReadonlyArray<Scene.Scene>): Run | undefined => {
  let at = runs
  let run: Run | undefined
  for (const s of states) {
    if (buffers.has(s.marks)) return undefined
    run = at.get(s)
    if (run === undefined) at.set(s, run = { lineups: [], next: new WeakMap() })
    at = run.next
  }
  return run
}

/**
 * Some states blended by weight: the lineup of their order read the first time it is asked for so. The marks are
 * written into `into`, a buffer its caller writes again, where one is given.
 */
export const blendScene = (
  states: ReadonlyArray<Scene.Scene>,
  weights: ReadonlyArray<number>,
  options: BlendOptions,
  into?: Array<Mark>
): Scene.Scene | undefined => {
  const ws = normalized(weights, states.length)
  if (ws === undefined) return states[0]
  if (into !== undefined) buffers.add(into)
  const { anchor, contrast, match, resample, splits = [] } = options
  const ranked = rankedBy(ws, states.length)
  const live = Array.filter(ranked, (i) => ws[i] !== 0)
  const asked = { anchor, resample, guarded: contrast !== undefined, settled: false, match, splits, ranked, live }
  const read = (): Lineup => {
    const lists = parted(keyed(states, keyOf(match)), live, splits)
    const keys = Array.map(
      unionOrder(lists, ranked),
      (k) =>
        Array.flatMap(lists, (list, i): ReadonlyArray<Held> => {
          const m = live.includes(i) ? list.get(k) : undefined
          return m === undefined ? [] : [[m, i]]
        })
    )
    const lineup = lineUp(states, keys, ranked, live, asked)
    if (run !== undefined && run.lineups.push([asked, lineup]) > LINEUPS) run.lineups.shift()
    return lineup
  }
  const run = runOf(states)
  const known = Array.findFirst(run?.lineups ?? [], ([by]) => Equal.equals(by, asked))
  const scene = frameAt(Option.match(known, { onNone: read, onSome: ([, lineup]) => lineup }), ws, options)
  if (into === undefined) return scene
  into.length = 0
  for (const m of scene.marks) into.push(m)
  return { ...scene, marks: into }
}
