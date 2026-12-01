/**
 * Motion chosen the way a drag is: after dragology ("Declarative Dragging", Horowitz, Blinn and Heer), with a cue in
 * place of the pointer. A drag's spec names the states a part may reach and the engine draws each, reads where the
 * grabbed point lands and keeps the one nearest the pointer. Here a key of an act names the states a moment may take
 * (`Spec`), the goals the drawing must meet (`Goal`): a part touching a target, a point of a part at a point, parts in
 * view, a part a share of the room's height; and the engine draws each candidate, reads the goals off its marks and
 * keeps the one that meets them best. The author never computes a position.
 *
 * Every spec and goal is data, a Schema, so a score holds them and an agent writes them: a state is the one before it
 * changed by a JSON Patch, and a number to search for is a JSON pointer into it. An act is keys in time from its mark,
 * the moment its main key lands; the engine solves the main key first, from where the act before left the figure,
 * then the rest, each from where the act started or from its main key. Between two keys the state is a blend, eased,
 * with a bow on the way and a wobble after, which are the two things a key pose can't say: the path between and the
 * motion a landing leaves. A number passes through a key at speed unless the key asks it to stop: the user kept that
 * as the default on 2026-11-26, over a stop at every key unless it asks to pass, so a key that must stop says
 * `through: false`. `resolve` returns a plan, data, and the problems that stop it, each with a path into the
 * acts and a fix; `frame` reads the plan at a time and keeps nothing. What the engine remembers between resolves, a
 * vary's numbers, a closest's last winner and a whenFar's side, is plain data in `Memory`.
 *
 * @since 0.1.0
 */
import { Number as Num, Result, Schema } from "effect"
import * as Data from "../../drag/Data.ts"
import * as Drag from "../../drag/Drag.ts"
import * as Goals from "../../drag/Goal.ts"
import * as Pointer from "../../internal/drag/Pointer.ts"
import * as MotionSchema from "../../internal/picture/MotionSchema.ts"
import * as Schemas from "../../internal/score/Schemas.ts"
import { messageOf } from "../../internal/Thrown.ts"
import type { Picture } from "../../model/Mark.ts"
import * as Problem from "../../model/Problem.ts"
import * as Motion from "../../picture/Motion.ts"

// ---------------------------------------------------------------------------------------------- the algebra

