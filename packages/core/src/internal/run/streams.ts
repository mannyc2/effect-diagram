/**
 * `Diagram.scenes` and `Diagram.prefixes`, the streaming forms beside `atWidths`, in a module of their own that
 * Diagram re-exports, as it does `Types`: an external import Diagram itself made would stay in every page that draws.
 */
import * as Data from "@effect-diagram/doc/Data"
import * as Kernel from "@effect-diagram/doc/Kernel"
import type * as Problem from "@effect-diagram/doc/Problem"
import * as Look from "@effect-diagram/scene/Look"
import * as Scene from "@effect-diagram/scene/Scene"
import * as Visual from "@effect-diagram/scene/Visual"
import type * as Text from "@effect-diagram/text/Text"
import * as Effect from "effect/Effect"
import * as Predicate from "effect/Predicate"
import * as Queue from "effect/Queue"
import * as Record from "effect/Record"
import * as Schema from "effect/Schema"
import * as Stream from "effect/Stream"
import type { Diagram, Drawable, Drawn, DrawOptions, Picture } from "./diagramTypes.ts"
import { totalWith } from "./draw.ts"
import { drawnOf } from "./drawn.ts"
import * as Json from "./prefix.ts"

const readJson = /*#__PURE__*/ Schema.decodeUnknownResult(/*#__PURE__*/ Schema.fromJsonString(Schema.Unknown))
const isOverride = (u: unknown): u is Look.Override => Predicate.isObject(u)

/**
 * One model's drawing as a stream: after each slice that leaves an attempt's run a better scene than the last
 * (`Kernel.Run`'s `peek`), that scene, painted and `provisional`; then the drawing. `found` goes ahead of the
 * problems of each.
 */
const drawings = <M>(self: Drawable<M>, model: M, found: ReadonlyArray<Problem.Problem>, options?: DrawOptions) =>
  Stream.callback<Drawn<M>, never, Text.TextMetrics>((queue) =>
    Effect.flatMap(Look.Current, (current) => {
      const theirs = Predicate.isObject(model) && Record.has(model, "look") ? model["look"] : undefined
      // The look the drawing is painted in (`Pipeline.prepare`'s): the model's merged over the draw's, for its type.
      const look = Look.forType(
        Look.merge(options?.look ?? current, isOverride(theirs) ? theirs : undefined),
        self.name
      )
      let last: Scene.Scene | undefined
      const watch = (run: Kernel.Run<Picture>): Kernel.Run<Picture> => ({
        get units() {
          return run.units
        },
        step: (budget) => {
          const out = run.step(budget)
          // A run that ends in a visual peeks scenes; a visual peeked is not yet the drawing.
          const seen = out === undefined ? run.peek?.() : undefined
          if (seen !== undefined && !Visual.isVisual(seen) && seen !== last) {
            const scene = { ...Scene.repaint(last = seen, look), provisional: true }
            Queue.offerUnsafe(queue, drawnOf(model, scene, found))
          }
          return out
        },
        peek: () => run.peek?.()
      })
      const watched: Drawable<M> = { ...self, drawing: (m, context) => watch(self.drawing(m, context)) }
      return Effect.map(totalWith(watched, model, options), (drawn) => {
        Queue.offerUnsafe(queue, { ...drawn, problems: [...found, ...drawn.problems] })
        Queue.endUnsafe(queue)
      })
    })
  )

/**
 * One drawing per model of a stream. A new model cancels a stale layout within one slice, and that model is not drawn;
 * in between, after each slice that leaves the drawing's run a better scene than the last (`Kernel.Run`'s `peek`),
 * that scene, `provisional`. The built-in drawings do not peek yet, so each gives its drawing alone.
 */
export const scenes = <M, E>(self: Diagram<M, E>) =>
<R, Err>(
  models: Stream.Stream<M, Err, R>,
  options?: DrawOptions
): Stream.Stream<Drawn<M>, Err, R | Text.TextMetrics> =>
  Stream.switchMap(models, (model) => drawings(self, model, [], options))

/**
 * Draws the complete parts of JSON text as it streams in (an LLM writing a model): after each chunk that completes a
 * part, the text so far from its first `{`, a part half written left for a later chunk and the open lists and objects
 * closed, salvaged and drawn as `scenes` draws a model. While any of the text lies outside what is drawn, an `omitted`
 * warning says how much is; text that does not read leaves the drawing where it last read, with a `syntax` error.
 */
export const prefixes = <M, E>(self: Diagram<M, E>) =>
<R, Err>(
  text: Stream.Stream<string, Err, R>,
  options?: DrawOptions
): Stream.Stream<Drawn<M>, Err, R | Text.TextMetrics> =>
  text.pipe(
    Stream.mapAccum(() => Json.reader(readJson), (read, chunk: string) => [read, read(chunk)] as const),
    Stream.switchMap(({ problems, value }) =>
      Stream.unwrap(Effect.map(Kernel.Budget, (budget) => {
        const salvaged = Data.salvage(self.schema, value, self.guide.example, { budget })
        return drawings(self, salvaged.model, [...problems, ...salvaged.problems], options)
      }))
    )
  )
