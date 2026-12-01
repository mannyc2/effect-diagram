/**
 * A figure's fourth stage, the look, for a type that draws through stages: each instance drawn by its part's piece at
 * its place, in the layers the type names. One module with no Schema, so a figure's stages and a chart's own `draw`
 * draw a model alike, and a chart's lazy page loads nothing of a figure.
 *
 * @since 0.1.0
 */
import type * as Channel from "../../model/Channel.ts"
import type { Mark, Picture } from "../../model/Mark.ts"
import type { Instance } from "../../model/Part.ts"
import type { Piece, Placement } from "./Staging.ts"

/** What the look draws a picture for, as a type gives it: its title and words, and the layers its stages' marks lie in. */
export type Drawn<M> = Readonly<{
  title: (model: M) => string
  describe: (model: M) => string
  stages?: Readonly<{ layers?: ReadonlyArray<ReadonlyArray<string>> | undefined }> | undefined
}>

/** The marks in the layers named, back to front, each layer's in the order drawn, and those of no layer over them all. */
const layered = (marks: ReadonlyArray<Mark>, layers: ReadonlyArray<ReadonlyArray<string>>): ReadonlyArray<Mark> => {
  const at = new Map(layers.flatMap((roles, layer) => roles.map((role): readonly [string, number] => [role, layer])))
  const buckets: Array<Array<Mark>> = Array.from({ length: layers.length + 1 }, () => [])
  for (const mark of marks) buckets[at.get(mark.role) ?? layers.length]?.push(mark)
  return buckets.flat()
}

/**
 * The model drawn at its placement: each instance by its part's piece at its place, with what the rules set on it that
 * layout reads, in the instances' order or in the type's layers, and the picture titled and said in words as its type
 * titles and says the model.
 *
 * @stability unstable
 * @category destructors
 * @since 0.1.0
 */
export const draw = <M>(
  type: Drawn<M>,
  model: M,
  placement: Placement,
  instances: ReadonlyArray<Instance>,
  layout: ReadonlyArray<Channel.Layout>,
  pieces: Readonly<Record<string, Piece<unknown> | undefined>>
): Picture => {
  const marks = instances.flatMap((instance, at) => {
    const piece = pieces[instance.part]
    const place = placement.places[at]
    return piece === undefined || place === undefined ? [] : piece({ instance, place, layout: layout[at] ?? {} })
  })
  const title = type.title(model)
  const layers = type.stages?.layers
  return {
    ...(title.trim() === "" ? {} : { title }),
    width: placement.width,
    height: placement.height,
    marks: layers === undefined ? marks : layered(marks, layers),
    description: type.describe(model)
  }
}
