/**
 * What a type gives a figure's stages where it draws through them: its parts' places, its layout's placement and a
 * piece for each part, which Type.ts gives by name. Kept out of Type.ts, which every board loads: the minifier names
 * a module's symbols by the letters of its whole text, types and all, so types written there shift a board's bytes.
 *
 * @since 0.1.0
 */
import type { Drawing } from "../../draw/Type.ts"
import type * as Channel from "../../model/Channel.ts"
import type * as Guide from "../../model/Guide.ts"
import type { Mark, Point, Role } from "../../model/Mark.ts"
import type { Instance } from "../../model/Part.ts"

/**
 * A type's parts, each by its name to the place its layout gives one instance of it, such as a slice's wedge or a
 * bar's box: what a figure's pieces are keyed by.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Places = Readonly<Record<string, unknown>>

/**
 * The places of a type that draws in one pass, with no stages: none, so a figure of it takes no pieces.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type NoPlaces = Readonly<Record<never, never>>

/**
 * What a type's layout gives, a figure's third stage: the drawing's size, each instance's place in the instances'
 * order, undefined where it draws none, as one a rule hides, and the points a note can name, such as a pie's center.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Placement = Readonly<{ width: number; height: number; places: ReadonlyArray<unknown>; anchors?: Readonly<Record<string, Point>> | undefined }>

/**
 * What a type's layout reads beside its model: the model's instances, what the rules set on each of them that layout
 * reads, in the same order, the look's layout options and guides, none where it gives none, and the draw's options.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Laying = Readonly<{
  instances: ReadonlyArray<Instance>
  layout: ReadonlyArray<Channel.Layout>
  options: Readonly<Record<string, unknown>>
  guides: Guide.Guides
  draw: Drawing
}>

/**
 * What a piece draws one instance at: the instance, the place its layout gave it, and what the rules set on it that
 * layout reads, such as its words.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Placed<Place> = Readonly<{ instance: Instance; place: Place; layout: Channel.Layout }>

/**
 * One part's piece, a figure's fourth stage for that part: the marks one of its instances is drawn as at its place.
 * Written as a method's type, so a type's pieces of their own places stand in for any type's.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Piece<Place> = { draw(at: Placed<Place>): ReadonlyArray<Mark> }["draw"]

/**
 * A piece for each of a type's parts, by its name, so a type draws every part it names and a figure can't swap one
 * it lacks.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Pieces<Parts extends Places> = { readonly [P in keyof Parts]: Piece<Parts[P]> }

/**
 * How a type draws through a figure's five stages, where it does: its instances, its layout, which places each, its
 * pieces, which draw each part's instances at their places, and the layers its pieces' marks are drawn in, where it
 * names them. A figure runs its rules over the instances before the layout and paints after the pieces, and a figure's
 * own pieces stand in for some of the type's.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export interface Stages<Model, Parts extends Places = Places> {
  /** Each instance of a part the model holds, as `Part.instances` gives them from the model's Schema. */
  instances(model: Model): ReadonlyArray<Instance>
  /** The model laid out: its size, each instance's place, and its anchors. */
  layout(model: Model, laying: Laying): Placement
  readonly pieces: Pieces<Parts>
  /**
   * The roles of the marks the pieces draw, back to front, a layer of several roles drawn as the pieces gave them, so
   * a chart's labels lie over every slice and its legend over both, whichever piece drew them. A role in no layer is
   * drawn over them all. Left out, the marks are drawn in the instances' order.
   */
  readonly layers?: ReadonlyArray<ReadonlyArray<Role>> | undefined
}
