/**
 * The ecosystem integrations used wrongly do not compile (curation sheet 05 §4): a web picture source with no
 * allow-list, AG-UI reached from the root barrel, and a live theme given anything but a look; and the AG-UI handler
 * needs exactly the verbs' services and a language model. E2 (`EventLog.sync` without a scope) waits for the board's
 * event log. Each `@ts-expect-error` fails the types gate if the line it covers compiles.
 */
import { describe, expect, expectTypeOf, it } from "@effect/vitest"
import type * as Root from "effect-diagram"
import type * as Agent from "effect-diagram/Agent"
import * as AgUi from "effect-diagram/AgUi"
import * as Assets from "effect-diagram/Assets"
import * as Look from "effect-diagram/Look"
import type * as LanguageModel from "effect/ai/LanguageModel"
import * as Effect from "effect/Effect"
import * as Layer from "effect/Layer"

describe("the ecosystem integrations, used wrongly", () => {
  it("E1: a web picture source cannot leave out its allow-list", () => {
    // @ts-expect-error TS2741 `allow` is required: no host is fetched unless the program says so
    const open = Assets.layerHttp({})
    expect(Layer.isLayer(open)).toBe(true)
    const narrow = Assets.layerHttp({ allow: (url) => url.hostname === "images.example.com" })
    expect(Layer.isLayer(narrow)).toBe(true)
  })

  it("E3: AG-UI is reached by its path, never from the root barrel", () => {
    // @ts-expect-error TS2339 the root barrel does not carry AgUi
    type FromRoot = typeof Root.AgUi
    expectTypeOf<FromRoot>().toBeAny()
    expect(AgUi.PROVISIONAL).toBe("effect-diagram/provisional")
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
})
