/**
 * Transitions: two scenes and the way between them, seekable at any time. Marks pair by id, then by part, data key
 * (a text by its words) and data row, in the order `match` gives (and by nearness when it asks), with given splits
 * and merges first; each pair tweens along the curve (a spring's curve when `spring` is given), entering marks fade in
 * (staggered when asked) and leaving ones fade out, and the canvas moves from the one size to the other. Shapes morph
 * with every corner kept, windings matched and missing contours grown from a point; transforms and the camera move
 * in polar form; colours blend in premultiplied OKLab (OKLCH when asked), a palette token's as each palette reads it; a
 * text whose words change draws both in the box the two mix to. A transition is `Morph.between` at its share, over the
 * pairs its marks make: a change no blend makes (a dash, an effect, a gradient, a clip) cross-fades two copies. At and
 * after its end a transition is `to` itself.
 *
 * `reduced` is the form for `prefers-reduced-motion`: what stays put stays, and everything else cross-fades over a
 * short fade. Motion, drag and board all take these options.
 *
 * Both take a sink (`Observe.Sink`) last, when asked to tell how they paired marks: under `MATCH`, a `MatchStat` of
 * `morph` for each match that paired marks and for the marks left to enter and to leave; under `WIDE`, one wide event,
 * `morph/build`. A transition tells it once, as it is built; its frames tell nothing.
 *
 * @since 1.0.0
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Patch from "@effect-diagram/doc/Patch"
import * as Geometry from "@effect-diagram/scene/Geometry"
import type * as Scene from "@effect-diagram/scene/Scene"
import * as Units from "@effect-diagram/scene/Units"
import * as Visual from "@effect-diagram/scene/Visual"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import { dual } from "effect/Function"
import * as Inspectable from "effect/Inspectable"
import * as Number from "effect/Number"
import * as Pipeable from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Struct from "effect/Struct"
import * as Curve from "./Curve.ts"
import { type BlendOptions, frameAt, lineUp } from "./internal/morph/blend.ts"
import { clamp01, nonNeg } from "./internal/morph/curve.ts"
import { outlinesOf, type Slot } from "./internal/morph/engine.ts"
import { defined, refilled } from "./internal/morph/marks.ts"
import { namer } from "./internal/morph/paint.ts"
import { pair } from "./internal/morph/pair.ts"
import type { Held } from "./internal/morph/text.ts"
import type * as Morph from "./Morph.ts"

/** A transition's brand: an own string key every transition carries. `isTransition` checks it. */
export const TypeId = "~effect-diagram/morph/Transition" as const

/** The type of a transition's brand. */
export type TypeId = typeof TypeId

/** How a transition plays, shared by `Motion`, `Drag` and `Board`: its length, curve, stagger, and how marks blend. */
export interface TransitionOptions extends Morph.MorphOptions {
  /** Its length (a number is ms; 200 ms unless given). */
  readonly duration?: Duration.Input | undefined
  /** The curve every pair moves along (`ease-in-out` unless given; `spring` wins). */
  readonly curve?: Curve.Curve | Curve.CurveSpec | undefined
  /** A spring every pair moves along: its curve, which starts at its own velocity and lands exactly. */
  readonly spring?: Curve.SpringConfig | undefined
  /** The delay between successive entering marks. */
  readonly stagger?: Duration.Input | undefined
}

/** Two scenes and the way between them, seekable. Pipeable and inspectable. */
export interface Transition extends Pipeable.Pipeable, Inspectable.Inspectable {
  /** The transition's brand. */
  readonly [TypeId]: TypeId
  /** Where it starts (a prepared visual's scene at rest). */
  readonly from: Scene.Scene
  /** Where it ends (a prepared visual's scene at rest). */
  readonly to: Scene.Scene
  /** Its length, in ms. */
  readonly durationMs: number
  /** Its length. */
  readonly duration: Duration.Duration
  /** The scene at a time (a number is ms): `from` at or before 0, `to` at or after the end. */
  readonly at: (time: Duration.Input) => Scene.Scene
  /** The scene at `ms`: `at` for a hot loop, with nothing to parse. */
  readonly sample: (ms: number) => Scene.Scene
}

/** Whether a value is a transition. Total: any value may be asked. */
export const isTransition = (u: unknown): u is Transition => Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/** A transition's length (ms) when its options give none. */
const DURATION = 200
/** The cross-fade (ms) a reduced motion cuts with when its options give none. */
const FADE = 150

/** A transition's options, read once: its length, curve and stagger in ms, and how marks pair and blend. */
interface Plan extends BlendOptions {
  readonly durationMs: number
  readonly ease: (p: number) => number
  readonly staggerMs: number
}

