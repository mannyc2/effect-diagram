/**
 * Layer transparency (PAT-19, PAT-20): a public value behaves as itself however it is held, and a service's laws hold
 * whichever provider serves it.
 *
 * - `wrappingLaw`: a value, a copy of it and a proxy that forwards every read to it give equal results from the public
 *   functions that read it. A module that kept what it knows of a value in a WeakMap, a WeakSet or a private symbol
 *   behind it would lose that knowledge for the copy and the proxy, whose identity differs. `codecWrapping`,
 *   `engineWrapping`, `boardWrapping` and `diagramWrapping` hold a Mermaid codec, a layout engine, a board's view adapter
 *   and a diagram (a value branded by its own `TypeId` field) to it.
 * - `layoutZeroGlobalStateLaw`: importing Layout registers nothing. An engine a type does not ship draws only where it
 *   is offered (`Layout.register`); elsewhere a model that names it is told `unknown-engine`, before an offer and after.
 * - `providerSubstitutionLaw`: a law suite run once under each provider of the service it needs, every result kept and
 *   named by its provider.
 *
 * @stability unstable
 * @since 1.0.0
 */
import * as Board from "@effect-diagram/board/Board"
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Mermaid from "@effect-diagram/core/Mermaid"
import * as Layout from "@effect-diagram/layout/Layout"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Cause from "effect/Cause"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import type * as Equivalence from "effect/Equivalence"
import * as Exit from "effect/Exit"
import type * as Layer from "effect/Layer"
import * as Predicate from "effect/Predicate"
import * as Record from "effect/Record"
import * as Result from "effect/Result"
import { failed, given } from "../internal/testing/run.ts"
import type { LawResult } from "./law.ts"

/** One way to hold a value apart from itself: a name for reports, and the stand-in it makes. */
export interface Wrap<V> {
  readonly name: string
  readonly wrap: (value: V) => V
}

/**
 * A copy: a new object with the value's prototype and every own property, symbols included, so only its identity
 * differs; an array copied as an array. A primitive or a function is itself.
 */
export const copy = <V>(value: V): V => {
  if (!Predicate.isObjectKeyword(value) || Predicate.isFunction(value)) return value
  const twin: V = Array.isArray(value)
    ? Reflect.apply(globalThis.Array.prototype.slice, value, [])
    : Object.create(Object.getPrototypeOf(value), Object.getOwnPropertyDescriptors(value))
  return twin
}

/** A proxy that forwards every read, call and write to the value: only its identity differs. A primitive is itself. */
export const forward = <V>(value: V): V => (Predicate.isObjectKeyword(value) ? new Proxy(value, {}) : value)

/** The wraps `wrappingLaw` tries by default: a copy, then a forwarding proxy. */
export const wraps = <V>(): ReadonlyArray<Wrap<V>> => [{ name: "copy", wrap: copy }, { name: "proxy", wrap: forward }]

/** What an observation came to: its value, or the error or defect it ended with. */
type Outcome<A> = { readonly done: true; readonly value: A } | { readonly done: false; readonly cause: unknown }

const outcomeOf = <A, E>(exit: Exit.Exit<A, E>): Outcome<A> =>
  Exit.isSuccess(exit) ? { done: true, value: exit.value } : { done: false, cause: Cause.squash(exit.cause) }

/** How `wrappingLaw` holds a value and compares what it reads. */
export interface WrappingOptions<V, A> {
  /** The stand-ins to try; a copy and a forwarding proxy by default (`wraps`). */
  readonly wraps?: ReadonlyArray<Wrap<V>> | undefined
  /** When two observations are the same; Effect's structural `Equal.equals` by default. */
  readonly equivalence?: Equivalence.Equivalence<A> | undefined
}

/**
 * `f(v) ≡ f(w(v))` for each wrap `w`: `observe` reads the value through the public functions under test, and what it
 * reads of each stand-in must equal what it reads of the value itself, an error or a defect included. Fails at the
 * first wrap that reads differently, with both readings.
 */
