/**
 * A frame of the character as the overlay's painter computes it (R-CHAR-41): the marks at that time, each element's
 * path data and opacity, and the page's touches due, before the DOM writes (those are the browser's, measured by the
 * trace in docs/archive/NOTES.md). Every tour plays on its page's test layout, a frame every 1/60 s from its start to its end.
 * test/cost.test.ts holds that every frame of every tour computes; scripts/frame.ts times them, and bench/release.ts's
 * `character` stage judges its figures against `character.frame` in bench/budgets.json.
 */
import * as Effect from "effect/Effect"
import type * as FileSystem from "effect/FileSystem"
import * as Option from "effect/Option"
import type * as Path from "effect/Path"
import type { PlatformError } from "effect/PlatformError"
import type * as Schema from "effect/Schema"
import * as Character from "../src/character/pages.ts"
import * as Performer from "../src/character/Performer.ts"
import * as Shapes from "../src/character/Shapes.ts"
import { perform, tourPages } from "./tourPages.ts"

/** Every tour of every page that has a tour file, performed on its page's test layout. */
export const performances: Effect.Effect<
  ReadonlyArray<Performer.Performance>,
  PlatformError | Schema.SchemaError,
  FileSystem.FileSystem | Path.Path
> = Effect.gen(function*() {
  const out: Array<Performer.Performance> = []
  for (const p of yield* tourPages) {
    const cast = yield* Character.castOf(p.facts)
    if (Option.isSome(cast)) { for (const t of cast.value.tours) out.push(perform(p.facts, cast.value, t).perf) }
  }
  return out
})

/** The time of each frame of a tour, in ms: one every 1/60 s from 0 to its duration. */
export const frameTimes = (perf: Performer.Performance): ReadonlyArray<number> => {
  const times: Array<number> = []
  for (let t = 0; t <= perf.duration; t += 1000 / 60) times.push(t)
  return times
}

/**
 * One frame at `t` as the painter computes it, before it writes. It returns a count of what it computed (the path
 * data's length, the opacity's characters, the touches due), which its caller sums, so none of it is dead code.
 */
export const frame = (perf: Performer.Performance, t: number): number => {
  let sink = 0
  for (const m of Performer.marksAt(perf, t)) {
    // pattern-exception: PAT-04 — the frame scripts/frame.ts times (bench: no harness code inside a measurement)
    // oxlint-disable-next-line effecttsgo/prefer-effect-number
    sink += Shapes.drawnD(m).length + String(Math.round((m.paint?.opacity ?? 1) * 100) / 100).length
  }
  return sink + Performer.touchesAt(perf, t).length
}
