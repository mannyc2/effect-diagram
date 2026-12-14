/**
 * What the tests of Parcel's moves share (Motion.test.ts on hero-v3's page, Workbench.test.ts on a workbench): Parcel
 * as an actor at 30 frames a second, the names of the laws its moves keep, and the facts and states they are checked
 * over.
 */
import * as Diagram from "effect-diagram/Diagram"
import * as Script from "effect-diagram/Script"
import * as Arbitrary from "effect/Arbitrary"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Rational from "effect/Rational"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import { Moving } from "../src/Motion.ts"
import * as Poses from "../src/Poses.ts"
import type { State } from "../src/State.ts"
import { own } from "./parcel-laws.ts"

/** A plan at 30 frames a second, as the films are. */
export const at30 = Effect.provideService(Script.FrameRate, Rational.makeUnsafe(30n, 1n))

/** Parcel, moving. */
export const parcel = Diagram.actor(Moving)

/** Parcel's own laws, by name, after the library's. */
export const LAWS = ["mix", "move", "seek", "frames", "keys", ...Record.keys(own)]

/** Facts about a stage's parts and Parcel's own poses, by any of its ways. */
export const factsOn = (parts: Array.NonEmptyReadonlyArray<string>) =>
  Arbitrary.schema(Schema.Union([
    Schema.Struct({ _tag: Schema.tag("Arrived"), on: Schema.Literals(parts) }),
    Schema.Struct({ _tag: Schema.tag("Posed"), name: Schema.Literals(Poses.names) }),
    Schema.Struct({ _tag: Schema.tag("Hovered"), part: Schema.Literals(parts) }),
    Schema.Struct({
      _tag: Schema.tag("Pressed"),
      part: Schema.Literals(parts),
      by: Schema.optionalKey(Schema.Literals(["hop", "flip", "walk", "stomp", "pound"]))
    })
  ]))

/** States drawn from a pool. */
export const drawn = (pool: Array.NonEmptyReadonlyArray<State>) =>
  Arbitrary.map(
    Arbitrary.schema(Schema.Int.check(Schema.isBetween({ minimum: 0, maximum: pool.length - 1 }))),
    (i) => pool[i] ?? Array.headNonEmpty(pool)
  )