export const wrappingLaw = <V, A, E, R>(
  name: string,
  value: V,
  observe: (value: V) => Effect.Effect<A, E, R>,
  options?: WrappingOptions<V, A>
): Effect.Effect<LawResult, never, R> => {
  const law = `wrapping: ${name}`
  const same = options?.equivalence ?? Equal.equals
  const sameOutcome = (a: Outcome<A>, b: Outcome<A>): boolean =>
    a.done && b.done ? same(a.value, b.value) : !a.done && !b.done && Equal.equals(a.cause, b.cause)
  return Effect.gen(function*() {
    const itself = outcomeOf(yield* Effect.exit(observe(value)))
    for (const w of options?.wraps ?? wraps<V>()) {
      const held = outcomeOf(yield* Effect.exit(observe(w.wrap(value))))
      if (!sameOutcome(itself, held)) {
        return failed(
          law,
          { wrap: w.name, itself, held },
          `${name} held by a ${w.name} reads differently from ${name} itself: a module keeps something behind it`
        )
      }
    }
    return { law, ok: true }
  })
}

/** The model with its layout naming an engine, whatever else its layout says. */
const naming = <M>(model: M, engine: string): M => {
  const layout = Predicate.hasProperty(model, "layout") && Predicate.isObjectKeyword(model.layout) ? model.layout : {}
  return { ...model, layout: { ...layout, engine } }
}

const unknownEngine = (drawn: Diagram.Drawn): boolean => Array.some(drawn.problems, (p) => p.code === "unknown-engine")

/**
 * `wrappingLaw` for a Mermaid codec: its type's guide example written by the codec, and that text read by it
 * (`Mermaid.write`, `Mermaid.read`), the same for its copy and its proxy as for the codec.
 */
export const codecWrapping = <M>(codec: Mermaid.Codec<M>): Effect.Effect<LawResult> =>
  wrappingLaw(
    `Mermaid codec ${codec.keyword}`,
    codec,
    (c) =>
      Effect.sync(() =>
        Array.map(given(c.diagram, undefined), (model) => {
          const written = Mermaid.write(c)(model)
          return { written, read: Result.mapError(Mermaid.read([c])(written.text), (e) => e.message) }
        })
      )
  )

/**
 * `wrappingLaw` for a layout engine: the model, naming the engine, drawn by the type with the engine shipped first
 * among its own, the same for the engine's copy and proxy as for the engine.
 */
