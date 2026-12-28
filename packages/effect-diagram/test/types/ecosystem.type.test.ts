/**
 * The ecosystem integrations used wrongly do not compile (curation sheet 05 §4): a web picture source with no
 * allow-list, a board's event log sync run outside a scope, AG-UI and the event log reached from the root barrel, and
 * a live theme given anything but a look; and the AG-UI handler needs exactly the verbs' services and a language model.
 * Each `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import type * as Root from "effect-diagram"
import type * as Agent from "effect-diagram/Agent"
import * as AgUi from "effect-diagram/AgUi"
import * as Assets from "effect-diagram/Assets"
import type * as Board from "effect-diagram/Board"
import * as BoardEventLog from "effect-diagram/Board/EventLog"
import type * as Cli from "effect-diagram/Cli"
import * as Look from "effect-diagram/Look"
import type * as Flowchart from "effect-diagram/types/flowchart"
import type * as LanguageModel from "effect/ai/LanguageModel"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import type * as EventLog from "effect/eventlog/EventLog"
import * as Layer from "effect/Layer"
import type * as Scope from "effect/Scope"

/** Whether an effect runs: it needs nothing more. */
const ran = (_: Effect.Effect<unknown, unknown, never>): boolean => true

describe("the ecosystem integrations, used wrongly", () => {
  it("E1: a web picture source cannot leave out its allow-list", () => {
    // @ts-expect-error TS2741 `allow` is required: no host is fetched unless the program says so
    const open = Assets.layerHttp({})
    expect(Layer.isLayer(open)).toBe(true)
    const narrow = Assets.layerHttp({ allow: (url) => url.hostname === "images.example.com" })
    expect(Layer.isLayer(narrow)).toBe(true)
  })

  it("E2: a board's event log sync lives in a scope, so it does not run without one", () => {
    const syncing = (board: Board.Board<Flowchart.Flowchart>) => BoardEventLog.sync(board, { documentId: "doc-1" })
    expectTypeOf(syncing).returns.toEqualTypeOf<Effect.Effect<void, never, Scope.Scope | EventLog.EventLog>>()
    // Never called, only read by the type checker: with the log provided, the sync runs in a scope and not without one.
    const runs = (board: Board.Board<Flowchart.Flowchart>, log: Layer.Layer<EventLog.EventLog>) => [
      // @ts-expect-error TS2379 the sync needs a `Scope`: it keeps the board in step until the scope closes
      // @effect-diagnostics-next-line missingEffectContext:off -- the error this line is here to show
      ran(syncing(board).pipe(Effect.provide(log))),
      ran(syncing(board).pipe(Effect.scoped, Effect.provide(log)))
    ]
    expect(typeof runs).toBe("function")
  })

  it("E3: AG-UI and the board's event log are reached by their paths, never from the root barrel", () => {
    // @ts-expect-error TS2339 the root barrel does not carry AgUi
    type FromRoot = typeof Root.AgUi
    expectTypeOf<FromRoot>().toBeAny()
    expect(AgUi.PROVISIONAL).toBe("effect-diagram/provisional")
    // @ts-expect-error TS2339 the root barrel does not carry the board's event log
    type LogFromRoot = typeof Root.EventLog
    expectTypeOf<LogFromRoot>().toBeAny()
    expect(typeof BoardEventLog.sync).toBe("function")
  })

  it("E4: the AG-UI handler needs the verbs' services and a language model, and nothing else", () => {
    expectTypeOf(AgUi.handler()).toEqualTypeOf<
      Effect.Effect<AgUi.Handler, never, Agent.Requirements | LanguageModel.LanguageModel>
    >()
    expect(Effect.isEffect(AgUi.handler({ verbs: ["draw"] }))).toBe(true)
    // @ts-expect-error TS2322 `shout` is not a verb
    const shouting = AgUi.handler({ verbs: ["shout"] })
    expect(Effect.isEffect(shouting)).toBe(true)
  })

  it("a live theme is a look, not its name", () => {
    // @ts-expect-error TS2345 `layerTheme` takes a `Look`, not the name of one
    Look.layerTheme("dark")
    expect(Layer.isLayer(Look.layerTheme(Look.contrast))).toBe(true)
  })

  it("a config's slot may fetch over the host's HttpClient, and needs nothing else the host does not serve", () => {
    const config = { assets: Assets.layerHttp({ allow: () => true }) } satisfies Cli.Config
    expect(Layer.isLayer(config.assets)).toBe(true)
    class Elsewhere extends Context.Service<Elsewhere, number>()("test/Elsewhere") {}
    const needy = Layer.effectDiscard(Effect.service(Elsewhere))
    // @ts-expect-error TS2375 the host serves no `Elsewhere`
    // @effect-diagnostics-next-line missingLayerContext:off -- the error this line is here to show
    const wrong = { assets: needy } satisfies Cli.Config
    expect(Layer.isLayer(wrong.assets)).toBe(true)
  })
})