/**
 * A number a constraint reads: the drag entry's `Drag.Term`, a number or the number a state has at a JSON pointer.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Term = Data.Term

/**
 * A number a constraint reads.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Term: Schema.Codec<Term> = Data.Term

/**
 * What a vary's numbers are held to: the drag entry's `Drag.Constraint`, as dragology's constraints.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Constraint = Data.Constraint

/**
 * What a vary's numbers are held to.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Constraint: Schema.Codec<Constraint> = Data.Constraint

/**
 * The states a moment may take: the drag entry's `Drag.Data`, a drag's spec as data. Here a vary searches until the
 * goals are met, a closest keeps whichever meets them best, and a whenFar's `gap` is how far it misses them.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Spec = Data.Data

/**
 * The states a moment may take.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Spec: Schema.Codec<Spec> = Data.Data

/**
 * What a goal reads in the drawing: the drag entry's `Goal.Target`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Target = Goals.Target

const TargetSchema = Schema.Union([Schema.String, Schemas.Box, Schemas.Point])

/**
 * What a moment's drawing must show: the drag entry's `Goal.Goal`, a part touching a target, a point of a part at a
 * point, parts in view or a part a share of the room's height, each with a weight.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Goal = Goals.Goal

/**
 * What a moment's drawing must show.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
const weight = Schema.optional(Schema.Finite.annotate({ description: "How much a pixel of this goal's miss counts against another's: 1 by default" }))

export const Goal: Schema.Codec<Goal> = Schema.Union([
  Schema.TaggedStruct("Touch", { part: Schema.String, on: TargetSchema, toward: Schema.optional(Schemas.Point), bite: Schema.optional(Schema.Finite), within: Schema.optional(Schema.Finite), weight }),
  Schema.TaggedStruct("Reach", { part: Schema.String, at: Schema.Union([Schema.String, Schemas.Point]), anchor: Schema.optional(Schemas.Point), within: Schema.optional(Schema.Finite), weight }),
  Schema.TaggedStruct("InView", { parts: Schema.Array(Schema.String), pad: Schema.optional(Schema.Finite), weight }),
  Schema.TaggedStruct("Share", { part: Schema.String, of: Schema.Finite, within: Schema.optional(Schema.Finite), weight })
]).annotate({ title: "Goal", description: "What a moment's drawing must show" })

/**
 * A key of an act: when, in milliseconds from the act's mark, the key at 0 being its main key; what its spec changes,
 * the state the act started from, its main key's (the default) or the key before's; the states it may take and the goals its drawing
 * must meet; how it arrives from the key before; a bow on the way in, the number at `path` moved by `by` at the
 * middle of the way and none at its ends, as a hop's height; and a wobble after it, the number at `path` moved by
 * `by` at `hz` times a second, dying away by `decay` a second, as a landing rocks.
 *
 * Every number the keys move keeps its speed across a key, as a camera's or a hand's path through a point does: it
 * leaves a key at the speed it came in, the speed a smooth curve through the keys either side has there, along the
 * context's own mix, so a zoom by its logarithm stays one. It comes to rest where it turns back or holds, and at the
 * act's ends. That is the default, which the user kept on 2026-11-26: a key that must stop says `through: false`,
 * and a key `through: true` passes what isn't a number at each side's mean speed too, where the moves into it and
 * out of it both move. A `contact` key is where something hits, so its speeds are its eases' own, a jump allowed: a
 * key with a Touch goal is one, and so are both ends of a key's `arc`, its take-off and its landing. A settle starts
 * from the speed the number had, and `breathe` is a moving hold: from the key on, the number at `path` moves by `by`
 * at `hz` times a second until the next act, so a figure that has stopped is never still.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Key = Readonly<{
  at: number
  base?: "from" | "main" | "before" | undefined
  spec: Spec
  goals?: ReadonlyArray<Goal> | undefined
  ease?: Motion.Easing | undefined
  arc?: Readonly<{ path: string; by: number }> | undefined
  settle?: Readonly<{ path: string; by: number; hz: number; decay: number }> | undefined
  through?: boolean | undefined
  contact?: boolean | undefined
  breathe?: Readonly<{ path: string; by: number; hz: number }> | undefined
}>

/**
 * A key of an act.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Key: Schema.Codec<Key> = Schema.Struct({
  at: Schema.Finite.annotate({ description: "Milliseconds from the act's mark; 0 is its main key" }),
  base: Schema.optional(Schema.Literals(["from", "main", "before"])),
  spec: Spec,
  goals: Schema.optional(Schema.Array(Goal)),
  ease: Schema.optional(MotionSchema.Easing),
  arc: Schema.optional(Schema.Struct({ path: Schema.String, by: Schema.Finite })),
  settle: Schema.optional(Schema.Struct({ path: Schema.String, by: Schema.Finite, hz: Schema.Finite, decay: Schema.Finite })),
  through: Schema.optional(Schema.Boolean.annotate({ description: "false: come to rest on this key; true: pass it at each side's mean speed, what isn't a number too; unset: keep the speed a smooth curve has here" })),
  contact: Schema.optional(Schema.Boolean.annotate({ description: "Something hits at this key, so its speeds are its eases' own; a key with a Touch goal is one" })),
  breathe: Schema.optional(Schema.Struct({ path: Schema.String, by: Schema.Finite, hz: Schema.Finite }).annotate({ description: "A moving hold: the number at path moves by `by` at `hz` from this key on" }))
}).annotate({ title: "Key", description: "A key of an act" })

/**
 * Goals held over a span of an act, between its keys as well as on them: the blend from key to key is read at each
 * sample, its state patched with what the sample says is there then (a camera's subject where it is at that moment),
 * and where a sample misses, a key passed through is put on it, its numbers at `vary` searched for the goals, at most
 * `most` of them, three where it doesn't say. A sample still missed after them is a problem. Keys and their blends
 * say where a motion is at moments; this says where it may go between them, the smallest path a key can't say.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Path = Readonly<{
  goals: ReadonlyArray<Goal>
  samples: ReadonlyArray<Readonly<{ at: number; patch: ReadonlyArray<Problem.Edit> }>>
  vary: Readonly<{ paths: ReadonlyArray<string>; low?: ReadonlyArray<number> | undefined; high?: ReadonlyArray<number> | undefined }>
  most?: number | undefined
}>

/**
 * Goals held over a span of an act.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Path: Schema.Codec<Path> = Schema.Struct({
  goals: Schema.Array(Goal),
  samples: Schema.Array(Schema.Struct({ at: Schema.Finite, patch: Schema.Array(Problem.Edit) })),
  vary: Schema.Struct({ paths: Schema.Array(Schema.String), low: Schema.optional(Schema.Array(Schema.Finite)), high: Schema.optional(Schema.Array(Schema.Finite)) }),
  most: Schema.optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)))
}).annotate({ title: "Path", description: "Goals held over a span of an act" })

/**
 * A number that follows another: the number at `path` moved by a spring that pulls it toward `by` times the speed, a
 * second, of the number at `of`, `hz` times a second, `damping` 0.3 where it doesn't say, and kept between `low` and
 * `high`. It lags the move it follows, swings on past where that move stops, and settles: a box's flaps lifting as it
 * falls and fluttering when it lands, its eyes trailing as it travels. Follow-through and overlap, without a key.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Follow = Readonly<{ path: string; of: string; by: number; hz: number; damping?: number | undefined; low?: number | undefined; high?: number | undefined }>

/**
 * A number that follows another.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Follow: Schema.Codec<Follow> = Schema.Struct({
  path: Schema.String,
  of: Schema.String,
  by: Schema.Finite.annotate({ description: "How far it is pulled for each unit a second the followed number moves" }),
  hz: Schema.Finite.check(Schema.isGreaterThan(0)),
  damping: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  low: Schema.optional(Schema.Finite),
  high: Schema.optional(Schema.Finite)
}).annotate({ title: "Follow", description: "A number moved by a spring that follows another number's speed" })

/**
 * An act: its name; its mark, the millisecond its main key lands on, as a word's; its keys in time order; how long
 * after its main key the next act may start, 200 milliseconds where it doesn't say, a touch held and its first bounce;
 * goals held between its keys (`paths`); numbers that follow others through it (`follow`); and a patch to the state it
 * starts from before any key is solved (`enter`), what it brings on as it starts: the things it touches, at rest until
 * its keys move them, and the marks with a life it leaves.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Act = Readonly<{ id: string; mark: number; keys: ReadonlyArray<Key>; hold?: number | undefined; paths?: ReadonlyArray<Path> | undefined; follow?: ReadonlyArray<Follow> | undefined; enter?: ReadonlyArray<Problem.Edit> | undefined }>

/**
 * An act.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Act: Schema.Codec<Act> = Schema.Struct({
  id: Schema.String,
  mark: Schema.Finite.annotate({ description: "The millisecond its main key lands on" }),
  keys: Schema.Array(Key),
  hold: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))),
  paths: Schema.optional(Schema.Array(Path)),
  follow: Schema.optional(Schema.Array(Follow)),
  enter: Schema.optional(Schema.Array(Problem.Edit))
}).annotate({ title: "Act", description: "Keys in time from a mark" })

/**
 * How long after an act's main key the next act may start, where the act doesn't say: its touch held and its first bounce.
 *
 * @stability unstable
 * @category constants
 * @since 0.1.0
 */