/** A time an option gave, as ms at least 0, or `fallback`. */
const msOf = (input: Duration.Input | undefined, fallback: number): number =>
  input === undefined ? fallback : nonNeg(Units.millisUnsafe(input), fallback)

/** Options read once: length, curve and stagger in ms. */
const planOf = (o: TransitionOptions): Plan => {
  const durationMs = msOf(o.duration, DURATION)
  const { spring, curve = Curve.easeInOut } = o
  const along = spring !== undefined ? Curve.spring(spring) : Curve.isCurve(curve) ? curve : Curve.fromSpec(curve)
  return {
    ...o,
    contrast: o.contrast && { ...o.contrast },
    durationMs,
    ease: (x) => along.sample(x, durationMs),
    staggerMs: msOf(o.stagger, 0)
  }
}

/** The group of a name in a scene and each it sits in, innermost first, a loop cut where it closes. */
const chainIn = ({ groups = [] }: Scene.Scene) => {
  const byId = new Map(Array.map(groups, (g) => [g.id, g] as const))
  return (id: string | undefined): ReadonlyArray<Scene.Group> => {
    const chain: Array<Scene.Group> = []
    for (let g = byId.get(id ?? ""); g !== undefined && !chain.includes(g); g = byId.get(g.parent ?? "")) chain.push(g)
    return chain
  }
}

/** What a group does to what is in it, where it goes and how it is drawn: each default written out. */
const doesOf = (group: Scene.Group) => {
  const { parallax = 1, space = "world", transform = Geometry.ID } = group
  const { blend = "normal", effect = [], opacity = 1 } = group
  return {
    blend,
    clip: group.clip,
    effect: Array.ensure(effect),
    opacity,
    parallax,
    pose: group.pose,
    space,
    transform
  }
}

/** What a group does that changes nothing. */
const NOTHING = /*#__PURE__*/ doesOf({ id: "" })

/**
 * Whether the groups two marks are in, one of each scene, place and draw them alike: by what they do, whatever their
 * names.
 */
const groupedAlike = (from: Scene.Scene, to: Scene.Scene) => {
  const doneIn = (scene: Scene.Scene) => {
    const chain = chainIn(scene)
    return ({ group }: Scene.Mark) => Array.filter(Array.map(chain(group), doesOf), (at) => !Patch.same(at, NOTHING))
  }
  const was = doneIn(from)
  const now = doneIn(to)
  return (a: Scene.Mark, b: Scene.Mark): boolean => Patch.same(was(a), now(b))
}

/** What a transition moves of a group both scenes draw. All else of one is the later's from the first frame. */
const MOVES = ["opacity", "pose", "transform"] as const

/**
 * The earlier scene, with what leaves it in its groups as they were: each the later scene has otherwise is kept for it
 * under a name no group has (`g~1`). In the full form that is otherwise than a transition moves (`MOVES`), so a mark
 * goes with its group, and is not cut to a clip that only the later has. The reduced form (`soft`) moves none: it keeps
 * each for what leaves, and draws no other of the earlier's that the later has too.
 */
const groupsKept = (
  from: Scene.Scene,
  to: Scene.Scene,
  leaving: ReadonlyArray<Scene.Mark>,
  soft: boolean
): Scene.Scene => {
  const { groups = [] } = from
  if (groups.length === 0) return from
  const chain = chainIn(from)
  const theirs = new Map(Array.map(to.groups ?? [], (g) => [g.id, g] as const))
  const told = (g: Scene.Group) => (soft ? g : Struct.omit(g, MOVES))
  const differs = (g: Scene.Group) => {
    const later = theirs.get(g.id)
    return later !== undefined && !Patch.same(told(g), told(later))
  }
  const next = namer(new Set([...Array.map(groups, (g) => g.id), ...theirs.keys()]))
  const holding = new Set(Array.flatMap(leaving, (m) => chain(m.group)))
  const names = new Map(
    Array.flatMap(
      Array.fromIterable(holding),
      ({ id }) => Array.some(chain(id), differs) ? [[id, next(id)] as const] : []
    )
  )
  const named = (id: string | undefined) => names.get(id ?? "") ?? id
  const kept = Array.flatMap(groups, (g) => {
    const id = names.get(g.id)
    return id === undefined ? [] : [{ ...g, id, parent: named(g.parent) }]
  })
  const own = new Map(Array.map(leaving, (m) => [m, { ...m, group: named(m.group) }] as const))
  const drawn = soft ? Array.filter(groups, (g) => !theirs.has(g.id)) : groups
  return { ...from, groups: [...drawn, ...kept], marks: Array.map(from.marks, (m) => own.get(m) ?? m) }
}

