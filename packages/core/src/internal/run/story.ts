/**
 * `Story`'s implementation: building a story (each entry's model worked out as it is added, by its kind's rule),
 * drawing every entry in order (a scenario seeded from the base's drawing, a step from the one before), and compiling
 * the drawings into one `Motion.Timeline`.
 */
import * as Patch from "@effect-diagram/doc/Patch"
import * as Problem from "@effect-diagram/doc/Problem"
import * as Motion from "@effect-diagram/motion/Motion"
import * as Look from "@effect-diagram/scene/Look"
import type * as Solver from "@effect-diagram/scene/Solver"
import * as Units from "@effect-diagram/scene/Units"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import type * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import * as Inspectable from "effect/Inspectable"
import type * as Optic from "effect/Optic"
import * as Option from "effect/Option"
import { pipeArguments } from "effect/Pipeable"
import * as Predicate from "effect/Predicate"
import * as Result from "effect/Result"
import { isTooLarge } from "../kits/tags.ts"
import type { Diagram, Drawn } from "./diagramTypes.ts"
import { type DrawError, drawWith } from "./draw.ts"
import {
  type CompiledStory,
  type CompileOptions,
  type Entry,
  type EntryOptions,
  type Kind,
  type Story,
  TypeId
} from "./storyTypes.ts"

/** A story's rest between entries unless it is given one, in ms. */
export const HOLD = 600

/** How many entries are drawn at once, of those whose parents are drawn. */
const AT_ONCE = 4

/** The struct a story is: own fields only, so a copy or a spread keeps every member. */
class StoryImpl<M, E> extends Inspectable.Class implements Story<M, E> {
  readonly [TypeId]: TypeId = TypeId
  readonly diagram: Diagram<M, E>
  readonly entries: Array.NonEmptyReadonlyArray<Entry<M>>
  constructor(diagram: Diagram<M, E>, entries: Array.NonEmptyReadonlyArray<Entry<M>>) {
    super()
    this.diagram = diagram
    this.entries = entries
  }
  pipe() {
    // oxlint-disable-next-line prefer-rest-params -- Effect's pipeArguments reads the arguments object
    return pipeArguments(this, arguments)
  }
  toJSON(): unknown {
    return { _id: "Story", diagram: this.diagram.name, entries: Array.map(this.entries, (e) => `${e.kind}:${e.id}`) }
  }
}

const frozen = <M, E>(diagram: Diagram<M, E>, entries: Array.NonEmptyReadonlyArray<Entry<M>>): Story<M, E> =>
  Object.freeze(new StoryImpl(diagram, entries))

/** Whether a value is a story: it carries the story brand. Total: any value may be asked. */
export const isStory = (u: unknown): u is Story<unknown, unknown> =>
  Predicate.hasProperty(u, TypeId) && u[TypeId] === TypeId

/** A duration in ms, or none for one not given or not a finite length. */
export const msOf = (input: Duration.Input | undefined): number | undefined =>
  input === undefined ? undefined : Result.getOrUndefined(Units.millis(input, "offset"))

/** The problems a failed patch says. */
const problemsOf = (e: Problem.DiagramError): ReadonlyArray<Problem.Problem> =>
  isTooLarge(e.reason)
    ? [Problem.make("too-large", "", `the patch makes the model too large: ${e.reason.limit} past ${e.reason.max}`)]
    : e.reason.problems

/** A change as an entry is given one: a patch, or a function of the model it starts from. */
export type Change<M> = Patch.Patch | ((model: M) => M)

/** The model a change gives, and what went wrong: a patch that does not apply leaves `model` as it was. */
const changed = <M, E>(
  diagram: Diagram<M, E>,
  model: M,
  change: Change<M>
): { readonly model: M; readonly problems: ReadonlyArray<Problem.Problem> } =>
  Predicate.isFunction(change)
    ? { model: change(model), problems: [] }
    : Result.match(Patch.apply(diagram)(model, change), {
      onSuccess: (next) => ({ model: next, problems: [] }),
      onFailure: (e) => ({ model, problems: problemsOf(e) })
    })

const entryOf = <M>(
  id: string,
  kind: Kind,
  model: M,
  from: string | undefined,
  patch: Patch.Patch,
  problems: ReadonlyArray<Problem.Problem>,
  options: EntryOptions | undefined
): Entry<M> => ({
  id,
  kind,
  model,
  from,
  patch,
  look: options?.look,
  transition: options?.transition,
  holdMs: msOf(options?.hold),
  problems
})

/** A story of `diagram` starting from `base` (its id `base` unless given). */
export const make = <M, E>(diagram: Diagram<M, E>, base: M, options?: EntryOptions & { readonly id?: string }) =>
  frozen(diagram, [entryOf(options?.id ?? "base", "base", base, undefined, Patch.empty, [], options)])

/** The story's base entry: its first. */
const baseOf = <M, E>(self: Story<M, E>): Entry<M> => Array.headNonEmpty(self.entries)

/** The step a new step inherits from: the last step, or the base when there is none yet. */
const lastStep = <M, E>(self: Story<M, E>): Entry<M> =>
  Option.getOrElse(Array.findLast(self.entries, (e) => e.kind === "step"), () => baseOf(self))

const added = <M, E>(self: Story<M, E>, entry: Entry<M>): Story<M, E> =>
  frozen(self.diagram, [
    ...self.entries,
    Array.some(self.entries, (e) => e.id === entry.id)
      ? {
        ...entry,
        problems: [
          ...entry.problems,
          Problem.make(
            "duplicate-id",
            "",
            `the id "${entry.id}" is already an earlier entry's: Story.entry finds that one, and a label names each`
          )
        ]
      }
      : entry
  ])