export const engineWrapping = <M>(
  drawable: Diagram.Drawable<M>,
  model: M,
  engine: Layout.Engine
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  wrappingLaw(`layout engine ${engine.name}`, engine, (e) =>
    Effect.orDie(Diagram.draw(
      { ...drawable, engines: [e, ...Array.filter(drawable.engines, (own) => own.name !== engine.name)] },
      naming(model, engine.name)
    )))

/**
 * `wrappingLaw` for a board's view adapter: where the board's model puts each part a drop named (`Board.landed`, which
 * reads the board through its `viewAdapter`), the same for a copy or a proxy of the board, and of its adapter, as for
 * the board.
 */
export const boardWrapping = <M>(
  board: Board.Board<M>,
  drops: ReadonlyArray<{ readonly part: string; readonly into: string }>
): Effect.Effect<LawResult> => {
  const adapter = (w: Wrap<Board.ViewAdapter>): Wrap<Board.Board<M>> => ({
    name: `${w.name} of its view adapter`,
    wrap: (b) => ({ ...b, viewAdapter: w.wrap(b.viewAdapter) })
  })
  return wrappingLaw(
    "board view adapter",
    board,
    (b) => Effect.forEach(drops, (drop) => Board.landed(b, drop), { concurrency: 1 }),
    { wraps: [...wraps<Board.Board<M>>(), ...Array.map(wraps<Board.ViewAdapter>(), adapter)] }
  )
}

/**
 * `wrappingLaw` for a diagram, a value branded by its own `TypeId` field: whether it is a diagram
 * (`Diagram.isDiagram`), and each model given, else its guide example, drawn by it, the same for its copy and proxy.
 */
export const diagramWrapping = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  models?: ReadonlyArray<M>
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  wrappingLaw(`diagram ${diagram.name}`, diagram, (d) =>
    Effect.map(
      Effect.forEach(models ?? given(diagram, undefined), (model) => Effect.orDie(Diagram.draw(d, model)), {
        concurrency: 1
      }),
      (drawn) => ({ branded: Diagram.isDiagram(d), drawn })
    ))

/**
 * Layout keeps no global state: nothing offers an engine before a layer does (`Layout.Engines` is empty), the
 * built-ins are a fixed list without `engine`, and a type that does not ship `engine` draws a model naming it only
 * where it is offered (`Layout.register`): told `unknown-engine` before the offer, drawn by it under the offer, and
 * told `unknown-engine` again after, drawn as before.
 */
export const layoutZeroGlobalStateLaw = <M>(
  drawable: Diagram.Drawable<M>,
  model: M,
  engine: Layout.Engine | Layout.EffectEngine
): Effect.Effect<LawResult, never, Text.TextMetrics> => {
  const law = "layout zero global state"
  const named = naming(model, engine.name)
  return Effect.gen(function*() {
    const offered = Record.keys((yield* Layout.Engines).engines)
    if (offered.length > 0) return failed(law, offered, "Layout.Engines offers engines though no layer offered any")
    if (Array.some(drawable.engines, (e) => e.name === engine.name)) {
      return failed(law, engine.name, `${drawable.name} ships ${engine.name}: the law needs an engine it does not`)
    }
    if (Array.some(Layout.builtins, (e) => e.name === engine.name)) {
      return failed(law, engine.name, `Layout.builtins holds ${engine.name}, an engine made after it`)
    }
    const before = yield* Effect.orDie(Diagram.draw(drawable, named))
    // @effect-diagnostics-next-line strictEffectProvide:off -- the offer is what the law checks: one draw is its whole scope
    const under = yield* Effect.provide(Effect.orDie(Diagram.draw(drawable, named)), Layout.register([engine]))
    const after = yield* Effect.orDie(Diagram.draw(drawable, named))
    if (!unknownEngine(before) || before.scene.engine === engine.name) {
      return failed(law, before.scene.engine, `${engine.name} drew where nothing offered it`)
    }
    if (unknownEngine(under) || under.scene.engine !== engine.name) {
      return failed(law, under.scene.engine, `${engine.name} did not draw where Layout.register offered it`)
    }
    if (!Equal.equals(before, after)) {
      return failed(law, after.scene.engine, `the offer of ${engine.name} outlived its layer: drawn otherwise after it`)
    }
    return { law, ok: true }
  })
}

/** One provider of a service: a name for reports, and its layer. */
export interface Provider<I, E = never, R = never> {
  readonly name: string
  readonly layer: Layer.Layer<I, E, R>
}

/**
 * A law suite run once under each provider of the service it needs: every result kept, its law named with its
 * provider (`drawTotal (under builtin)`). A provider whose layer fails to build is a failed law of its own.
 */
export const providerSubstitutionLaw = <I, E, R, R2>(
  suite: Effect.Effect<ReadonlyArray<LawResult>, never, I | R2>,
  providers: ReadonlyArray<Provider<I, E, R>>
): Effect.Effect<ReadonlyArray<LawResult>, never, R | Exclude<R2, I>> =>
  Effect.map(
    Effect.forEach(providers, (provider) =>
      // @effect-diagnostics-next-line strictEffectProvide:off -- each provider is the suite's entry point
      Effect.provide(suite, provider.layer).pipe(
        Effect.map(Array.map((r): LawResult => ({ ...r, law: `${r.law} (under ${provider.name})` }))),
        Effect.catchCause((cause) =>
          Effect.succeed([failed(`substitution (under ${provider.name})`, provider.name, Cause.pretty(cause))])
        )
      ), { concurrency: 1 }),
    Array.flatten
  )
