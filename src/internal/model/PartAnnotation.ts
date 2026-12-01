/**
 * The annotation that makes a record of a model, or a value, a part, apart from the walks `Part` reads it with, so a
 * type's Schema says its parts and a page that draws the type loads nothing of `Part` but this.
 *
 * @since 0.1.0
 */
import type { Schema } from "effect"

/**
 * The annotation on a record's Schema, or on a value's, that makes it a part: the part's name, the field whose
 * value keys an instance where it isn't `id`, whether its instances are the model's steps, which a reader walks
 * one by one in the order the model writes them, and the layer a figure draws its marks in.
 *
 * @stability unstable
 * @category models
 * @since 0.1.0
 */
export type Named = Readonly<{ name: string; key?: string | undefined; steps?: boolean | undefined; layer?: string | undefined }>

declare module "effect/Schema" {
  namespace Annotations {
    interface Annotations {
      /** The part a record or a value is, the field that keys it, whether its instances are the steps, and its layer. */
      readonly "effect-diagram/part"?: Named | undefined
    }
  }
}

/** The annotation's key. */
export const PART = "effect-diagram/part"

/**
 * The annotation that makes a record or a value the part `name`, to write on its Schema:
 * `Schema.Struct({ ... }).annotate(Part.named("node"))`. An instance is keyed by its `id`, or by the field `key`
 * names, or where it has neither by its path. `steps` makes its instances the model's steps, as a sequence's messages
 * are: one record of a type at most, for a type with no `steps` of its own. `layer` names the layer a figure draws
 * its marks in, and each mark under it but those of a part of a layer of its own, which the SVG writes as a group.
 *
 * @stability unstable
 * @category constructors
 * @since 0.1.0
 */
export const named = (
  name: string,
  options?: Readonly<{ key?: string | undefined; steps?: boolean | undefined; layer?: string | undefined }>
): Schema.Annotations.Annotations => ({
  [PART]: {
    name,
    ...(options?.key === undefined ? {} : { key: options.key }),
    ...(options?.steps === true ? { steps: true } : {}),
    ...(options?.layer === undefined ? {} : { layer: options.layer })
  }
})