/** An entry from `parent` by `change`, its patch diffed from the parent's model. */
const inherited = <M, E>(
  self: Story<M, E>,
  parent: Entry<M>,
  id: string,
  kind: Kind,
  change: Change<M>,
  options: EntryOptions | undefined
): Story<M, E> => {
  const next = changed(self.diagram, parent.model, change)
  const patch = Predicate.isFunction(change) ? self.diagram.differ.diff(parent.model, next.model) : change
  const refused = next.problems.length > 0
  const entry = entryOf(id, kind, next.model, parent.id, refused ? Patch.empty : patch, next.problems, options)
  return added(self, refused ? { ...entry, refused: patch } : entry)
}

/** A fresh board, inheriting nothing (D2's layer). */
export const layer = <M, E>(self: Story<M, E>, id: string, model: M, options?: EntryOptions): Story<M, E> =>
  added(self, entryOf(id, "layer", model, undefined, Patch.empty, [], options))

/** A variant of the base, inheriting from it only (D2's scenario). */
export const scenario = <M, E>(
  self: Story<M, E>,
  id: string,
  override: Change<M>,
  options?: EntryOptions
): Story<M, E> => inherited(self, baseOf(self), id, "scenario", override, options)

/** The next step, inheriting from the step before it (D2's step). */
export const step = <M, E>(
  self: Story<M, E>,
  id: string,
  change: Change<M>,
  options?: EntryOptions
): Story<M, E> => inherited(self, lastStep(self), id, "step", change, options)

/** The next step, a change of one part of the model the step before it holds. */
export const stepAt = <M, E, A>(
  self: Story<M, E>,
  id: string,
  optic: Optic.Optional<M, A>,
  f: (a: A) => A,
  options?: EntryOptions
): Story<M, E> => step(self, id, optic.modify(f), options)

/** An entry by id. */
export const entry = <M, E>(self: Story<M, E>, id: string): Option.Option<Entry<M>> =>
  Array.findFirst(self.entries, (e) => e.id === id)

/**
 * Every entry drawn, in the entries' order, in the look around the draw (`options.look`, else `Look.Current`) under
 * each entry's own override: a scenario's and a step's drawing start from the drawing of the entry it inherits from, so what it
 * leaves alone stays where it was.
 */
export const drawAll = <M, E>(
  self: Story<M, E>,
  options?: CompileOptions
): Effect.Effect<ReadonlyArray<Drawn<M>>, DrawError | Solver.LayoutError, Text.TextMetrics> =>
  Effect.gen(function*() {
    const look = options?.look ?? (yield* Look.Current)
    // Each entry with how many it inherits through, one added after the other: an entry's parent is a round before it.
    const depths = new Map<string, number>()
    const placed = Array.map(self.entries, (entry, index) => {
      const parent = entry.from === undefined ? undefined : depths.get(entry.from)
      const depth = parent === undefined ? 0 : parent + 1
      depths.set(entry.id, depth)
      return { entry, index, depth }
    })
    const rounds = Array.groupBy(placed, ({ depth }) => `${depth}`)
    const drawn = new Map<string, Drawn<M>>()
    const out = Array.map(self.entries, (): Option.Option<Drawn<M>> => Option.none())
    for (let depth = 0; rounds[`${depth}`] !== undefined; depth++) {
      yield* Effect.forEach(rounds[`${depth}`] ?? [], ({ entry, index }) => {
        const previous = entry.from === undefined ? undefined : drawn.get(entry.from)?.prepared
        const own = entry.look === undefined ? look : Look.merge(look, entry.look)
        return Effect.map(drawWith(self.diagram, entry.model, { ...options, look: own, previous }), (d) => {
          drawn.set(entry.id, d)
          out[index] = Option.some(d)
        })
      }, { concurrency: AT_ONCE, discard: true })
    }
    return Array.getSomes(out)
  })

/** The drawings on one timeline: a label at each entry's id, its scene moving in, then its rest. */
const timelineOf = <M>(
  entries: ReadonlyArray<Entry<M>>,
  drawn: ReadonlyArray<Drawn<M>>,
  hold: number
): Motion.Timeline =>
  Array.reduce(Array.zip(entries, drawn), Motion.empty, (tl, [e, d], i) => {
    const shown = Motion.add(
      Motion.label(tl, e.id),
      Motion.show(d.scene, i === 0 || e.transition === undefined ? {} : { transition: e.transition })
    )
    const rest = e.holdMs ?? hold
    return rest > 0 ? Motion.add(shown, Motion.hold(rest)) : shown
  })

const key = (p: Problem.Problem): string => `${p.code} ${p.at} ${p.message}`

/** Every entry drawn and the timeline that plays them, with what adding, drawing and the timeline's audit found. */
export const compile = <M, E>(
  self: Story<M, E>,
  options?: CompileOptions
): Effect.Effect<CompiledStory<M>, DrawError | Solver.LayoutError, Text.TextMetrics> =>
  Effect.map(drawAll(self, options), (drawn) => {
    const timeline = timelineOf(self.entries, drawn, msOf(options?.hold) ?? HOLD)
    const found: ReadonlyArray<Problem.Problem> = [
      ...Array.flatMap(self.entries, (e) => e.problems),
      ...Array.flatMap(drawn, (d) => d.problems)
    ]
    const problems = Array.dedupeWith(found, (a: Problem.Problem, b: Problem.Problem) => key(a) === key(b))
    return {
      ids: Array.map(self.entries, (e) => e.id),
      drawn,
      timeline,
      prepared: Array.map(drawn, (d) => d.prepared),
      scenes: Array.map(drawn, (d) => d.scene),
      problems,
      audit: Motion.audit(timeline, options?.minText === undefined ? {} : { minText: options.minText })
    }
  })