/**
 * What a transition draws, in order, each with the mark it is in either scene: the later's marks as it has them, and one
 * that leaves right over the one it was drawn after, so that it fades where it was, in front of what it covered.
 */
const inOrder = (
  earlier: Scene.Scene,
  pairs: ReadonlyArray<readonly [Scene.Mark, ReadonlyArray<Scene.Mark>]>
): ReadonlyArray<ReadonlyArray<Held>> => {
  const places = new Map(Array.flatMap(pairs, ([, of], i) => Array.map(of, (a) => [a, i + 1] as const)))
  const leaves = Array.makeBy(pairs.length + 1, (): Array<ReadonlyArray<Held>> => [])
  let under = 0
  for (const m of earlier.marks) {
    const place = places.get(m)
    if (place === undefined) leaves[under]?.push([[m, 0]])
    else under = place
  }
  const kept = Array.map(
    pairs,
    ([m, of]): ReadonlyArray<ReadonlyArray<Held>> =>
      of.length === 0 ? [[[m, 1]]] : Array.map(of, (a) => [[a, 0], [m, 1]])
  )
  return Array.flatMap(leaves, (over, i) => [...(kept[i - 1] ?? []), ...over])
}

/** The earlier scene, each gradient and effect the later has otherwise under a name of its own (`~from`). */
const apartFrom = (from: Scene.Scene, to: Scene.Scene): Scene.Scene => {
  const clash = <D>(a: Readonly<Record<string, D>> = {}, b: Readonly<Record<string, D>> = {}) =>
    new Set(Array.filter(Record.keys(a), (k) => Record.has(b, k) && !Patch.same(a[k], b[k])))
  const fills = clash(from.defs?.fills, to.defs?.fills)
  const effects = clash(from.defs?.effects, to.defs?.effects)
  if (fills.size + effects.size === 0) return from
  const own = (names: ReadonlySet<string>) => (k: string) => (names.has(k) ? `${k}~from` : k)
  const named = (names: ReadonlySet<string>, k: string | undefined) => k && own(names)(k)
  const kept = own(effects)
  return defined({
    ...from,
    defs: from.defs && defined({
      fills: from.defs.fills && Record.mapKeys(from.defs.fills, own(fills)),
      effects: from.defs.effects && Record.mapKeys(from.defs.effects, kept)
    }),
    marks: Array.map(from.marks, (m) => ({
      ...refilled(m, (fill) => named(fills, fill)),
      paint: m.paint && {
        ...m.paint,
        fill: named(fills, m.paint.fill),
        stroke: named(fills, m.paint.stroke),
        effect: Predicate.isString(m.paint.effect)
          ? kept(m.paint.effect)
          : m.paint.effect && Array.map(m.paint.effect, kept)
      }
    }))
  })
}

/**
 * How far in each entering mark is at `t`, when marks enter staggered, each a step after the one before it: its own
 * share; none for any other mark, which the frame weighs.
 */
const entry = (entering: ReadonlyArray<Scene.Mark>, { durationMs, ease, staggerMs }: Plan) => {
  const n = entering.length
  const stagger = n > 1 && staggerMs * (n - 1) >= durationMs ? durationMs / n : staggerMs
  if (stagger === 0) return undefined
  const span = Math.max(1e-9, durationMs - stagger * Math.max(0, n - 1))
  const delays = new Map(Array.map(entering, (m, k) => [m, k * stagger]))
  return (t: number) => (slot: Slot): number | undefined => {
    const delay = slot.states.length === 1 && slot.states[0] === 1 ? delays.get(slot.main) : undefined
    return delay === undefined ? undefined : ease(clamp01((t - delay) / span))
  }
}

/**
 * The scene at any ms between two; with `fade` (ms), the reduced form's, over the fade or the whole transition when it
 * is shorter. The scenes are read once, as a lineup of the pairs their marks make, the later the heavier throughout; a
 * frame weighs it at `1 − p` and `p`. Given a sink that takes `MATCH` or `WIDE`, how it was built is told once it is.
 */