export const HOLD = 200

// ---------------------------------------------------------------------------------------------- the context

/**
 * What the engine knows of what it moves: where it starts, a pure draw from a state to a picture, the room the
 * picture is shown in, which `InView` and `Share` read, and how two states blend, every number of the two moved part
 * of the way where none is given.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Context<S> = Readonly<{
  start: S
  draw: (state: S) => Picture
  room: Readonly<{ width: number; height: number }>
  mix?: ((a: S, b: S, p: number) => S) | undefined
  /** Whether two states are apart, so a blend between them moves: any number of them differs, where none is given. */
  moves?: ((a: S, b: S) => boolean) | undefined
  /**
   * A pointer to a number of the state that every state the plan plays is set to its millisecond at, so a state says
   * when it is: a mark with a life, an accent or a shake, reads its age off it. None where it isn't given.
   */
  clock?: string | undefined
}>

/**
 * What the engine remembers between resolves: the drag entry's `Drag.Memory`, all plain data, keyed by where each spec
 * sits, in the slots a drag keeps: the numbers a vary settled on (`params`), a closest's last winner (`last`, with no
 * `locked`) and a whenFar's side (`near`). A drag that carries on from a moment reads them as its own.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Memory = Drag.Memory

/**
 * A goal read off a drawing: the drag entry's `Goal.Reading`.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Reading = Goals.Reading

/**
 * A moment solved: the state kept, each goal read off its drawing, how far past their limits the goals are missed in
 * all, the readings' errors in all, the branch of the spec it took, and how many drawings it took.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Solved<S> = Readonly<{ state: S; readings: ReadonlyArray<Reading>; miss: number; error: number; branch: string; tries: number }>

// ---------------------------------------------------------------------------------------------- reading a drawing

/**
 * The marks of a part, as the drag entry's `Goal.marksOf` reads them.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const marksOf = Goals.marksOf

/**
 * A mark's outline as drawn, as the drag entry's `Goal.outline` reads it.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const outline = Goals.outline

/**
 * The box a part is drawn in, as the drag entry's `Goal.boxOf` reads it.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const boxOf = Goals.boxOf

/**
 * Each goal read off a drawing, as the drag entry's `Goal.read` reads them.
 *
 * @stability unstable
 * @category getters
 * @since 0.1.0
 */
export const read = (goals: ReadonlyArray<Goal>, picture: Picture, room: Context<unknown>["room"]): ReadonlyArray<Reading> => Goals.read(goals, picture, room)

/**
 * Two states part of the way: every number moved from the first's toward the second's, and anything else the
 * first's until the way is done. A context's own `mix` stands in for it.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const lerp: <S>(a: S, b: S, p: number) => S = Pointer.lerp

// ---------------------------------------------------------------------------------------------- solving a moment

const tenth = (value: number): string => (Math.round(value * 10) / 10).toFixed(1)

/** Where a moment holds its spec: no part, since no pointer grabs one. */
const MIDDLE = { x: 0.5, y: 0.5 }

