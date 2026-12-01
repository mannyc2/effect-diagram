/**
 * A drag's spec as data, which a score holds and an agent writes: the states a drag or a moment may take, with no
 * function in them. A state is the one before it changed by a JSON Patch, a number to search for is a JSON pointer into
 * it, and a constraint is terms at pointers. `fromData` makes the spec Drag runs from it and the state it starts from,
 * its closures made there. A spec over optics stays the closure form `vary` makes, which no score holds.
 *
 * @since 0.1.0
 */
import { Match, Schema } from "effect"
import * as Pointer from "../internal/drag/Pointer.ts"
import * as Problem from "../model/Problem.ts"
import * as Drag from "./Drag.ts"

/**
 * A number a constraint reads: a number, or the number a state has at a JSON pointer.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Term = number | Readonly<{ path: string }>

/**
 * A number a constraint reads.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Term: Schema.Codec<Term> = Schema.Union([Schema.Finite, Schema.Struct({ path: Schema.String.annotate({ description: "A JSON pointer into the state, such as /place/x" }) })])

/**
 * What a vary's numbers are held to, as Drag's `lessThan`, `moreThan`, `equal`, `inOrder` and `and` hold them: `a` at or
 * under `b`, at or over it, the same as it, each term at or over the one before it, or all of several.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Constraint =
  | Readonly<{ _tag: "LessThan"; a: Term; b: Term }>
  | Readonly<{ _tag: "MoreThan"; a: Term; b: Term }>
  | Readonly<{ _tag: "Equal"; a: Term; b: Term }>
  | Readonly<{ _tag: "InOrder"; terms: ReadonlyArray<Term> }>
  | Readonly<{ _tag: "And"; all: ReadonlyArray<Constraint> }>

/**
 * What a vary's numbers are held to.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Constraint: Schema.Codec<Constraint> = Schema.Union([
  Schema.TaggedStruct("LessThan", { a: Term, b: Term }),
  Schema.TaggedStruct("MoreThan", { a: Term, b: Term }),
  Schema.TaggedStruct("Equal", { a: Term, b: Term }),
  Schema.TaggedStruct("InOrder", { terms: Schema.Array(Term) }),
  Schema.TaggedStruct("And", { all: Schema.Array(Schema.suspend((): Schema.Codec<Constraint> => Constraint)) })
]).annotate({ title: "Constraint", description: "What a vary's numbers are held to" })

/**
 * The states a drag or a moment may take, as data: one state, the one before changed by a patch (`Fixed`); the numbers
 * at some JSON pointers searched, from `start` where it says, each in its range and held to a constraint (`Vary`);
 * whichever of several leaves the least gap, the last winner kept until another is `stickiness` better (`Closest`); a
 * blend of several by fixed weights (`Between`); one while its gap is no more than `gap`, and the other past that until
 * it is back within half of it (`WhenFar`); and every state of a spec changed by a patch before it's drawn (`During`).
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Data =
  | Readonly<{ _tag: "Fixed"; patch: ReadonlyArray<Problem.Edit> }>
  | Readonly<{ _tag: "Vary"; paths: ReadonlyArray<string>; start?: ReadonlyArray<number | null> | undefined; low?: ReadonlyArray<number> | undefined; high?: ReadonlyArray<number> | undefined; constraint?: Constraint | undefined }>
  | Readonly<{ _tag: "Closest"; specs: ReadonlyArray<Data>; stickiness?: number | undefined }>
  | Readonly<{ _tag: "Between"; specs: ReadonlyArray<Data>; weights: ReadonlyArray<number> }>
  | Readonly<{ _tag: "WhenFar"; near: Data; far: Data; gap: number }>
  | Readonly<{ _tag: "During"; spec: Data; patch: ReadonlyArray<Problem.Edit> }>

const specs = Schema.Array(Schema.suspend((): Schema.Codec<Data> => Data))
const one = Schema.suspend((): Schema.Codec<Data> => Data)
const Patch = Schema.Array(Problem.Edit).annotate({ description: "JSON Patch operations on the state" })

/**
 * The states a drag or a moment may take, as data.
 *
 * @stability unstable
 * @category schemas
 * @since 0.1.0
 */
export const Data: Schema.Codec<Data> = Schema.Union([
  Schema.TaggedStruct("Fixed", { patch: Patch }),
  Schema.TaggedStruct("Vary", {
    paths: Schema.Array(Schema.String).annotate({ description: "JSON pointers to the numbers searched" }),
    start: Schema.optional(Schema.Array(Schema.NullOr(Schema.Finite)).annotate({ description: "Where the search starts, each number or null for the state's own" })),
    low: Schema.optional(Schema.Array(Schema.Finite)),
    high: Schema.optional(Schema.Array(Schema.Finite)),
    constraint: Schema.optional(Constraint)
  }),
  Schema.TaggedStruct("Closest", { specs, stickiness: Schema.optional(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))) }),
  Schema.TaggedStruct("Between", { specs, weights: Schema.Array(Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0))) }),
  Schema.TaggedStruct("WhenFar", { near: one, far: one, gap: Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0)) }),
  Schema.TaggedStruct("During", { spec: one, patch: Patch })
]).annotate({ title: "Spec", description: "The states a drag or a moment may take" })

