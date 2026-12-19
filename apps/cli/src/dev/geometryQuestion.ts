/**
 * The `geometry-diff` question (`./questions.ts`): what moved between two runs' drawings, box by box, from the layout
 * passes and the painted scenes the runs recorded.
 */
import * as Observe from "@effect-diagram/doc/Observe"
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as Number from "effect/Number"
import * as Option from "effect/Option"
import * as Order from "effect/Order"
import * as Schema from "effect/Schema"
import { firstOf, limit, Source } from "./asking.ts"
import { question } from "./question.ts"
import * as Answers from "./workbench/schemas.ts"
import { load, Unanswered } from "./workbench/source.ts"
import * as Text from "./workbench/text.ts"

/** The stage a drawing's finished scene is recorded under: what a person sees of it. */
export const PAINT = "draw/paint"

/**
 * The pass a run is compared by: its `nth` of the stage asked (the last unless given), or with no stage named the
 * painted scene, else the last pass of a stage `other` recorded too.
 */
const passOf = (
  frames: ReadonlyArray<Observe.PassFrame>,
  other: ReadonlyArray<Observe.PassFrame>,
  options: { readonly stage?: string | undefined; readonly nth?: number | undefined }
): Option.Option<Observe.PassFrame> => {
  const shared = (stage: string) => Array.some(other, (f) => f.stage === stage)
  const stage = options.stage ??
    (Array.some(frames, (f) => f.stage === PAINT) && shared(PAINT)
      ? PAINT
      : Option.getOrUndefined(Array.findLast(frames, (f) => shared(f.stage)))?.stage)
  const mine = Array.filter(frames, (f) => f.stage === stage)
  return Array.get(mine, options.nth ?? mine.length - 1)
}

const px = (value: number): string => `${value > 0 ? "+" : ""}${Number.round(value, 3)}`

/** The boxes a run recorded and the other did not, named on one line; nothing when there are none. */
const listed = (label: string, ids: ReadonlyArray<string>): ReadonlyArray<string> =>
  ids.length === 0 ? [] : [`${label}: ${Array.join(Array.take(ids, 20), ", ")}${ids.length > 20 ? ", ..." : ""}`]

/** What moved between two runs' drawings. */
export const geometryDiff = question({
  name: "geometry-diff",
  description:
    "What moved between two runs' drawings: each box moved or resized, from where to where and by how many " +
    "pixels, the furthest first, and the ids added and removed. Compares the painted scene each run recorded last " +
    "(the `pass` category), or the `stage` and the `nth` pass of it asked for. For a visual diff of a before and an " +
    "after.",
  input: Schema.Struct({
    before: Source,
    after: Source,
    stage: Schema.optionalKey(
      Schema.String.annotate({ description: "The stage to compare (`passes` lists them; `draw/paint`)." })
    ),
    nth: Schema.optionalKey(
      Schema.Natural.annotate({ description: "Which of the stage's passes, from 0 (the last unless given)." })
    ),
    patch: Schema.optionalKey(
      Schema.Boolean.annotate({ description: "The JSON Patch from one's boxes, by id, to the other's too." })
    ),
    limit
  }),
  output: Schema.Struct({
    ...Observe.GeometryDiff.fields,
    patch: Schema.optionalKey(Observe.GeometryDiff.fields.patch),
    before: Answers.PassRow,
    after: Answers.PassRow,
    more: Schema.Int
  }),
  run: Effect.fn("effect-diagram/dev/geometryDiff")(function*(input) {
    const runs = yield* Effect.all([load(input.before), load(input.after)], { concurrency: 2 })
    const was = Observe.passFrames(runs[0].entries)
    const is = Observe.passFrames(runs[1].entries)
    const before = passOf(was, is, input)
    const after = passOf(is, was, input)
    if (Option.isNone(before) || Option.isNone(after)) {
      const which = input.stage === undefined ? "pass of a stage both runs recorded" : `such pass of ${input.stage}`
      return yield* new Unanswered({
        message: `geometry-diff: no ${which} in ${Option.isNone(before) ? input.before : input.after}: ` +
          "record the runs with the pass category (ED_OBSERVE=pass, --observe=pass)",
        reason: "input"
      })
    }
    const { moved, patch, ...diff } = Observe.geometryDiff(before.value, after.value)
    const furthest = Array.sort(
      moved,
      Order.flip(
        Order.mapInput(Order.Number, (m: Observe.MovedBox) => Math.max(m.distance, Math.abs(m.dw), Math.abs(m.dh)))
      )
    )
    const { more, shown } = firstOf(furthest, input.limit)
    return {
      ...diff,
      moved: shown,
      more,
      before: Answers.passRowOf(before.value),
      after: Answers.passRowOf(after.value),
      ...(input.patch === true ? { patch } : {})
    }
  }),
  show: ({ added, after, before, more, moved, removed, summary }) =>
    Array.join([
      `${before.stage} pass ${before.pass} to ${after.stage} pass ${after.pass}: ${summary}`,
      ...(moved.length === 0 ? [] : [Text.table(
        ["box", "part", "dx", "dy", "dw", "dh", "distance"],
        Array.map(moved, (m) => [
          m.id,
          m.part ?? "",
          px(m.dx),
          px(m.dy),
          px(m.dw),
          px(m.dh),
          `${Number.round(m.distance, 3)}`
        ]),
        ["l", "l"]
      )]),
      ...(more === 0 ? [] : [`... ${more} more`]),
      ...listed("added", added),
      ...listed("removed", removed)
    ], "\n")
})