/**
 * One moment solved, on the drag engine: the spec made from `base` by `Drag.fromData`, each candidate drawn and its
 * goals read off the drawing by `Drag.solve` with no pointer, and the one that meets them best kept, with what the
 * engine remembers after, a drag's memory. A moment with no goals has nothing to read, so it isn't drawn. `where` is
 * where the spec sits: it prefixes each problem's path and each memory key. It never throws: a draw that throws and a
 * spec it can't make are problems.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const solve = <S>(spec: Spec, goals: ReadonlyArray<Goal>, context: Context<S>, base: S, memory: Memory = {}, where = ""): Readonly<{ solved: Solved<S>; memory: Memory; problems: ReadonlyArray<Problem.Problem> }> => {
  const made = Data.fromData(spec, base, where)
  const problems: Array<Problem.Problem> = made.problems.map((each) => ({ ...each, code: "seek-spec" }))
  let tries = 0
  // Each drawing counted, and a draw that throws a problem, once, and a drawing of nothing, which no goal is met on.
  const draw = (state: S): Picture => {
    tries++
    const drawn = Result.try(() => context.draw(state))
    if (Result.isSuccess(drawn)) return drawn.success
    if (!problems.some((each) => each.code === "seek-draw" && each.path === where))
      problems.push(Problem.make({ code: "seek-draw", path: where, what: `The draw threw on a candidate: ${messageOf(drawn.failure)}`, why: "A candidate the draw can't draw can't be read.", fix: "Keep the spec's states to ones the draw takes, as a vary's range does." }))
    return { width: context.room.width, height: context.room.height, marks: [] }
  }
  const found = Drag.solve(made.spec, { draw, part: "", anchor: MIDDLE, start: base, goals, room: context.room, mix: context.mix }, memory, { path: where })
  const solved: Solved<S> = { state: found.state, readings: found.readings, miss: found.miss, error: found.error, branch: found.branch, tries }
  return { solved, memory: found.memory, problems }
}

// ---------------------------------------------------------------------------------------------- an act in time

/**
 * A key as the plan holds it: its millisecond on the score's clock, the state solved, how it arrives, its bow and
 * its wobble, whether it comes to rest on its key or is a contact, and its goals as read.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Placed<S> = Readonly<{ ms: number; state: S; ease: Motion.Easing; arc?: Key["arc"]; settle?: Key["settle"]; breathe?: Key["breathe"]; pass: boolean; rest?: boolean | undefined; contact?: boolean | undefined; readings: ReadonlyArray<Reading>; branch: string }>

/**
 * An act as the plan holds it: its name, its mark, when it starts and ends, the millisecond its main key lands, how
 * long that is held, its keys solved, the numbers that follow others through it, and the context's clock.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Planned<S> = Readonly<{ id: string; mark: number; start: number; end: number; main: number; hold: number; keys: ReadonlyArray<Placed<S>>; follow?: ReadonlyArray<Follow> | undefined; clock?: string | undefined }>

/**
 * A plan: where it starts, each act solved in order, the problems that stop it, what the engine remembers, and how
 * many drawings the resolve took.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Plan<S> = Readonly<{ start: S; acts: ReadonlyArray<Planned<S>>; problems: ReadonlyArray<Problem.Problem>; memory: Memory; tries: number }>

/**
 * What a key's wobbles add to the number at `path` at `ms`: its settle, dying away, and its breath, a moving hold that
 * never does. Each starts from the speed the number had, its sine eased in over its first quarter turn, where a sine
 * alone would kick it at the key.
 */
const wobble = <S>(keys: ReadonlyArray<Placed<S>>, path: string, ms: number): number => {
  let by = 0
  for (const key of keys) {
    if (ms < key.ms) continue
    const since = (ms - key.ms) / 1000
    const { settle, breathe } = key
    if (settle?.path === path) by += settle.by * Math.exp(-settle.decay * since) * Math.sin(2 * Math.PI * settle.hz * since) * (1 - Math.exp(-4 * settle.hz * since))
    if (breathe?.path === path) by += breathe.by * Math.sin(2 * Math.PI * breathe.hz * since) * (1 - Math.exp(-4 * breathe.hz * since))
  }
  return by
}

const settled = <S>(state: S, keys: ReadonlyArray<Placed<S>>, ms: number): S => {
  const paths = new Set(keys.flatMap((key) => [key.settle?.path, key.breathe?.path].filter((path) => path !== undefined)))
  let out = state
  for (const path of paths) out = Pointer.nudged(out, path, (value) => value + wobble(keys, path, ms))
  return out
}

/** A blend's share at `p` that leaves at slope `m0` and arrives at slope `m1`: 0 comes to rest, 1 passes at the move's mean speed. */
const hermite = (m0: number, m1: number, p: number): number => -2 * p ** 3 + 3 * p ** 2 + m0 * (p ** 3 - 2 * p ** 2 + p) + m1 * (p ** 3 - p ** 2)

/**
 * The numbers an act's keys move, by pointer, each one's value at every key, and the speed it keeps through each key,
 * a millisecond: none at the act's ends or where it turns back or holds, the speed of a smooth curve through the keys
 * either side elsewhere (Fritsch and Butland's, which never overshoots a key), and at a contact, `undefined`: the
 * eases' own.
 */
type Carried = Readonly<{ paths: ReadonlyMap<string, number>; values: ReadonlyArray<ReadonlyArray<number>>; speeds: ReadonlyArray<ReadonlyArray<number | undefined>> }>

const carriedOf = new WeakMap<Planned<unknown>, Carried>()

const carried = <S>(act: Planned<S>): Carried => {
  const known = carriedOf.get(act)
  if (known !== undefined) return known
  const keys = act.keys
  const paths = (keys[0] === undefined ? [] : Pointer.numbers(keys[0].state)).filter((path) => {
    const values = keys.map((key) => Pointer.numberAt(key.state, path))
    return values.every(Number.isFinite) && values.some((value) => Math.abs(value - (values[0] ?? 0)) > 1e-9)
  })
  const values = keys.map((key) => paths.map((path) => Pointer.numberAt(key.state, path)))
  const speeds = keys.map((key, k) =>
    paths.map((_, j): number | undefined => {
      if (key.contact === true) return undefined
      const [before, after] = [keys[k - 1], keys[k + 1]]
      if (before === undefined || after === undefined || key.rest === true) return 0
      const [h0, h1] = [key.ms - before.ms, after.ms - key.ms]
      if (h0 < 1e-6 || h1 < 1e-6) return undefined
      const x = (at: number) => values[at]?.[j] ?? 0
      const [s0, s1] = [(x(k) - x(k - 1)) / h0, (x(k + 1) - x(k)) / h1]
      if (s0 * s1 <= 0) return 0
      const [w0, w1] = [2 * h1 + h0, h1 + 2 * h0]
      return (w0 + w1) / (w0 / s0 + w1 / s1)
    })
  )
  const out = { paths: new Map(paths.map((path, j) => [path, j])), values, speeds }
  carriedOf.set(act, out)
  return out
}