/** A constraint's numbers in a state, each kept at zero or under, as Drag's constraints give them. */
const termsOf = (constraint: Constraint, state: unknown): ReadonlyArray<number> => {
  const value = (term: Term): number => (typeof term === "number" ? term : Pointer.numberAt(state, term.path))
  return Match.valueTags(constraint, {
    LessThan: ({ a, b }) => Drag.lessThan(value(a), value(b)),
    MoreThan: ({ a, b }) => Drag.moreThan(value(a), value(b)),
    Equal: ({ a, b }) => Drag.equal(value(a), value(b)),
    InOrder: ({ terms }) => Drag.inOrder(terms.map(value)),
    And: ({ all }) => all.flatMap((each) => termsOf(each, state))
  })
}

/**
 * A data spec made into the spec Drag runs, and the problems in it. Where a part can't be made, as a patch of a place
 * the state doesn't have, the part reaches nothing and a problem says where, by `where` and the part's place in the
 * spec, with a fix.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Made<S> = Readonly<{ spec: Drag.Piped<S>; problems: ReadonlyArray<Problem.Problem> }>

/**
 * The spec Drag runs from a data spec and the state it starts from: a fixed state patched, a vary over the numbers at
 * its pointers, held to its range and its constraint, and a during's patch put on every state under it before it's
 * drawn, so a vary searches with it on. A between of weights blends its states by the context's `mix`. Problems
 * name the place in the spec, after `where`, with the code `drag-data`.
 *
 * @stability unstable
 * @category combinators
 * @since 0.1.0
 */
export const fromData = <S>(data: Data, base: S, where = ""): Made<S> => {
  const problems: Array<Problem.Problem> = []
  const problem = (path: string, what: string, fix: string): Drag.Piped<S> => {
    problems.push(Problem.make({ code: "drag-data", path, what, why: "The engine can't make the states this spec names.", fix }))
    return Drag.closest<S>([])
  }
  const make = (node: Data, path: string, after: (state: S) => S): Drag.Piped<S> =>
    Match.valueTags(node, {
      Fixed: ({ patch }) => {
        const state = Pointer.patched(base, patch)
        return state === undefined ? problem(`${path}/patch`, "A fixed state's patch names a place the state doesn't have.", "Point each edit at a place the state has.") : Drag.fixed(after(state))
      },
      Vary: (vary) => {
        const count = vary.paths.length
        const own = vary.paths.map((each) => Pointer.numberAt(base, each))
        if (own.some((each) => !Number.isFinite(each)) || (vary.low !== undefined && vary.low.length !== count) || (vary.high !== undefined && vary.high.length !== count))
          return problem(`${path}/paths`, "A vary names a place that holds no number, or a range of another length than its paths.", "Point each path at a number of the state, with one low and one high for each.")
        if (vary.start !== undefined && vary.start.length !== count) return problem(`${path}/start`, "A vary starts from a list of another length than its paths.", "Give one starting number for each path.")
        const start = vary.start === undefined ? own : vary.start.map((each, index) => each ?? own[index] ?? 0)
        const bounded = (values: ReadonlyArray<number> | undefined) => (values ?? []).flatMap((value, index) => (Number.isFinite(value) ? [{ value, path: vary.paths[index] ?? "" }] : []))
        const [low, high] = [bounded(vary.low), bounded(vary.high)]
        const constraint = vary.constraint
        return Drag.varyWith(start, (params) => after(Pointer.setNumbers(base, vary.paths, params) ?? base), {
          label: vary.paths.join(", "),
          ...(low.length + high.length === 0 && constraint === undefined
            ? {}
            : {
              constraint: (state: S) => [
                ...low.flatMap(({ value, path: at }) => Drag.moreThan(Pointer.numberAt(state, at), value)),
                ...high.flatMap(({ value, path: at }) => Drag.lessThan(Pointer.numberAt(state, at), value)),
                ...(constraint === undefined ? [] : termsOf(constraint, state))
              ]
            })
        })
      },
      Closest: ({ specs, stickiness }) =>
        specs.length === 0
          ? problem(`${path}/specs`, "A closest has nothing to choose from.", "Give it a spec or more.")
          : Drag.closest(specs.map((child, index) => make(child, `${path}/${index}`, after)), { stickiness: stickiness ?? 0 }),
      Between: ({ specs, weights }) => {
        if (specs.length === 0 || weights.length !== specs.length) return problem(`${path}/weights`, "A between has no states, or a weight count unlike its states'.", "Give one weight to each state.")
        if (!(weights.reduce((sum, each) => sum + each, 0) > 0)) return problem(`${path}/weights`, "A between's weights add up to nothing.", "Give one weight above 0.")
        const blend = Drag.between(specs.map((child, index) => make(child, `${path}/${index}`, (state) => state)), { weights })
        return after === same ? blend : blend.pipe(Drag.during(after))
      },
      WhenFar: ({ near, far, gap }) =>
        Drag.whenFar(make(near, `${path}/near`, after), make(far, `${path}/far`, after), { gapOut: gap, gapIn: gap / 2 }),
      During: ({ spec, patch }) => {
        if (Pointer.patched(base, patch) === undefined) problem(`${path}/patch`, "A during's patch names a place the state doesn't have.", "Point each edit at a place the state has.")
        return make(spec, path, (state) => {
          const done = after(state)
          return Pointer.patched(done, patch) ?? done
        })
      }
    })
  return { spec: make(data, where, same), problems }
}

/** No change: the `after` of a part no during is over. */
const same = <S>(state: S): S => state
