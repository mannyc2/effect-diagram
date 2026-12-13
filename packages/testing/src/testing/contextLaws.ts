/**
 * Laws on what a draw takes from around it (spec 01 §3): the look (`lookOverrideCompositionLaw`). Each is an
 * Effect, run with the services the draw needs.
 */
import * as Diagram from "@effect-diagram/core/Diagram"
import * as Look from "@effect-diagram/scene/Look"
import type * as Text from "@effect-diagram/text/Text"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Equal from "effect/Equal"
import * as Option from "effect/Option"
import type { LawResult } from "./law.ts"

/** Two overrides that touch the same fields and some of their own. */
const inner: Look.Override = {
  name: "inner",
  rules: [{ when: { role: "node" }, set: { fill: "b" } }],
  light: { accent: "#0000ff" }
}
const outer: Look.Override = {
  name: "outer",
  rules: [{ when: { role: "node" }, set: { fill: "a" } }],
  light: { accent: "#ff0000", danger: "#880000" }
}

const current = /*#__PURE__*/ Effect.service(Look.Current)

/**
 * `withOverride(f)` inside `withOverride(g)` is `withOverride` of the two combined (`g` then `f`, as
 * `Look.CombinerOverride` combines them): the inner over the outer and none dropped, over the look a layer provides.
 * A draw given no look takes that look (`Look.Current`); one given a look in `options.look` takes it, whatever is
 * around it.
 */
export const lookOverrideCompositionLaw = <M, E>(
  diagram: Diagram.Diagram<M, E>,
  model: M
): Effect.Effect<LawResult, never, Text.TextMetrics> =>
  Effect.gen(function*() {
    const base = Look.print
    const nested = yield* current.pipe(
      Look.withOverride(inner),
      Look.withOverride(outer),
      Effect.provideService(Look.Current, base)
    )
    const once = yield* current.pipe(
      Look.withOverride(Look.CombinerOverride.combine(outer, inner)),
      Effect.provideService(Look.Current, base)
    )
    const lookOf = (options?: Diagram.DrawOptions) =>
      Effect.map(Effect.orDie(Diagram.draw(diagram, model, options)), (d) => d.scene.look)
    const around = yield* lookOf().pipe(Look.withOverride(outer), Effect.provideService(Look.Current, base))
    const given = yield* lookOf({ look: Look.contrast }).pipe(
      Look.withOverride(outer),
      Effect.provideService(Look.Current, base)
    )
    const checks: ReadonlyArray<readonly [string, boolean]> = [
      ["nested overrides are the two combined", Equal.equals(nested, once)],
      ["nested overrides merge over the look around them", Equal.equals(nested, Look.merge(base, outer, inner))],
      ["the standard look when none is provided", Equal.equals(yield* current, Look.standard)],
      ["a draw given no look takes the one around it", around === "outer"],
      ["options.look wins over the look around the draw", given === Look.contrast.name]
    ]
    return Option.match(Array.findFirst(checks, ([, ok]) => !ok), {
      onNone: (): LawResult => ({ law: "lookOverrideComposition", ok: true }),
      onSome: ([message]): LawResult => ({ law: "lookOverrideComposition", ok: false, message })
    })
  })