/** An ease's slope at an end of the way, as a share of the way over a share of the time, held within 3 either way. */
const slopeOf = (shareOf: (p: number) => number, end: 0 | 1): number => {
  const e = 1e-6
  const slope = end === 0 ? (shareOf(e) - shareOf(0)) / e : (shareOf(1) - shareOf(1 - e)) / e
  return Number.isFinite(slope) ? Num.clamp(slope, { minimum: -3, maximum: 3 }) : 0
}

/**
 * Where a moment falls on an act's keys: before them all, or the last key at or before it, the one after, and the
 * share of the way between.
 */
type Between<S> = Readonly<{ before: boolean; index: number; from: Placed<S>; to: Placed<S> | undefined; share: number; shareOf: (p: number) => number }>

const betweenOf = <S>(keys: ReadonlyArray<Placed<S>>, ms: number): Between<S> | undefined => {
  let index = 0
  let from = keys[0]
  if (from === undefined) return undefined
  const before = ms <= from.ms
  let to = before ? undefined : keys[1]
  while (to !== undefined && to.ms <= ms) {
    index++
    from = to
    to = keys[index + 1]
  }
  const [a, b] = [from, to]
  if (b === undefined) return { before, index, from: a, to: undefined, share: 0, shareOf: (p) => p }
  const shareOf = (p: number): number => (a.pass || b.pass ? hermite(a.pass ? 1 : 0, b.pass ? 1 : 0, p) : Motion.ease(b.ease, p))
  return { before, index, from: a, to: b, share: (ms - a.ms) / Math.max(1e-9, b.ms - a.ms), shareOf }
}

/**
 * How the mix moves each number an act carries along the way from key `index` to the next, worked out once: whether
 * in a line, as a blend of numbers does, and where not, as a camera's zoom by its logarithm, its slope over the share
 * at each end, so a speed a millisecond can be put as the share's.
 */
type Way = Readonly<{ curved: ReadonlyArray<boolean>; d0: ReadonlyArray<number>; d1: ReadonlyArray<number> }>

const waysOf = new WeakMap<Planned<unknown>, Readonly<{ mix: unknown; ways: Array<Way | undefined> }>>()

const wayOf = <S>(act: Planned<S>, index: number, mix: (a: S, b: S, p: number) => S): Way => {
  let known = waysOf.get(act)
  if (known === undefined || known.mix !== mix) {
    known = { mix, ways: [] }
    waysOf.set(act, known)
  }
  const cached = known.ways[index]
  if (cached !== undefined) return cached
  const { paths, values } = carried(act)
  const [a, b] = [act.keys[index], act.keys[index + 1]]
  const e = 1e-3
  const [half, early, late] = a === undefined || b === undefined ? [] : [0.5, e, 1 - e].map((p) => mix(a.state, b.state, p))
  const way = { curved: new Array<boolean>(paths.size), d0: new Array<number>(paths.size), d1: new Array<number>(paths.size) }
  for (const [path, j] of paths) {
    const [x0, x1] = [values[index]?.[j] ?? 0, values[index + 1]?.[j] ?? 0]
    const at = (state: S | undefined) => (state === undefined ? Number.NaN : Pointer.numberAt(state, path))
    way.curved[j] = Math.abs(at(half) - (x0 + x1) / 2) > 1e-9 * Math.max(1, Math.abs(x0), Math.abs(x1))
    way.d0[j] = (at(early) - x0) / e
    way.d1[j] = (x1 - at(late)) / e
  }
  known.ways[index] = way
  return way
}

/**
 * The number `j` an act carries, between key `index` and the next at `p`: the way's own ease, bent at each end by a
 * cubic so the number leaves and arrives at its speeds there, the keys staying where they were solved, so from rest
 * to rest the way is the ease the key asks for. Where the mix moves the number in a line it's that share of the
 * way; where not, the mix itself at that share, so a zoom by its logarithm stays one. A side that is a contact keeps
 * its ease's slope there; a way whose two sides are both contacts is `undefined`, the eased blend's. `mixedAt` is
 * the mix of the way's two keys at a share.
 */
const carriedOn = <S>(act: Planned<S>, at: Between<S>, j: number, path: string, way: Way, mixedAt: (share: number) => S): number | undefined => {
  const { values, speeds } = carried(act)
  const { index, from, to, share: p, shareOf } = at
  const [c0, c1] = [speeds[index]?.[j], speeds[index + 1]?.[j]]
  if (to === undefined || (c0 === undefined && c1 === undefined)) return undefined
  const span = to.ms - from.ms
  // Each end's slope over the share: the ease's own, and the one the number's speed asks for.
  const [e0, e1] = [slopeOf(shareOf, 0), slopeOf(shareOf, 1)]
  const asked = (c: number | undefined, d: number, own: number) => (c === undefined ? own : Math.abs(d) < 1e-12 ? 0 : Num.clamp((c * span) / d, { minimum: -3, maximum: 3 }))
  const [m0, m1] = [asked(c0, way.d0[j] ?? 0, e0), asked(c1, way.d1[j] ?? 0, e1)]
  const share = shareOf(p) + (m0 - e0) * (p ** 3 - 2 * p ** 2 + p) + (m1 - e1) * (p ** 3 - p ** 2)
  if (way.curved[j] === true) return Pointer.numberAt(mixedAt(share), path)
  const [x0, x1] = [values[index]?.[j] ?? 0, values[index + 1]?.[j] ?? 0]
  return x0 + (x1 - x0) * share
}