const sampleOf = (
  from: Scene.Scene,
  to: Scene.Scene,
  options: TransitionOptions,
  fade?: number,
  sink?: Observe.Sink
): (ms: number) => Scene.Scene => {
  const watched = sink !== undefined && (sink.mask & (Observe.MATCH | Observe.WIDE)) !== 0 ? sink : undefined
  const now = watched === undefined ? () => 0 : Observe.clockOf(watched)
  const start = now()
  const full = planOf(options)
  const soft = fade !== undefined
  const plan = soft ? { ...full, durationMs: Math.min(fade, full.durationMs), ease: clamp01 } : full
  const { anchor = 0, contrast, durationMs, resample } = plan
  const apart = apartFrom(from, to)
  const grouped = soft ? groupedAlike(from, to) : undefined
  const { leaving, matched, sources } = pair(apart.marks, to.marks, plan, grouped, watched)
  const earlier = groupsKept(apart, to, leaving, soft)
  const pairs = Array.zip(to.marks, sources)
  const entering = Array.flatMap(pairs, ([m, of]) => (of.length === 0 ? [m] : []))
  const reading = { anchor, resample, guarded: contrast !== undefined, settled: true }
  const lineup = lineUp([earlier, to], inOrder(earlier, pairs), [1, 0], [1, 0], reading)
  const enterAt = entry(entering, plan)
  if (watched !== undefined && (watched.mask & Observe.WIDE) !== 0) {
    const fields = {
      form: soft ? "reduced" : "full",
      from: from.marks.length,
      to: to.marks.length,
      paired: Number.sumAll(Record.values(matched)),
      entering: entering.length,
      leaving: leaving.length,
      durationMs: full.durationMs,
      ...(soft && { fadeMs: durationMs }),
      ...matched,
      ...outlinesOf(Array.map(lineup.keys, ({ slot }) => slot))
    }
    watched.emit({ _tag: "WideEvent", unit: "morph/build", ms: now() - start, ok: true, fields })
  }
  return (t) => {
    if (!(t < durationMs)) return to
    if (t <= 0) return from
    const p = plan.ease(t / durationMs)
    return frameAt(lineup, [1 - p, p], { ...plan, enter: enterAt?.(t) })
  }
}

const sceneOf = (s: Scene.Scene | Visual.PreparedVisual): Scene.Scene => (Visual.isPreparedVisual(s) ? s.scene : s)

/** A transition as this module makes it, with the options it was made from, for its reduced form. */
class TransitionImpl extends Inspectable.Class implements Transition {
  readonly [TypeId]: TypeId = TypeId
  readonly from: Scene.Scene
  readonly to: Scene.Scene
  readonly options: TransitionOptions
  readonly durationMs: number
  readonly duration: Duration.Duration
  readonly sample: (ms: number) => Scene.Scene
  constructor(from: Scene.Scene, to: Scene.Scene, options: TransitionOptions, fade?: number, sink?: Observe.Sink) {
    super()
    this.from = from
    this.to = to
    this.options = options
    this.durationMs = msOf(options.duration, DURATION)
    this.duration = Duration.millis(this.durationMs)
    this.sample = sampleOf(from, to, options, fade, sink)
  }
  readonly at = (time: Duration.Input) => this.sample(Units.millisUnsafe(time, "offset"))
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return Pipeable.pipeArguments(this, arguments)
  }
  toJSON() {
    return { _id: "Transition", durationMs: this.durationMs }
  }
}

/** Whether a transition has the options it was made from: one made here, or a copy of one. */
const isMade = (t: Transition): t is TransitionImpl =>
  Predicate.hasProperty(t, "options") && Predicate.isObject(t.options)

/**
 * A transition between two scenes or prepared visuals. Given `sink`, how its marks paired is told as it is built
 * (`MATCH`, `WIDE`).
 */
export const between = (
  from: Scene.Scene | Visual.PreparedVisual,
  to: Scene.Scene | Visual.PreparedVisual,
  options?: TransitionOptions,
  sink?: Observe.Sink
): Transition => new TransitionImpl(sceneOf(from), sceneOf(to), options ?? {}, undefined, sink)

/**
 * A transition's form for `prefers-reduced-motion`: marks that stay where they stood and draw alike, in groups that do,
 * stay, everything else cross-fades evenly over `fade` (150 ms unless given, the whole transition when it is shorter),
 * keeping how its marks pair, the poses pinned in it and its texts' contrast. Its length is the transition's. Subject
 * first, or piped. Given `sink`, how its marks paired is told as it is built (`MATCH`, `WIDE`).
 */
export const reduced: {
  (options?: { readonly fade?: Duration.Input | undefined }, sink?: Observe.Sink): (self: Transition) => Transition
  (self: Transition, options?: { readonly fade?: Duration.Input | undefined }, sink?: Observe.Sink): Transition
} = /*#__PURE__*/ dual(
  (args) => isTransition(args[0]),
  (self: Transition, options?: { readonly fade?: Duration.Input | undefined }, sink?: Observe.Sink): Transition => {
    const { contrast, match, pinnedPoses, splits }: TransitionOptions = isMade(self) ? self.options : {}
    const kept = { contrast, match, pinnedPoses, splits, duration: self.durationMs }
    return new TransitionImpl(self.from, self.to, kept, msOf(options?.fade, FADE), sink)
  }
)
