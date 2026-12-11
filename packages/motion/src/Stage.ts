/**
 * What an actor knows of where it acts: the parts of a page (a box each, maybe an outline and the words inside it)
 * and the surfaces that can be stood on, read when the page loads, resizes, stops scrolling or changes, never per
 * frame. A host provides the `Stage` service as a layer; a plan reads it once and hands that reading to every seam.
 *
 * @since 1.0.0
 * @stability unstable
 */
import * as Array from "effect/Array"
import * as Effect from "effect/Effect"
import * as HashMap from "effect/HashMap"
import * as Layer from "effect/Layer"
import * as Record from "effect/Record"
import * as Stream from "effect/Stream"
import { type Box, type Shape, type Snapshot, Stage, type Surface } from "./internal/motion/stageTypes.ts"

export { Box, Part, Point, Shape, Snapshot, Stage, StageError, Surface, Word } from "./internal/motion/stageTypes.ts"

/**
 * A stage that never changes: a film of a recorded page, or a test.
 * @stability unstable
 */
export const layerOf = (snapshot: Snapshot): Layer.Layer<Stage> =>
  Layer.succeed(Stage, Stage.of({ now: Effect.succeed(snapshot), changes: Stream.make(snapshot) }))

/**
 * The top edge of each part's box: what can be stood on when a host reads nothing finer.
 * @stability unstable
 */
export const tops = (parts: HashMap.HashMap<string, Shape>): ReadonlyArray<Surface> =>
  Array.map(Array.fromIterable(HashMap.toEntries(parts)), ([part, shape]) => ({
    part,
    from: { x: shape.box.x, y: shape.box.y },
    to: { x: shape.box.x + shape.box.width, y: shape.box.y }
  }))

/**
 * A snapshot of parts given as boxes or shapes, with their tops as surfaces: a stage for a test, or a page read by
 * hand.
 * @stability unstable
 */
export const snapshotOf = (parts: Readonly<Record<string, Box | Shape>>, view: Box): Snapshot => {
  const shapes = HashMap.fromIterable(
    Array.map(Record.toEntries(parts), ([part, p]): readonly [string, Shape] => [part, "box" in p ? p : { box: p }])
  )
  return { parts: shapes, surfaces: tops(shapes), view }
}