/** The mix of a way's two keys at a share, each share mixed once. */
const mixerOf = <S>(from: S, to: S, mix: (a: S, b: S, p: number) => S): ((share: number) => S) => {
  const mixed = new Map<number, S>()
  return (share) => {
    const known = mixed.get(share)
    if (known !== undefined) return known
    const fresh = mix(from, to, share)
    mixed.set(share, fresh)
    return fresh
  }
}

/** An act's state at a millisecond on its own keys, without what follows another number: the first key's before them and the last's after. */
const keyedAt = <S>(act: Planned<S>, ms: number, mix: (a: S, b: S, p: number) => S, none: S): S => {
  const at = betweenOf(act.keys, ms)
  // A planned act always has its main key: `none` is never shown.
  if (at === undefined) return none
  const { index, from, to, share, shareOf } = at
  if (at.before) return from.state
  if (to === undefined) return settled(from.state, act.keys, ms)
  const mixedAt = mixerOf(from.state, to.state, mix)
  let state = mixedAt(shareOf(share))
  const way = wayOf(act, index, mix)
  const set: Array<string> = []
  const values: Array<number> = []
  for (const [path, j] of carried(act).paths) {
    const value = carriedOn(act, at, j, path, way, mixedAt)
    if (value !== undefined && Number.isFinite(Pointer.numberAt(state, path))) {
      set.push(path)
      values.push(value)
    }
  }
  if (set.length > 0) state = Pointer.setNumbers(state, set, values) ?? state
  if (to.arc !== undefined) {
    const arc = to.arc
    state = Pointer.nudged(state, arc.path, (value) => value + arc.by * 4 * share * (1 - share))
  }
  return settled(state, act.keys.slice(0, index + 1), ms)
}

/** The number at `path` as `keyedAt` would give it, a whole state mixed only where the mix doesn't move it in a line. */
const numberOn = <S>(act: Planned<S>, path: string, ms: number, mix: (a: S, b: S, p: number) => S): number => {
  const at = betweenOf(act.keys, ms)
  if (at === undefined) return Number.NaN
  const { index, from, to, share, shareOf } = at
  const x0 = Pointer.numberAt(from.state, path)
  if (at.before) return x0
  if (to === undefined) return x0 + wobble(act.keys, path, ms)
  const j = carried(act).paths.get(path)
  const way = wayOf(act, index, mix)
  const mixedAt = mixerOf(from.state, to.state, mix)
  const carriedValue = j === undefined ? undefined : carriedOn(act, at, j, path, way, mixedAt)
  const blended = () => (j !== undefined && way.curved[j] === true ? Pointer.numberAt(mixedAt(shareOf(share)), path) : x0 + (Pointer.numberAt(to.state, path) - x0) * shareOf(share))
  let value = carriedValue ?? blended()
  if (to.arc?.path === path) value += to.arc.by * 4 * share * (1 - share)
  return value + wobble(act.keys.slice(0, index + 1), path, ms)
}

/** A follow's spring, stepped this many milliseconds at a time. */
const STEP = 1000 / 240

const followsOf = new WeakMap<Planned<unknown>, ReadonlyArray<ReadonlyArray<number>>>()

/**
 * Each of an act's follows stepped from its first key to two seconds past its last: a spring on the followed number,
 * pulled toward `by` times the speed, a second, of the number it follows, so it lags the move, swings on past where
 * the move stops, and settles. What it has moved by at each step.
 */
const follows = <S>(act: Planned<S>, mix: (a: S, b: S, p: number) => S): ReadonlyArray<ReadonlyArray<number>> => {
  const known = followsOf.get(act)
  if (known !== undefined) return known
  const [first, last] = [act.keys[0], act.keys[act.keys.length - 1]]
  const out = (act.follow ?? []).map((follow) => {
    if (first === undefined || last === undefined) return []
    const omega = 2 * Math.PI * follow.hz
    const damping = follow.damping ?? 0.3
    const dt = STEP / 1000
    const moved: Array<number> = []
    let [x, v] = [0, 0]
    let before = numberOn(act, follow.of, first.ms, mix)
    for (let ms = first.ms; ms <= last.ms + 2000; ms += STEP) {
      const now = numberOn(act, follow.of, ms + STEP, mix)
      const speed = (now - before) / dt
      before = now
      v += (omega * omega * ((Number.isFinite(speed) ? follow.by * speed : 0) - x) - 2 * damping * omega * v) * dt
      x += v * dt
      moved.push(x)
    }
    return moved
  })
  followsOf.set(act, out)
  return out
}

