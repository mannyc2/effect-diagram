/**
 * A frame of the character as the overlay's painter computes it (R-CHAR-41): the state on its line at that time, the
 * marks it is drawn as, each element's path data and opacity, and the page's touches due, before the DOM writes
 * (those are the browser's, measured by the trace in docs/archive/NOTES.md). Every tour plays on its page's test
 * layout chapter by chapter (test/tourPages.ts), a frame every 1/60 s from each chapter's start to its end.
 * test/cost.test.ts holds that every frame of every tour computes; scripts/frame.ts times them, and bench/release.ts's
 * `character` stage judges its figures against `character.frame` in bench/budgets.json.
 */
import type * as Script from "effect-diagram/Script"
import type * as Text from "effect-diagram/Text"
import * as Array from "effect/Array"
import * as Duration from "effect/Duration"
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import type * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import type * as Schema from "effect/Schema"
import * as Character from "../src/character/pages.ts"
import * as Shapes from "../src/character/Shapes.ts"
import type { State } from "../src/character/State.ts"
import * as Tour from "../src/character/Tour.ts"
import type { ExampleMisnamed } from "../src/files.ts"
import { perform, tourPages } from "./tourPages.ts"

/** A chapter of a tour as it plays: the tour it is of, its line, and its touches on the page in order of time. */
export interface Played {
  readonly tour: string
  readonly line: Script.Line<State, Text.TextMetrics>
  readonly touches: ReadonlyArray<Tour.Timed>
}

/** Every chapter of every tour of every page that has a tour file, played on its page's test layout. */
export const performances: Effect.Effect<
  ReadonlyArray<Played>,
  PlatformError | Schema.SchemaError | ExampleMisnamed | Character.CastFailed,
  FileSystem.FileSystem | Path.Path
> = Effect.gen(function*() {
  const out: Array<Played> = []
  for (const p of yield* tourPages) {
    const cast = yield* Character.castOf(p.facts)
    if (Option.isNone(cast)) continue
    for (const t of cast.value.tours) {
      for (const c of (yield* perform(p, cast.value, t)).chapters) {
        out.push({ tour: `${p.facts.path} ${t.id}`, line: c.line, touches: Tour.touches(c.line, c.facts, false) })
      }
    }
  }
  return out
})

/** The time of each frame of a chapter, in ms: one every 1/60 s from 0 to its line's duration. */
export const frameTimes = (played: Played): ReadonlyArray<number> => {
  const times = new globalThis.Array<number>()
  const end = Duration.toMillis(played.line.duration)
  for (let t = 0; t <= end; t += 1000 / 60) times.push(t)
  return times
}

/**
 * One frame at `t` as the painter computes it, before it writes. It gives a count of what it computed (the path
 * data's length, the opacity's characters, the touches due), which its caller sums, so none of it is dead code.
 */
export const frame = (played: Played, t: number): Effect.Effect<number, never, Text.TextMetrics> =>
  Effect.map(played.line.at(t), (state) => {
    let sink = 0
    for (const m of Shapes.marksOf(state)) {
      // pattern-exception: PAT-04 — the frame scripts/frame.ts times (bench: no harness code inside a measurement)
      // oxlint-disable-next-line effecttsgo/prefer-effect-number
      sink += Shapes.drawnD(m).length + String(Math.round((m.paint?.opacity ?? 1) * 100) / 100).length
    }
    return sink + Array.filter(played.touches, (x) => x.at <= t).length
  })