/** An act's state at a millisecond: its keys' state, each number that follows another moved by its spring and kept within its range, and the clock set. */
const actAt = <S>(act: Planned<S>, ms: number, mix: (a: S, b: S, p: number) => S, none: S): S => {
  let out = keyedAt(act, ms, mix, none)
  const first = act.keys[0]
  if (act.clock !== undefined) out = Pointer.setNumbers(out, [act.clock], [ms]) ?? out
  if (act.follow === undefined || first === undefined || ms <= first.ms) return out
  const tables = follows(act, mix)
  act.follow.forEach((follow, i) => {
    const table = tables[i] ?? []
    const at = (ms - first.ms) / STEP
    const k = Math.floor(at)
    const moved = k + 1 < table.length ? (table[k] ?? 0) + ((table[k + 1] ?? 0) - (table[k] ?? 0)) * (at - k) : 0
    out = Pointer.nudged(out, follow.path, (value) => Num.clamp(value + moved, { minimum: follow.low ?? -Infinity, maximum: follow.high ?? Infinity }))
  })
  return out
}

/**
 * A plan's state at a millisecond: the act that has started last, played on its keys, and the plan's start before
 * any. An act that starts in the last one's settle cuts it short there. It reads the plan and keeps nothing, so a
 * frame is the same however it is reached.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const frame = <S>(plan: Readonly<{ start: S; acts: ReadonlyArray<Planned<S>> }>, ms: number, mix: (a: S, b: S, p: number) => S = lerp): S => {
  let act: Planned<S> | undefined
  for (const each of plan.acts) if (each.start <= ms) act = each
  return act === undefined ? plan.start : actAt(act, ms, mix, plan.start)
}

const unmet = (act: Act, index: number, key: number, reading: Reading, at: number): Problem.Problem => {
  const spec = act.keys[key]?.spec
  const varies = spec !== undefined && spec._tag !== "Fixed"
  return Problem.make({
    code: "seek-unmet",
    path: `/${index}/keys/${key}/goals/${reading.goal}`,
    what: `${act.id}'s key at ${at} ms misses its goal: ${reading.what}, ${tenth(reading.error)} px against ${tenth(reading.within)}.`,
    why: "A goal is what the drawing must show; the engine kept the candidate that came nearest.",
    fix: varies ? "Widen the range its spec searches, add a candidate that reaches it, or move the target." : "Give the key a spec that varies, so the engine can search for the state that meets it."
  })
}

/**
 * Acts resolved in order, the plan they make and the problems that stop it. Each act starts where the plan has the
 * figure at its first key's time, so one that cuts the last short starts from where the eye is, changed by its
 * `enter`. Its main key, the key at 0, is solved first from there, then each other key from the act's start or from
 * the main key's state. A key before the one before it, an act with no main key, an act that starts before the one
 * before has touched and held, an enter that names a place the state doesn't have, a goal missed, a spec the engine
 * can't make and a draw that throws are each a problem with a path into the acts and a fix. It never throws. A key
 * with no goals isn't drawn, so a draw that would throw on it isn't one of them.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const resolve = <S>(acts: ReadonlyArray<Act>, context: Context<S>, memory: Memory = {}): Plan<S> => {
  const mix = context.mix ?? lerp
  const planned: Array<Planned<S>> = []
  const problems: Array<Problem.Problem> = []
  let remembered: Memory = memory
  let tries = 0
  acts.forEach((act, index) => {
    const order = act.keys.findIndex((key, at) => at > 0 && key.at < (act.keys[at - 1]?.at ?? -Infinity))
    const [early, prior] = [act.keys[order], act.keys[order - 1]]
    if (early !== undefined && prior !== undefined) {
      problems.push(Problem.make({ code: "seek-key-order", path: `/${index}/keys/${order}/at`, what: `${act.id}'s key ${order} is at ${early.at} ms, before the key before it at ${prior.at} ms.`, why: "An act's keys come one after another.", fix: "Put the keys in time order.", change: { op: "replace", path: `/${index}/keys/${order}/at`, value: prior.at } }))
      return
    }
    const mainIndex = act.keys.findIndex((key) => key.at === 0)
    const mainKey = act.keys[mainIndex]
    if (mainKey === undefined) {
      problems.push(Problem.make({ code: "seek-no-main", path: `/${index}/keys`, what: `${act.id} has no key at 0 ms, on its mark.`, why: "An act's main key lands on its mark, and the others are solved from it.", fix: "Give one key `at: 0`." }))
      return
    }
    const start = act.mark + (act.keys[0]?.at ?? 0)
    const before = planned[planned.length - 1]
    if (before !== undefined && start < before.main + before.hold - 1e-6) {
      const later = act.mark + (before.main + before.hold - start)
      problems.push(Problem.make({
        code: "seek-room",
        path: `/${index}/mark`,
        what: `${act.id} starts at ${Math.round(start)} ms, before ${before.id} has touched and held at ${Math.round(before.main + before.hold)} ms.`,
        why: "An act starts once the one before has landed and held, or it cuts that act's touch short.",
        fix: `Put its mark at ${Math.round(later)} ms or later, or the act before earlier.`,
        change: { op: "replace", path: `/${index}/mark`, value: Math.round(later) }
      }))
    }
    const left = frame({ start: context.start, acts: planned }, start, mix)
    const from = act.enter === undefined ? left : Pointer.patched(left, act.enter)
    if (from === undefined) {
      problems.push(Problem.make({ code: "seek-enter", path: `/${index}/enter`, what: `${act.id}'s enter names a place the state doesn't have.`, why: "An enter patches the state the act starts from.", fix: "Point each edit at a place the state has." }))
      return
    }
    const where = `/${index}/keys`
    const main = solve(mainKey.spec, mainKey.goals ?? [], context, from, remembered, `${where}/${mainIndex}`)
    remembered = main.memory
    tries += main.solved.tries
    problems.push(...main.problems)
    const keys: Array<Placed<S>> = []
    act.keys.forEach((key, at) => {
      const base = key.base === "from" ? from : key.base === "before" ? (keys[at - 1]?.state ?? from) : main.solved.state
      const solved = at === mainIndex ? main : solve(key.spec, key.goals ?? [], context, base, remembered, `${where}/${at}`)
      if (at !== mainIndex) {
        remembered = solved.memory
        tries += solved.solved.tries
        problems.push(...solved.problems)
      }
      for (const reading of solved.solved.readings) if (!reading.met) problems.push(unmet(act, index, at, reading, key.at))
      keys.push({
        ms: act.mark + key.at,
        state: solved.solved.state,
        ease: key.ease ?? "linear",
        ...(key.arc === undefined ? {} : { arc: key.arc }),
        ...(key.settle === undefined ? {} : { settle: key.settle }),
        ...(key.breathe === undefined ? {} : { breathe: key.breathe }),
        pass: false,
        ...(key.through === false ? { rest: true } : {}),
        contact: key.contact === true || (key.goals ?? []).some((goal) => goal._tag === "Touch") || key.arc !== undefined || act.keys[at + 1]?.arc !== undefined,
        readings: solved.solved.readings,
        branch: solved.solved.branch
      })
    })
    // A key passed through: one that asks, or one a path put in, where the moves either side of it both move.
    const moves = context.moves ?? Pointer.differs
    const passing = (list: ReadonlyArray<Placed<S>>, through: ReadonlyArray<boolean>): ReadonlyArray<Placed<S>> =>
      list.map((each, at) => {
        const [before, after] = [list[at - 1], list[at + 1]]
        return { ...each, pass: through[at] === true && before !== undefined && after !== undefined && moves(before.state, each.state) && moves(each.state, after.state) }
      })
    const end = act.mark + (act.keys[act.keys.length - 1]?.at ?? 0)
    let placed: ReadonlyArray<Placed<S>> = keys
    let through: ReadonlyArray<boolean> = act.keys.map((key) => key.through === true)
    const asPlanned = (): Planned<S> => ({ id: act.id, mark: act.mark, start, end, main: act.mark, hold: act.hold ?? HOLD, keys: passing(placed, through), ...(act.follow === undefined ? {} : { follow: act.follow }), ...(context.clock === undefined ? {} : { clock: context.clock }) })
    ;(act.paths ?? []).forEach((path, which) => {
      const where = `/${index}/paths/${which}`
      const worstOf = (): Readonly<{ ms: number; state: S; miss: number; readings: ReadonlyArray<Reading> }> | undefined => {
        const now = asPlanned()
        let worst: Readonly<{ ms: number; state: S; miss: number; readings: ReadonlyArray<Reading> }> | undefined
        for (const sample of path.samples) {
          const ms = act.mark + sample.at
          // A key's own moment is its goals' to meet; a path holds the blend between.
          if (placed.some((each) => Math.abs(each.ms - ms) < 1)) continue
          const state = Pointer.patched(actAt(now, ms, mix, from), sample.patch)
          if (state === undefined) continue
          const { readings, miss } = Goals.scoreOf(path.goals, context.draw(state), context.room)
          if (miss > 0 && (worst === undefined || miss > worst.miss)) worst = { ms, state, miss, readings }
        }
        return worst
      }
      for (let round = 0; round < (path.most ?? 3); round++) {
        const worst = worstOf()
        if (worst === undefined) break
        const vary: Spec = { _tag: "Vary", paths: path.vary.paths, ...(path.vary.low === undefined ? {} : { low: path.vary.low }), ...(path.vary.high === undefined ? {} : { high: path.vary.high }) }
        const via = solve(vary, path.goals, context, worst.state, remembered, `${where}/${round}`)
        remembered = via.memory
        tries += via.solved.tries
        problems.push(...via.problems)
        const at = placed.findIndex((each) => each.ms > worst.ms)
        const key: Placed<S> = { ms: worst.ms, state: via.solved.state, ease: "linear", pass: false, readings: via.solved.readings, branch: `${where}/via` }
        placed = at < 0 ? [...placed, key] : [...placed.slice(0, at), key, ...placed.slice(at)]
        through = at < 0 ? [...through, true] : [...through.slice(0, at), true, ...through.slice(at)]
      }
      const left = worstOf()
      if (left !== undefined)
        problems.push(
          Problem.make({
            code: "seek-path",
            path: where,
            what: `${act.id} misses a goal held over its span at ${Math.round(left.ms - act.mark)} ms: ${left.readings.filter((each) => !each.met).map((each) => each.what).join("; ")}.`,
            why: "A path's goals hold between the keys as well as on them; the keys put in for it didn't meet them there.",
            fix: "Give the path more keys to put in (`most`), a wider range to vary, or a key of the act's own near that moment."
          })
        )
    })
    planned.push(asPlanned())
  })
  return { start: context.start, acts: planned, problems, memory: remembered, tries }
}
